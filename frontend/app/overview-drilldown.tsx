"use client";

import { ArrowRight, RotateCcw } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Empty, useApi, type Filter } from "./data-grid";
import { display, params } from "./lib";
import type { Metric } from "./trend-chart";

type Rank = { name: string; count: number; total_minutes: number | null };
type Ranking = { rows: Rank[] };
type DonutSlice = { name: string; value: number; color: string; row?: Rank };
type DonutSegment = DonutSlice & { start: number; end: number };
type PlotRef = RefObject<HTMLDivElement | null>;

const colors = [
  "#1e3b92", "#007e99", "#7656ad", "#c1325d", "#1c8869", "#c56531", "#4280ca", "#a44990",
  "#997423", "#4f61b6", "#39a1ac", "#975052", "#578743", "#675886", "#c78b36", "#3c7190",
  "#a95e83", "#4f987c", "#ad5740", "#4173a3", "#9777b1", "#927042", "#497f80", "#cb6672",
  "#668d36", "#6a74c9", "#b37f79", "#397c63", "#896ab2", "#b47a3b",
];
const otherColor = "#a4aec6";
const percent = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 1 });
const stackedLayout = "(max-width: 1000px)";

const fullTurn = 2 * Math.PI;
const startAngle = 1.5 * Math.PI;
const plotWidth = 360;
const plotHeight = 216;
const centerX = 180;
const centerY = 106;
const outerRadius = 145;
const innerRadius = 85;
const tilt = 0.55;
const depth = 21;
const unfoldOrigin = `${(centerX - outerRadius) / plotWidth * 100}% ${centerY / plotHeight * 100}%`;

function point(radius: number, angle: number, offset = 0) {
  return `${centerX + radius * Math.cos(angle)},${centerY + radius * tilt * Math.sin(angle) + offset}`;
}

function arc(radius: number, start: number, end: number, offset = 0) {
  const middle = (start + end) / 2;
  const command = `A${radius},${radius * tilt} 0 0,${end > start ? 1 : 0}`;
  return `${command} ${point(radius, middle, offset)} ${command} ${point(radius, end, offset)}`;
}

function wall(radius: number, start: number, end: number, visibleStart: number, visibleEnd: number) {
  const from = Math.max(start, visibleStart);
  const to = Math.min(end, visibleEnd);
  if (from >= to) return null;
  return `M${point(radius, from)} ${arc(radius, from, to)} L${point(radius, to, depth)} ${arc(radius, to, from, depth)} Z`;
}

function useRanking(path: string | null, revision: number, metric: Metric, topN: number) {
  const { data, error, loading } = useApi<Ranking>(path, revision);
  const ranking = useMemo(() => {
    const rows = [...(data?.rows ?? [])].sort((a, b) =>
      (b[metric] ?? -1) - (a[metric] ?? -1) || a.name.localeCompare(b.name, "ko-KR"));
    const positive = rows.filter((row) => (row[metric] ?? 0) > 0);
    const total = positive.reduce((sum, row) => sum + (row[metric] ?? 0), 0);
    const slices: DonutSlice[] = positive.slice(0, topN).map((row, index) => ({
      name: row.name, value: row[metric] ?? 0, color: colors[index], row,
    }));
    if (positive.length > topN) {
      const other = positive.slice(topN);
      slices.push({ name: `기타 (${display(other.length)}개)`, color: otherColor,
        value: other.reduce((sum, row) => sum + (row[metric] ?? 0), 0) });
    }
    let angle = startAngle;
    const segments = slices.map((slice, index) => {
      const start = angle;
      const end = index === slices.length - 1 ? startAngle + fullTurn : start + slice.value / total * fullTurn;
      angle = end;
      return { ...slice, start, end };
    });
    return { rows, segments, total };
  }, [data, metric, topN]);
  return { ...ranking, error, loading };
}

