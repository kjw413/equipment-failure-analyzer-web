"use client";

import { useEffect, useRef, useState } from "react";
import { Empty } from "./data-grid";
import { display, type RecordRow } from "./lib";

export type Metric = "count" | "total_minutes";

export function TrendChart({ rows, metric, periodLabel, onDrill }: {
  rows: RecordRow[];
  metric: Metric;
  periodLabel: string;
  onDrill?: (row: RecordRow) => void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [hovered, setHovered] = useState<number>();
  const [focused, setFocused] = useState<number>();

  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setAvailableWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const values = rows.map((row) => {
    const value = row[metric];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  });
  const isCount = metric === "count";
  if (values.every((value) => value === null)) {
    return <Empty>{isCount ? "표시할 건수가 없습니다." : "정지시간이 기록된 기간이 없습니다."}</Empty>;
  }

  const maximum = Math.max(0, ...values.map((value) => value ?? 0));
  const targetStep = maximum / 4 || 1;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = Math.max(isCount ? 1 : 0.001, magnitude * ([1, 2, 5].find((multiple) => multiple * magnitude >= targetStep) ?? 10));
  const divisions = Math.ceil(maximum / step) || 4;
  const ticks = Array.from({ length: divisions + 1 }, (_, index) => index * step);

  const height = 255;
  const top = 18;
  const bottom = height - 32;
  const left = Math.max(48, display(divisions * step).length * 8 + 14);
  const rightPadding = 44;
  const width = Math.max(availableWidth, 240, left + rightPadding + (rows.length - 1) * 14);
  const plotWidth = width - left - rightPadding;
  const yFor = (value: number) => bottom - (value / (divisions * step)) * (bottom - top);
  const points = rows.map((row, index) => ({
    row,
    period: display(row.period),
    value: values[index],
    x: left + (rows.length === 1 ? 0.5 : index / (rows.length - 1)) * plotWidth,
  }));
  const path = points.map(({ value, x }, index) => value === null ? "" :
    `${points[index - 1]?.value == null ? "M" : "L"}${x},${yFor(value)}`).join(" ");
  const labelIntervals = Math.min(rows.length - 1, Math.max(1, Math.floor(plotWidth / 88)));
  const labels = Array.from({ length: labelIntervals + 1 }, (_, index) =>
    points[labelIntervals ? Math.round(index * (rows.length - 1) / labelIntervals) : 0]);
  const unit = isCount ? "건" : "분";
  const metricLabel = isCount ? "건수" : "정지시간";
  const activePoint = points[hovered ?? focused ?? -1];
  const activeY = activePoint?.value == null ? 0 : yFor(activePoint.value);

  return <div role="group" aria-label={`${periodLabel} ${metricLabel} 꺾은선 그래프`}>
    <p className="trend-unit">{metricLabel} ({unit})</p>
    <div ref={scroll} className="trend-scroll">
      <div className="trend-plot" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {ticks.map((tick) => <g key={tick}>
            <line className="trend-gridline" x1={left} x2={left + plotWidth} y1={yFor(tick)} y2={yFor(tick)} />
            <text className="trend-label" x={left - 10} y={yFor(tick)} textAnchor="end" dominantBaseline="central">{display(tick)}</text>
          </g>)}
          {labels.map(({ period, x }) => <text className="trend-label" key={period} x={x} y={bottom + 22} textAnchor="middle">{period}</text>)}
          <path className="trend-line" d={path} />
        </svg>
        {points.map(({ row, period, value, x }, index) => {
          if (value === null) return null;
          const label = `${period} ${metricLabel} ${display(value)}${unit}`;
          const pointProps = {
            className: "trend-point",
            style: { left: x, top: yFor(value) },
            onPointerEnter: () => setHovered(index),
            onPointerLeave: () => setHovered(undefined),
            onFocus: () => setFocused(index),
            onBlur: () => setFocused(undefined),
          };
          return onDrill
            ? <button key={period} {...pointProps} type="button" aria-label={`${label}, 일별 보기`} onClick={() => onDrill(row)} />
            : <span key={period} {...pointProps} tabIndex={0} role="img" aria-label={label} />;
        })}
        {activePoint?.value != null && <div className="trend-tooltip" aria-hidden="true" style={{
          left: `clamp(78px, ${activePoint.x}px, calc(100% - 78px))`,
          top: activeY < 42 ? activeY + 12 : activeY - 35,
        }}>
          {activePoint.period} · {display(activePoint.value)}{unit}
        </div>}
      </div>
    </div>
  </div>;
}
