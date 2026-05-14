import { useState } from 'react';
import { ParentSize } from '@visx/responsive';
import {
  XYChart,
  AnimatedAreaSeries,
  AnimatedLineSeries,
  Axis,
  Tooltip,
  Grid,
} from '@visx/xychart';
import styles from './TrendChart.module.css';

const DEFAULT_METRICS = [
  { key: 'visits', label: 'Visits', color: '#c97b5a' },
  { key: 'favorites', label: 'Favorites', color: '#7a9e7e' },
  { key: 'sales', label: 'Sales', color: '#6b8cae' },
];

const accessors = {
  xAccessor: (d) => d.date,
  yAccessor: (key) => (d) => d[key] ?? 0,
};

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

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

  if (!data || data.length === 0) {
    return (
      <div className={styles.empty}>
        <p>Not enough data yet. Generate a few briefs to see trends.</p>
      </div>
    );
  }

  const activeMetrics = METRICS.filter(m => active.has(m.key));

  return (
    <div>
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
      <XYChart
        height={height}
        width={width}
        xScale={{ type: 'band', padding: 0.2 }}
        yScale={{ type: 'linear', nice: true, zero: true }}
        margin={{ top: 16, right: 16, bottom: 40, left: 48 }}
      >
        <Grid columns={false} numTicks={4} lineStyle={{ stroke: '#f0ebe5', strokeWidth: 1 }} />
        <Axis
          orientation="bottom"
          tickFormat={formatDate}
          numTicks={Math.min(data.length, 8)}
          tickLabelProps={{ fill: '#8a8a8a', fontSize: 11, fontFamily: 'system-ui' }}
          strokeWidth={0}
          tickLength={0}
        />
        <Axis
          orientation="left"
          numTicks={4}
          tickLabelProps={{ fill: '#8a8a8a', fontSize: 11, fontFamily: 'system-ui' }}
          strokeWidth={0}
          tickLength={0}
        />
        {activeMetrics.map(m => (
          <AnimatedAreaSeries
            key={`area-${m.key}`}
            dataKey={m.key}
            data={data}
            xAccessor={accessors.xAccessor}
            yAccessor={accessors.yAccessor(m.key)}
            fill={m.color}
            fillOpacity={0.08}
            lineProps={{ stroke: 'transparent' }}
          />
        ))}
        {activeMetrics.map(m => (
          <AnimatedLineSeries
            key={`line-${m.key}`}
            dataKey={m.key}
            data={data}
            xAccessor={accessors.xAccessor}
            yAccessor={accessors.yAccessor(m.key)}
            stroke={m.color}
            strokeWidth={2}
          />
        ))}
        <Tooltip
          snapTooltipToDatumX
          snapTooltipToDatumY
          showSeriesGlyphs
          renderTooltip={({ tooltipData }) => {
            const datum = tooltipData?.nearestDatum?.datum;
            if (!datum) return null;
            return (
              <div className={styles.tooltip}>
                <div className={styles.tooltipDate}>{formatDate(datum.date)}</div>
                {activeMetrics.map(m => (
                  <div key={m.key} className={styles.tooltipRow}>
                    <span className={styles.tooltipDot} style={{ background: m.color }} />
                    <span>{m.label}: {datum[m.key] ?? 0}</span>
                  </div>
                ))}
              </div>
            );
          }}
        />
      </XYChart>
    </div>
  );
}

export default function TrendChart({ data, metrics }) {
  return (
    <ParentSize debounceTime={100}>
      {({ width }) => (
        <TrendChartInner data={data} width={width} height={Math.min(width * 0.5, 300)} metrics={metrics} />
      )}
    </ParentSize>
  );
}
