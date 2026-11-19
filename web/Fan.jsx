import React from 'react';

// Fan chart: shaded P10–P90 band, median line, optional dashed baseline and observed dots.
export default function Fan({ band, base, observed, x, fmt, height = 170, color = '#ff4d00' }) {
  const W = 420, Hh = height, L = 46, R = 8, T = 10, B = 22;
  const vals = [...band.p10, ...band.p90, ...(base || []), ...(observed || []).filter((v) => v != null)];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
  const n = band.p50.length;
  const X = (i) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B);
  const area = band.p90.map((v, i) => `${X(i)},${Y(v)}`).join(' ') + ' ' + band.p10.map((v, i) => `${X(n - 1 - i)},${Y(band.p10[n - 1 - i])}`).join(' ');
  const line = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${X(i)},${Y(v)}`).join(' ');
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  return (
    <div className="fan">
      <svg viewBox={`0 0 ${W} ${Hh}`} role="img">
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="rgba(13,16,17,.08)" />
            <text x={L - 6} y={Y(v) + 3} textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        {x.map((lab, i) => (i % Math.ceil(n / 6) === 0 || i === n - 1) && <text key={i} x={X(i)} y={Hh - 6} textAnchor="middle">{lab}</text>)}
        <polygon points={area} fill={color} opacity="0.16" />
        {base && <path d={line(base)} fill="none" stroke="#0d1011" strokeWidth="1.3" strokeDasharray="4 4" />}
        <path d={line(band.p50)} fill="none" stroke={color} strokeWidth="2.2" />
        {observed && observed.map((v, i) => v != null && <circle key={i} cx={X(i)} cy={Y(v)} r="4.5" fill="#0d1011" stroke="#fbfbfa" strokeWidth="1.5" />)}
      </svg>
    </div>
  );
}
