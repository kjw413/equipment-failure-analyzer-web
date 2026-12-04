"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ListFilter, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Empty, useApi } from "./data-grid";
import { display, params, type Comparison, type ComparisonControl, type ComparisonRow } from "./lib";

const scopes = [
  { label: "기준", fields: [["organization", "조직"], ["asset", "라인"], ["baseline_module", "상세설비"]] },
  { label: "비교 대상", fields: [["compare_organization", "조직"], ["compare_asset", "라인"], ["compare_module", "상세설비"]] },
] as const;
const dependentFields: Partial<Record<ComparisonControl, ComparisonControl[]>> = {
  organization: ["asset", "baseline_module"],
  asset: ["baseline_module"],
  compare_organization: ["compare_asset", "compare_module"],
  compare_asset: ["compare_module"],
};
const levels: Record<Comparison["level"], string> = { department: "부서", line: "라인", module: "상세설비" };

const columns = [
  ["factory", "공장"],
  ["team", "팀"],
  ["line", "라인"],
  ["family", "설비군"],
  ["count", "건수"],
  ["total_minutes", "정지(분)"],
  ["mean_minutes", "평균(분)"],
  ["count_delta", "기준 대비 건수"],
  ["minutes_delta", "기준 대비 정지(분)"],
  ["review_count", "분류 검토(건)"],
  ["valid_count", "시간 유효(건)"],
  ["module", "상세설비"],
] as const;
type Column = (typeof columns)[number][0];
type Cell = ComparisonRow[Column];
type Exclusions = Partial<Record<Column, Set<Cell>>>;
type Sort = { key: Column; descending: boolean };
const pageSize = 50;
const wholeNumber = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
const wholePercent = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 0 });
const allChoices = "(전체)";

function compareCells(left: Cell, right: Cell) {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return typeof left === "number" && typeof right === "number"
    ? left - right : String(left).localeCompare(String(right), "ko", { numeric: true });
}

function cellText(key: Column, value: Cell, baseline?: ComparisonRow) {
  if (typeof value !== "number") return display(value);
  if (key === "count_delta" || key === "minutes_delta") {
    const base = key === "count_delta" ? baseline?.count : baseline?.total_minutes;
    const direction = value > 0 ? "▲ " : value < 0 ? "▼ " : "";
    const rate = base ? wholePercent.format(Math.abs(value / base)) : "—";
    return `${direction}${wholeNumber.format(Math.abs(value))} (${rate})`;
  }
  return wholeNumber.format(value);
}

function rowKey(row: ComparisonRow) {
  return JSON.stringify([row.factory, row.team, row.line, row.module]);
}

