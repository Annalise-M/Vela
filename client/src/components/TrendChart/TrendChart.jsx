import { useState, useMemo } from 'react';
import { ParentSize } from '@visx/responsive';
import { Group } from '@visx/group';
import { LinePath, AreaClosed } from '@visx/shape';
import { scaleLinear, scalePoint } from '@visx/scale';
import { AxisBottom, AxisLeft } from '@visx/axis';
import { GridRows } from '@visx/grid';
import { curveMonotoneX } from '@visx/curve';
import { useTooltip, TooltipWithBounds, defaultStyles } from '@visx/tooltip';
import { localPoint } from '@visx/event';
import styles from './TrendChart.module.css';

const DEFAULT_METRICS = [
  { key: 'visits', label: 'Visits', color: '#c97b5a' },
  { key: 'favorites', label: 'Favorites', color: '#7a9e7e' },
  { key: 'sales', label: 'Sales', color: '#6b8cae' },
];

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const margin = { top: 24, right: 24, bottom: 44, left: 52 };

function TrendChartInner({ data, width, height, metrics }) {
  const METRICS = metrics || DEFAULT_METRICS;
  const [active, setActive] = useState(new Set([METRICS[0].key]));

  function toggle(key) {
    setActive(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  const { showTooltip, hideTooltip, tooltipData, tooltipLeft, tooltipTop, tooltipOpen } = useTooltip();

  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;

  const xScale = useMemo(() =>
    scalePoint({
      domain: (data || []).map(d => d.date),
      range: [0, innerWidth],
      padding: 0.4,
    }),
    [data, innerWidth]
  );

  const activeMetrics = METRICS.filter(m => active.has(m.key));

  const yMax = useMemo(() => {
    if (!data || data.length === 0) return 10;
    let max = 0;
    for (const d of data) {
      for (const m of activeMetrics) {
        const v = d[m.key] ?? 0;
        if (v > max) max = v;
      }
    }
    return Math.max(max * 1.15, 1);
  }, [data, activeMetrics]);

  const yScale = useMemo(() =>
    scaleLinear({
      domain: [0, yMax],
      range: [innerHeight, 0],
      nice: true,
    }),
    [yMax, innerHeight]
  );

  if (!data || data.length === 0) {
    return (
      <div className={styles.empty}>
        <p>Not enough data yet. Generate a few briefs to see trends.</p>
      </div>
    );
  }

  const handleMouseMove = (event) => {
    const point = localPoint(event);
    if (!point) return;
    const x = point.x - margin.left;
    const dates = data.map(d => d.date);
    const positions = dates.map(d => xScale(d));
    let closestIdx = 0;
    let closestDist = Infinity;
    for (let i = 0; i < positions.length; i++) {
      const dist = Math.abs(positions[i] - x);
      if (dist < closestDist) {
        closestDist = dist;
        closestIdx = i;
      }
    }
    const datum = data[closestIdx];
    showTooltip({
      tooltipData: datum,
      tooltipLeft: xScale(datum.date) + margin.left,
      tooltipTop: margin.top,
    });
  };

  return (
    <div className={styles.chartWrap}>
      <div className={styles.toggles} role="toolbar" aria-label="Metric toggles">
        {METRICS.map(m => (
          <button
            key={m.key}
            className={`${styles.toggle} ${active.has(m.key) ? styles.toggleActive : ''}`}
            style={active.has(m.key) ? { background: m.color, borderColor: m.color } : {}}
            onClick={() => toggle(m.key)}
            aria-pressed={active.has(m.key)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <svg width={width} height={height}>
        <defs>
          {activeMetrics.map(m => (
            <linearGradient key={`grad-${m.key}`} id={`area-gradient-${m.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={m.color} stopOpacity={0.2} />
              <stop offset="100%" stopColor={m.color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <Group left={margin.left} top={margin.top}>
          <GridRows
            scale={yScale}
            width={innerWidth}
            numTicks={5}
            stroke="var(--color-border, #f0ebe5)"
            strokeDasharray="3,3"
            strokeOpacity={0.7}
          />
          {activeMetrics.map(m => (
            <AreaClosed
              key={`area-${m.key}`}
              data={data}
              x={d => xScale(d.date)}
              y={d => yScale(d[m.key] ?? 0)}
              yScale={yScale}
              curve={curveMonotoneX}
              fill={`url(#area-gradient-${m.key})`}
            />
          ))}
          {activeMetrics.map(m => (
            <LinePath
              key={`line-${m.key}`}
              data={data}
              x={d => xScale(d.date)}
              y={d => yScale(d[m.key] ?? 0)}
              curve={curveMonotoneX}
              stroke={m.color}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {/* Data point dots */}
          {activeMetrics.map(m =>
            data.map((d, i) => (
              <circle
                key={`dot-${m.key}-${i}`}
                cx={xScale(d.date)}
                cy={yScale(d[m.key] ?? 0)}
                r={4}
                fill="var(--color-surface, #fff)"
                stroke={m.color}
                strokeWidth={2}
              />
            ))
          )}
          {/* Tooltip hover line */}
          {tooltipOpen && tooltipData && (
            <>
              <line
                x1={xScale(tooltipData.date)}
                x2={xScale(tooltipData.date)}
                y1={0}
                y2={innerHeight}
                stroke="var(--color-muted, #8a8a8a)"
                strokeWidth={1}
                strokeDasharray="4,4"
                strokeOpacity={0.5}
                pointerEvents="none"
              />
              {activeMetrics.map(m => (
                <circle
                  key={`hover-${m.key}`}
                  cx={xScale(tooltipData.date)}
                  cy={yScale(tooltipData[m.key] ?? 0)}
                  r={6}
                  fill={m.color}
                  stroke="var(--color-surface, #fff)"
                  strokeWidth={2.5}
                  pointerEvents="none"
                />
              ))}
            </>
          )}
          {/* Invisible rect for mouse events */}
          <rect
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            onMouseMove={handleMouseMove}
            onMouseLeave={hideTooltip}
            onTouchMove={handleMouseMove}
            onTouchEnd={hideTooltip}
          />
          <AxisBottom
            top={innerHeight}
            scale={xScale}
            tickFormat={formatDate}
            numTicks={Math.min(data.length, 8)}
            tickLabelProps={{
              fill: 'var(--color-muted, #8a8a8a)',
              fontSize: 11,
              fontFamily: 'system-ui, sans-serif',
              textAnchor: 'middle',
              dy: '0.25em',
            }}
            stroke="transparent"
            tickStroke="transparent"
            tickLength={8}
          />
          <AxisLeft
            scale={yScale}
            numTicks={5}
            tickLabelProps={{
              fill: 'var(--color-muted, #8a8a8a)',
              fontSize: 11,
              fontFamily: 'system-ui, sans-serif',
              textAnchor: 'end',
              dx: '-0.5em',
              dy: '0.33em',
            }}
            stroke="transparent"
            tickStroke="transparent"
          />
        </Group>
      </svg>
      {tooltipOpen && tooltipData && (
        <TooltipWithBounds
          left={tooltipLeft}
          top={tooltipTop - 12}
          style={{
            ...defaultStyles,
            background: 'var(--color-surface, #fff)',
            border: '1px solid var(--color-border, #f0ebe5)',
            borderRadius: '8px',
            padding: '10px 14px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
            fontFamily: 'system-ui, sans-serif',
            fontSize: '0.75rem',
            color: 'var(--color-dark, #2c2c2c)',
            lineHeight: 1.6,
          }}
        >
          <div className={styles.tooltipDate}>{formatDate(tooltipData.date)}</div>
          {activeMetrics.map(m => (
            <div key={m.key} className={styles.tooltipRow}>
              <span className={styles.tooltipDot} style={{ background: m.color }} />
              <span className={styles.tooltipLabel}>{m.label}</span>
              <span className={styles.tooltipValue}>{tooltipData[m.key] ?? 0}</span>
            </div>
          ))}
        </TooltipWithBounds>
      )}
    </div>
  );
}

export default function TrendChart({ data, metrics }) {
  return (
    <ParentSize debounceTime={100}>
      {({ width }) => (
        <TrendChartInner data={data} width={width} height={Math.min(width * 0.5, 320)} metrics={metrics} />
      )}
    </ParentSize>
  );
}