function branchRoute(source: DOMRect, target: DOMRect, overlay: DOMRect, angle: number) {
  const sourceScale = source.width / plotWidth;
  const targetScale = target.width / plotWidth;
  const x = source.left - overlay.left + centerX * sourceScale;
  const y = source.top - overlay.top + centerY * sourceScale;
  const front = angle <= Math.PI;
  const wallRadius = outerRadius * tilt + (front ? depth : 0);
  const startX = x + outerRadius * sourceScale * Math.cos(angle);
  const startY = y + wallRadius * sourceScale * Math.sin(angle);

  // Follow the outside of the ring so a branch from the far side stays off the other slices.
  const rx = (outerRadius + 10) * sourceScale;
  const ry = (wallRadius + 10) * sourceScale;
  const exitAngle = front ? Math.min(angle, Math.PI / 10) : Math.max(angle, fullTurn - Math.PI / 10);
  const exitX = x + rx * Math.cos(exitAngle);
  const exitY = y + ry * Math.sin(exitAngle);
  const endX = target.left - overlay.left + (centerX - outerRadius) * targetScale;
  const endY = target.top - overlay.top + centerY * targetScale;
  const span = endX - exitX;
  let around = `L${exitX},${exitY}`;
  let bendX = exitX + span * 0.25;
  let bendY = exitY;
  if (exitAngle !== angle) {
    const sweep = front ? -1 : 1;
    const entry = angle + sweep * Math.min(0.08, Math.abs(exitAngle - angle) / 2);
    around = `Q${x + rx * Math.cos(angle)},${y + ry * Math.sin(angle)} ${x + rx * Math.cos(entry)},${y + ry * Math.sin(entry)} ` +
      `A${rx},${ry} 0 0,${front ? 0 : 1} ${exitX},${exitY}`;
    const tangentX = rx * Math.abs(Math.sin(exitAngle));
    const tangentY = sweep * ry * Math.cos(exitAngle);
    const control = Math.min(span * 0.25, 26 * sourceScale) / Math.hypot(tangentX, tangentY);
    bendX = exitX + tangentX * control;
    bendY = exitY + tangentY * control;
  }
  const path = `M${startX},${startY} ${around} C${bendX},${bendY} ${endX - span * 0.3},${endY} ${endX},${endY}`;
  return { path, startX, startY };
}

function DonutBranch({ origin, source, target, onDrawn }: {
  origin: DonutSegment;
  source: PlotRef;
  target: PlotRef;
  onDrawn: () => void;
}) {
  const overlay = useRef<SVGSVGElement>(null);
  const [route, setRoute] = useState<ReturnType<typeof branchRoute>>();
  const angle = ((origin.start + origin.end) / 2) % fullTurn;

  useLayoutEffect(() => {
    const canvas = overlay.current;
    const parent = source.current;
    const child = target.current;
    if (!canvas || !parent?.parentElement || !child?.parentElement) return;

    const update = () => {
      const region = canvas.getBoundingClientRect();
      const sourceBox = parent.getBoundingClientRect();
      const targetBox = child.getBoundingClientRect();
      if (region.width > 0 && sourceBox.width > 0 && targetBox.width > 0) {
        setRoute(branchRoute(sourceBox, targetBox, region, angle));
      } else {
        setRoute(undefined);
      }
    };

    // The chart centers move as their panels resize, even when each plot's width stays fixed.
    const observer = new ResizeObserver(update);
    observer.observe(parent.parentElement);
    observer.observe(child.parentElement);
    update();
    return () => observer.disconnect();
  }, [angle, source, target]);

  return <svg ref={overlay} className="donut-branch" aria-hidden="true" focusable="false">
    {route && <>
      <path className="donut-branch-line donut-branch-outline" d={route.path} pathLength={1} />
      <path className="donut-branch-line" d={route.path} pathLength={1} stroke={origin.color} onAnimationEnd={onDrawn} />
      <circle className="donut-branch-pin" cx={route.startX} cy={route.startY} r={4} fill={origin.color} />
    </>}
  </svg>;
}

