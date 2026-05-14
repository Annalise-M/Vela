import { LinePath } from '@visx/shape';
import { scaleLinear } from '@visx/scale';
import { curveMonotoneX } from '@visx/curve';

export default function Sparkline({ data, width = 60, height = 20, color = '#c97b5a' }) {
  if (!data || data.length < 2) return null;

  const xScale = scaleLinear({
    domain: [0, data.length - 1],
    range: [0, width],
  });

  const values = data.map(d => d.ctr);
  const yScale = scaleLinear({
    domain: [Math.min(...values) * 0.8, Math.max(...values) * 1.2 || 1],
    range: [height, 0],
  });

  return (
    <svg width={width} height={height} aria-hidden="true">
      <LinePath
        data={data}
        x={(_, i) => xScale(i)}
        y={(d) => yScale(d.ctr)}
        stroke={color}
        strokeWidth={1.5}
        curve={curveMonotoneX}
      />
    </svg>
  );
}