function ComparisonChart({ rows, metric, title }: { rows: ComparisonRow[]; metric: "count" | "total_minutes"; title: string }) {
  const ranked = useMemo(() => rows.flatMap((row) => {
    const value = row[metric];
    return value == null ? [] : [{ row, value }];
  }).sort((left, right) => right.value - left.value).slice(0, 10), [rows, metric]);
  const maximum = ranked[0]?.value || 1;
  const unit = metric === "count" ? "건" : "분";

  return <section className="compare-panel" aria-label={title}>
    <h3>{title}</h3>
    {ranked.length ? <ol className="bars compare-bars">
      {ranked.map(({ row, value }) => <li className="bar-row" key={rowKey(row)}>
        <span className="bar-label">{row.label}{row.role === "base" && <small className="compare-baseline">기준</small>}</span>
        <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${value / maximum * 100}%` }} /></span>
        <span className="bar-value">{wholeNumber.format(value)}{unit}</span>
      </li>)}
    </ol> : <Empty>{rows.length ? "정지시간이 기록된 항목이 없습니다." : "표시할 비교 항목이 없습니다."}</Empty>}
  </section>;
}

function ComparisonResults({ rows, level }: Pick<Comparison, "rows" | "level">) {
  const baseline = rows.find((row) => row.role === "base");
  const [excluded, setExcluded] = useState<Exclusions>({});
  const [filterColumn, setFilterColumn] = useState<Column>("factory");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState<Sort>();
  const [page, setPage] = useState(0);
  const visibleRows = useMemo(() => rows.filter((row) => columns.every(([key]) => !excluded[key]?.has(row[key]))), [rows, excluded]);
  const sortedRows = useMemo(() => sort ? [...visibleRows].sort((left, right) => {
    const a = left[sort.key];
    const b = right[sort.key];
    return a === null || b === null ? compareCells(a, b) : compareCells(a, b) * (sort.descending ? -1 : 1);
  }) : visibleRows, [visibleRows, sort]);
  const choices = useMemo(() => filtersOpen ? [...new Set(rows.map((row) => row[filterColumn]))].sort(compareCells) : [], [rows, filterColumn, filtersOpen]);
  const repeatedLabels = new Set<string>();
  const optionLabels = new Set<string>();
  for (const value of choices) {
    const label = cellText(filterColumn, value, baseline);
    if (optionLabels.has(label)) repeatedLabels.add(label);
    optionLabels.add(label);
  }
  const filterLabel = columns.find(([key]) => key === filterColumn)?.[1];
  const filteredColumnCount = Object.keys(excluded).length;
  const visiblePage = sortedRows.slice(page * pageSize, (page + 1) * pageSize);

  function updateFilter(values: Set<Cell>) {
    setExcluded((previous) => {
      const next = { ...previous };
      if (values.size) next[filterColumn] = values;
      else delete next[filterColumn];
      return next;
    });
    setPage(0);
  }

  return <>
    <div className="compare-grid">
      <ComparisonChart rows={visibleRows} metric="count" title={`${levels[level]}별 발생 건수`} />
      <ComparisonChart rows={visibleRows} metric="total_minutes" title={`${levels[level]}별 정지시간`} />
    </div>
    <div className="section-heading compare-results-heading">
      <h3>{levels[level]}별 비교 결과</h3>
      <div className="toolbar">
        {filteredColumnCount > 0 && <button className="button plain" type="button" onClick={() => { setExcluded({}); setPage(0); }}>표 필터 초기화</button>}
        <button className="button secondary" type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          <ListFilter size={16} aria-hidden /> 표 필터{filteredColumnCount > 0 ? ` (${filteredColumnCount})` : ""}
        </button>
      </div>
    </div>
    {filtersOpen && <div className="compare-filter-editor">
      <label>필터 열<select value={filterColumn} onChange={(event) => setFilterColumn(event.target.value as Column)}>
        {columns.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <fieldset className="compare-filter-values">
        <legend>{filterLabel} 선택</legend>
        <label className="checkbox"><input type="checkbox" checked={!excluded[filterColumn]?.size}
          onChange={(event) => updateFilter(new Set(event.target.checked ? [] : choices))} />전체</label>
        <div className="compare-filter-options">
          {choices.map((value) => {
            const label = cellText(filterColumn, value, baseline);
            return <label className="checkbox" key={JSON.stringify(value)}>
              <input type="checkbox" checked={!excluded[filterColumn]?.has(value)} onChange={(event) => {
                const next = new Set(excluded[filterColumn]);
                if (event.target.checked) next.delete(value);
                else next.add(value);
                updateFilter(next);
              }} />{typeof value === "number" && repeatedLabels.has(label) ? `${label} (${value})` : label}
            </label>;
          })}
        </div>
      </fieldset>
    </div>}
    <div className="table-scroll" tabIndex={0} role="region" aria-label={`${levels[level]}별 비교 결과 표`}>
      <table className="compare-table">
        <thead><tr>{columns.map(([key, label]) => {
          const active = sort?.key === key ? sort : undefined;
          const Icon = active ? active.descending ? ArrowDown : ArrowUp : ArrowUpDown;
          return <th key={key} scope="col" aria-sort={active ? active.descending ? "descending" : "ascending" : undefined}>
            <button className="sort-button" type="button" onClick={() => { setSort({ key, descending: !!active && !active.descending }); setPage(0); }}>
              {label}<Icon size={13} aria-hidden />
            </button>
          </th>;
        })}</tr></thead>
        <tbody>{visiblePage.map((row) => <tr key={rowKey(row)} data-role={row.role} className={row.role === "base" ? "compare-base-row" : undefined}>
          {columns.map(([key]) => {
            const value = row[key];
            let className = typeof value === "number" ? "numeric" : "";
            if ((key === "count_delta" || key === "minutes_delta") && typeof value === "number" && value !== 0) {
              className += value > 0 ? " compare-increase" : " compare-decrease";
            }
            return <td className={className} key={key}>{key === "factory" && row.role === "base" && <small className="compare-baseline">기준</small>}{cellText(key, value, baseline)}</td>;
          })}
        </tr>)}</tbody>
      </table>
      {!visibleRows.length && <Empty>조건에 맞는 비교 항목이 없습니다.</Empty>}
    </div>
    {(sortedRows.length > pageSize || filteredColumnCount > 0) && <div className="grid-footer">
      <span>{sortedRows.length ? `${display(page * pageSize + 1)}–${display(page * pageSize + visiblePage.length)} / ` : ""}{display(sortedRows.length)}개 항목</span>
      {sortedRows.length > pageSize && <div className="pagination">
        <button className="button icon" type="button" aria-label="이전 페이지" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></button>
        <button className="button icon" type="button" aria-label="다음 페이지" disabled={(page + 1) * pageSize >= sortedRows.length} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></button>
      </div>}
    </div>}
  </>;
}

function normalizeChoice(value: string) {
  return value.toLocaleLowerCase("ko").replace(/[ \t_#\/.()[\]\u00a0-]/g, "");
}

function closestSubstringDistance(query: string, candidate: string) {
  let previous = Array<number>(candidate.length + 1).fill(0);
  let current = Array<number>(candidate.length + 1).fill(0);
  for (let i = 1; i <= query.length; i++) {
    current[0] = i;
    for (let j = 1; j <= candidate.length; j++) {
      const substitution = query[i - 1] === candidate[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + substitution);
    }
    [previous, current] = [current, previous];
  }
  return previous.reduce((minimum, distance) => Math.min(minimum, distance), query.length);
}

function choiceScore(query: string, normalized: string, isAll: boolean) {
  if (!query) return isAll ? 2 : 1;
  if (normalized === query) return 10000;
  if (normalized.startsWith(query)) return 8000 + query.length / (normalized.length + 1);
  if (normalized.includes(query)) return 6000 + query.length / (normalized.length + 1);
  if (isAll || query.length < 2) return 0;
  const distance = closestSubstringDistance(query, normalized) / query.length;
  return distance <= (query.length === 2 ? 0.5 : 0.4) ? 1000 * (1 - distance) : 0;
}

function ChoiceSearch({ label, choices, current, onClose, onChoose }: {
  label: string;
  choices: string[];
  current: string;
  onClose: () => void;
  onChoose: (value: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState(current === allChoices ? "" : current);
  const [active, setActive] = useState(0);
  const term = normalizeChoice(query);
  const searchable = useMemo(() => choices.map((choice) => ({ choice, normalized: normalizeChoice(choice) })), [choices]);
  const matches = useMemo(() => searchable.flatMap(({ choice, normalized }) => {
    const score = choiceScore(term, normalized, choice === allChoices);
    return score > 0 ? [{ choice, score }] : [];
  }).sort((left, right) => right.score - left.score || left.choice.localeCompare(right.choice, "ko", { sensitivity: "accent" })), [searchable, term]);
  const selected = Math.min(active, matches.length - 1);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    results.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [matches, selected]);

  function choose(choice: string) {
    dialog.current?.close();
    onChoose(choice);
  }

  return <dialog className="compare-search-dialog" ref={dialog} onClose={onClose} aria-labelledby="compare-search-title">
    <div className="section-heading">
      <h3 id="compare-search-title">{label} 검색</h3>
      <button type="button" className="button icon" aria-label="검색 닫기" onClick={() => dialog.current?.close()}><X size={17} /></button>
    </div>
    <label className="search">
      <Search size={17} aria-hidden />
      <input ref={input} type="search" role="combobox" aria-label="선택 항목 검색" placeholder="이름으로 검색" value={query}
        aria-autocomplete="list" aria-controls="compare-search-results" aria-expanded={matches.length > 0}
        aria-activedescendant={selected >= 0 ? "compare-choice-" + selected : undefined}
        onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive(Math.max(0, Math.min(matches.length - 1, selected + step)));
          } else if (event.key === "Enter" && selected >= 0) {
            event.preventDefault();
            choose(matches[selected].choice);
          } else if (event.key === "Escape") {
            event.preventDefault();
            dialog.current?.close();
          }
        }} />
    </label>
    <ul id="compare-search-results" ref={results} className="compare-search-results" role="listbox" aria-label="검색 결과" hidden={!matches.length}>
      {matches.map(({ choice }, index) => <li key={choice} role="presentation">
        <button type="button" className="button plain" id={"compare-choice-" + index} role="option" tabIndex={-1}
          aria-selected={index === selected} onClick={() => choose(choice)}>{choice}</button>
      </li>)}
    </ul>
    {!matches.length && <Empty>일치하는 항목이 없습니다.</Empty>}
    {term && choices.includes(allChoices) && <div className="action-row">
      <button type="button" className="button secondary" onClick={() => choose(allChoices)}>{allChoices}</button>
    </div>}
  </dialog>;
}

export function ComparisonPanel({ revision }: { revision: number }) {
  const [requested, setRequested] = useState<Partial<Comparison["selections"]>>({});
  const [search, setSearch] = useState<{ key: ComparisonControl; label: string }>();
  const path = `/comparison${params(requested)}`;
  const { data, loading, error } = useApi<Comparison>(path, revision);

  function change(key: ComparisonControl, value: string) {
    if (!data || value === data.selections[key]) return;
    const next: Partial<Comparison["selections"]> = { ...data.selections, [key]: value };
    for (const field of dependentFields[key] ?? []) delete next[field];
    setRequested(next);
  }

  return <section className="card">
    <p className="muted compare-description">양쪽에 해당하는 이력은 기준에만 집계됩니다.</p>
    <div className="compare-scopes">
      {scopes.map(({ label, fields }) => <fieldset className="compare-scope" key={label}>
        <legend>{label}</legend>
        <div className="compare-scope-fields">
          {fields.map(([key, caption]) => {
            const choices = data?.choices[key] ?? [];
            const value = data?.selections[key] ?? requested[key] ?? "";
            const fieldLabel = `${label} ${caption}`;
            return <div className="compare-field" key={key}>
              <label htmlFor={`compare-${key}`}>{caption}</label>
              <div className="compare-field-control">
                <select id={`compare-${key}`} value={value} aria-label={fieldLabel} disabled={!choices.length}
                  onChange={(event) => change(key, event.target.value)}>
                  {choices.length ? choices.map((choice) => <option key={choice} value={choice}>{choice}</option>) : <option value={value}>{display(value)}</option>}
                </select>
                {choices.length > 1 && <button type="button" className="button secondary" aria-label={`${fieldLabel} 검색`}
                  title={`${fieldLabel} 검색`} onClick={() => setSearch({ key, label: fieldLabel })}><Search size={16} aria-hidden /></button>}
              </div>
            </div>;
          })}
        </div>
      </fieldset>)}
    </div>
    {loading && <Empty><span role="status">비교 결과를 불러오는 중…</span></Empty>}
    {error && <div role="alert" className="notice error">{error}</div>}
    {data && <ComparisonResults key={`${revision}/${path}`} rows={data.rows} level={data.level} />}
    {data && search && <ChoiceSearch label={search.label} choices={data.choices[search.key]} current={data.selections[search.key]}
      onClose={() => setSearch(undefined)} onChoose={(value) => { setSearch(undefined); change(search.key, value); }} />}
  </section>;
}