function DonutChart({ ranking, selected, label, metricLabel, unit, plotRef, onActivate }: {
  ranking: ReturnType<typeof useRanking>;
  selected?: string;
  label: string;
  metricLabel: string;
  unit: string;
  plotRef: PlotRef;
  onActivate: (slice: DonutSlice) => void;
}) {
  const id = useId();
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const { segments, total, rows, error, loading } = ranking;
  const active = segments.find((slice) => slice.name === hovered) ?? segments.find((slice) => slice.name === focused)
    ?? segments.find((slice) => slice.row && slice.name === selected);

  return <div className="donut-stage">
    <div ref={plotRef} className="donut-plot" style={{ aspectRatio: plotWidth / plotHeight }}>
      {segments.length ? <svg viewBox={`0 0 ${plotWidth} ${plotHeight}`} className="donut-chart" style={{ transformOrigin: unfoldOrigin }}
        role="group" aria-label={`${label} ${metricLabel} 도넛 차트`}>
        <defs><radialGradient id={id}>
          <stop offset="0%" stopColor="#0e2160" stopOpacity=".21" />
          <stop offset="100%" stopColor="#0e2160" stopOpacity="0" />
        </radialGradient></defs>
        <ellipse cx={centerX} cy="192" rx="154" ry="20" fill={`url(#${id})`} />
        {segments.map((slice) => {
          const { start, end } = slice;
          const top = `M${point(outerRadius, start)} ${arc(outerRadius, start, end)} L${point(innerRadius, end)} ${arc(innerRadius, end, start)} Z`;
          const outer = wall(outerRadius, start, end, fullTurn, fullTurn + Math.PI);
          const innerBefore = wall(innerRadius, start, end, Math.PI, fullTurn);
          const innerAfter = wall(innerRadius, start, end, fullTurn + Math.PI, 2 * fullTurn);
          const pressed = slice.row != null && slice.row.name === selected;
          const action = slice.row ? label === "라인" ? "상세설비 보기" : "고장이력 보기" : "나머지 항목을 표에서 보기";
          return <g key={slice.row ? `row/${slice.name}` : "other"} className="donut-segment" role="button" tabIndex={0}
            aria-label={`${slice.name}, ${display(slice.value)}${unit}, ${percent.format(slice.value / total)}, ${action}`}
            aria-pressed={label === "라인" && slice.row ? pressed : undefined}
            onClick={() => onActivate(slice)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onActivate(slice);
              }
            }}
            onPointerEnter={() => setHovered(slice.name)} onPointerLeave={() => setHovered(undefined)}
            onFocus={() => setFocused(slice.name)} onBlur={() => setFocused(undefined)}>
            {innerBefore && <path className="donut-wall inner" d={innerBefore} fill={slice.color} />}
            {innerAfter && <path className="donut-wall inner" d={innerAfter} fill={slice.color} />}
            {outer && <path className="donut-wall" d={outer} fill={slice.color} />}
            <path className="donut-surface" d={top} fill={slice.color} />
          </g>;
        })}
        <g className="donut-center" textAnchor="middle" aria-hidden="true">
          <text x={centerX} y="98" className="donut-center-label">{active ? metricLabel : `전체 ${metricLabel}`}</text>
          <text x={centerX} y="123" className="donut-center-value">{display(active?.value ?? total)}<tspan>{unit}</tspan></text>
        </g>
      </svg> : loading ? <Empty><span role="status">차트를 불러오는 중…</span></Empty>
        : error ? <div className="notice error" role="alert">{error}</div>
          : <Empty>{rows.length ? `표시할 ${metricLabel} 값이 없습니다.` : "표시할 집계가 없습니다."}</Empty>}
    </div>
    {!!segments.length && <p className="donut-readout" title={active?.name ?? selected}>{active ? <>
      <span className="donut-key" style={{ backgroundColor: active.color }} aria-hidden />
      <span>{active.name}</span><strong>{percent.format(active.value / total)}</strong>
    </> : selected ?? (label === "라인" ? "라인을 선택하면 상세설비를 볼 수 있습니다." : "상세설비를 선택하면 고장이력을 볼 수 있습니다.")}</p>}
  </div>;
}

