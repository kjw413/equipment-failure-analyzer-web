"""Apply the report's department, line and module comparison to web requests."""

from collections.abc import Mapping

import pandas as pd

from core.issue_analysis import ALL, select_issues
from core.models import AnalysisResult
from report.fault_comparison import (
    comparison_facts,
    comparison_line_families,
    line_catalog,
    organization_label,
)


def _organization_scope(
    facts: pd.DataFrame, organization: tuple[str, str] | None
) -> pd.DataFrame:
    if organization is None:
        return facts
    factory, team = organization
    return facts.loc[facts.factory.eq(factory) & facts.team.eq(team)]


def _choices(facts: pd.DataFrame, field: str) -> list[str]:
    return [ALL, *sorted(set(facts[field]) - {ALL})]


def _rows(
    facts: pd.DataFrame,
    base: pd.DataFrame,
    compared: pd.DataFrame,
    keys: list[str],
    line_choices: dict[tuple[str, str, str], str],
) -> list[dict]:
    if base.empty:
        return []

    baseline_key = tuple(base.iloc[0][keys])
    groups = [
        (key, "comparison", group)
        for key, group in compared.groupby(keys, sort=False)
        if key != baseline_key
    ]
    groups.append((baseline_key, "base", base))
    families = comparison_line_families(facts)
    base_count = len(base)
    base_total = float(base.minutes.sum()) if base.minutes.count() else None
    rows = []
    for key, role, group in sorted(groups, key=lambda item: item[0]):
        factory, team, *line_and_module = key
        module = ALL
        if line_and_module:
            line = line_and_module[0]
            line_key = (factory, team, line)
            family, label = families[line_key], line_choices[line_key]
            if len(line_and_module) == 2:
                module = line_and_module[1]
                label += f" / {module}"
        else:
            line, family = "전체 라인", "전체 설비군"
            label = organization_label(factory, team)

        count = len(group)
        valid = int(group.minutes.count())
        total = float(group.minutes.sum()) if valid else None
        rows.append(
            {
                "label": label,
                "role": role,
                "factory": factory,
                "team": team,
                "line": line,
                "family": family,
                "module": module,
                "count": count,
                "total_minutes": total,
                "mean_minutes": total / valid if total is not None else None,
                "count_delta": count - base_count,
                "minutes_delta": (
                    total - base_total if total is not None and base_total is not None else None
                ),
                "review_count": int(group.review_count.sum()),
                "valid_count": valid,
            }
        )
    return rows


def comparison_payload(result: AnalysisResult, filters: Mapping[str, str]) -> dict:
    facts = comparison_facts(result)
    catalog = line_catalog(facts)
    line_choices = {
        (factory, team, asset): choice
        for factory, team, asset, choice in catalog.itertuples(index=False, name=None)
    }
    facts["line_choice"] = [
        line_choices[key] for key in zip(facts.factory, facts.team, facts.asset, strict=True)
    ]
    organizations = {}
    for factory, team in sorted(set(zip(facts.factory, facts.team))):
        organizations.setdefault(organization_label(factory, team), (factory, team))
    choices: dict[str, list[str]] = {}
    selections: dict[str, str] = {}

    def choose(key: str, available: list[str], default: str = ALL) -> str:
        choices[key] = available
        value = filters.get(key, default)
        selections[key] = value if value in available else default
        return selections[key]

    organization = choose("organization", list(organizations), next(iter(organizations), ALL))
    base = _organization_scope(facts, organizations.get(organization))
    asset = choose("asset", _choices(base, "line_choice") if organizations else [])
    base = select_issues(base, line_choice=asset)
    module = choose("baseline_module", _choices(base, "module") if asset != ALL else [])
    base = select_issues(base, module=module)

    level = "department"
    keys = ["factory", "team"]
    if asset != ALL:
        level = "line"
        keys.append("asset")
    if module != ALL:
        level = "module"
        keys.append("module")

    other_org = choose("compare_organization", [ALL, *organizations] if organizations else [])
    compared = _organization_scope(facts, organizations.get(other_org))
    other_asset = choose(
        "compare_asset", _choices(compared, "line_choice") if level != "department" else []
    )
    compared = select_issues(compared, line_choice=other_asset)
    module_choices = _choices(compared, "module") if level == "module" and other_asset != ALL else []
    other_module = choose("compare_module", module_choices)
    compared = select_issues(compared, module=other_module)

    return {
        "level": level,
        "selections": selections,
        "choices": choices,
        "rows": _rows(facts, base, compared, keys, line_choices),
    }