function RankingPanel({ label, title, ranking, metric, selected, plotRef, onSelect, onReset }: {
  label: "라인" | "상세설비";
  title?: string;
  ranking: ReturnType<typeof useRanking>;
  metric: Metric;
  selected?: string;
  plotRef: PlotRef;
  onSelect: (name: string) => void;
  onReset?: () => void;
}) {
  const id = useId();
  const otherStart = useRef<HTMLButtonElement>(null);
  const metricLabel = metric === "count" ? "건수" : "정지시간";
  const unit = metric === "count" ? "건" : "분";
  const { rows, segments, total, loading } = ranking;
  const otherIndex = segments.findIndex((slice) => !slice.row);
  const action = label === "라인" ? "상세설비 보기" : "고장이력 보기";

  return <section className="ranking-panel" aria-labelledby={`${id}-heading`} aria-busy={loading}>
    <div className="ranking-heading">
      <div>
        <h3 id={`${id}-heading`}>{label}별 고장</h3>
        {title && <p className="ranking-scope" title={title}>{title}</p>}
      </div>
      {onReset && <button type="button" className="button secondary ranking-reset" onClick={onReset}>
        <RotateCcw size={14} aria-hidden /> 전체 라인
      </button>}
    </div>
    <DonutChart ranking={ranking} selected={selected} label={label} metricLabel={metricLabel} unit={unit} plotRef={plotRef}
      onActivate={(slice) => {
        if (slice.row) onSelect(slice.name);
        else otherStart.current?.focus();
      }} />
    <div className="ranking-table-heading">
      <h3 id={`${id}-table`}>{label === "라인" ? "주요 고장 라인" : "주요 고장 상세설비"}</h3>
      {!!rows.length && <span>총 {display(rows.length)}개</span>}
    </div>
    <div className="table-scroll ranking-scroll" role="region" aria-labelledby={`${id}-table`} tabIndex={0}>
      <table className="ranking-table" aria-labelledby={`${id}-table`}>
        <thead><tr>
          <th scope="col" className="numeric">순위</th><th scope="col">{label}</th>
          <th scope="col" className="numeric" aria-sort={metric === "count" ? "descending" : undefined}>건수</th>
          <th scope="col" className="numeric" aria-sort={metric === "total_minutes" ? "descending" : undefined}>정지(분)</th>
          <th scope="col" className="numeric" aria-label={`${metricLabel} 비중`}>비중</th>
        </tr></thead>
        <tbody>
          {rows.map((row, index) => <tr key={row.name} className={row.name === selected ? "ranking-selected" : undefined}
            onClick={() => onSelect(row.name)}>
            <td className="numeric ranking-position">{index + 1}</td>
            <td><button type="button" className="ranking-row-button" aria-label={`${row.name}, ${action}`}
              aria-pressed={label === "라인" ? row.name === selected : undefined}
              ref={index === otherIndex ? otherStart : undefined}>
              <span className="donut-key" style={{ backgroundColor: segments[index]?.color ?? otherColor }} aria-hidden />
              <span>{row.name}</span><ArrowRight size={14} aria-hidden />
            </button></td>
            <td className="numeric">{display(row.count)}</td>
            <td className="numeric">{display(row.total_minutes)}</td>
            <td className="numeric">{total > 0 && row[metric] != null ? percent.format((row[metric] ?? 0) / total) : "—"}</td>
          </tr>)}
          {!rows.length && <tr><td colSpan={5} className="table-empty">{loading ? "불러오는 중…" : "표시할 항목이 없습니다."}</td></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

export function OverviewDrilldown({ revision, metric, topN, onHistory }: {
  revision: number;
  metric: Metric;
  topN: number;
  onHistory: (filter: Filter) => void;
}) {
  const [line, setLine] = useState<string>();
  const [branchDrawn, setBranchDrawn] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const source = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const path = "/overview/drilldown";
  const lines = useRanking(path, revision, metric, topN);
  const modules = useRanking(line === undefined ? null : `${path}${params({ line })}`, revision, metric, topN);
  const selectedRow = lines.rows.find((row) => row.name === line);
  const origin = selectedRow && (lines.segments.find((slice) => slice.row === selectedRow)
    ?? ((selectedRow[metric] ?? 0) > 0 ? lines.segments.find((slice) => !slice.row) : undefined));

  function selectLine(next: string) {
    if (next === line) return;
    setBranchDrawn(false);
    setLine(next);
  }

  useEffect(() => {
    if (line !== undefined && window.matchMedia(stackedLayout).matches) {
      detail.current?.scrollIntoView({ block: "start" });
    }
  }, [line]);

  return <div className={`ranking-layout${line !== undefined ? " ranking-split" : ""}`}>
    <div ref={root} className="ranking-pane" tabIndex={-1}>
      <RankingPanel label="라인" ranking={lines} metric={metric} selected={line} plotRef={source} onSelect={selectLine} />
    </div>
    {line !== undefined && <>
      <div ref={detail} className="ranking-pane ranking-detail" data-branch-pending={!!origin && !branchDrawn}>
        <RankingPanel key={line} label="상세설비" title={line} ranking={modules} metric={metric} plotRef={target}
          onReset={() => { setLine(undefined); root.current?.focus(); }}
          onSelect={(name) => onHistory({ field: "overview_module", value: name, also: { field: "line", value: line } })} />
      </div>
      {origin && <DonutBranch key={line} origin={origin} source={source} target={target} onDrawn={() => setBranchDrawn(true)} />}
    </>}
  </div>;
}
