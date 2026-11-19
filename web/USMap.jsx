import React, { useEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import { geoPath, geoAlbersUsa } from 'd3-geo';
import us from 'us-atlas/states-albers-10m.json';

// The US drawn in dots. Each dot belongs to a state; colour = how hard that state's people reacted.
const ABBR = { Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY' };
const FEATURES = feature(us, us.objects.states).features.map((f) => ({ ...f, abbr: ABBR[f.properties.name] })).filter((f) => f.abbr);
const VW = 975, VH = 610, STEP = 6.5;
const PROJ = geoAlbersUsa().scale(1300).translate([487.5, 305]);

// rasterise states into a dot grid once
let DOTS = null;
function dotGrid() {
  if (DOTS) return DOTS;
  const c = document.createElement('canvas'); c.width = VW; c.height = VH;
  const ctx = c.getContext('2d'), path = geoPath(null, ctx);
  FEATURES.forEach((f, i) => { ctx.fillStyle = `rgb(${(i + 1) & 255},${((i + 1) >> 8) & 255},7)`; ctx.beginPath(); path(f); ctx.fill(); });
  const img = ctx.getImageData(0, 0, VW, VH).data;
  DOTS = [];
  for (let y = STEP / 2; y < VH; y += STEP) for (let x = STEP / 2; x < VW; x += STEP) {
    const o = (Math.floor(y) * VW + Math.floor(x)) * 4;
    if (img[o + 3] > 200 && img[o + 2] === 7) { const i = img[o] + (img[o + 1] << 8) - 1; if (FEATURES[i]) DOTS.push({ x, y, s: FEATURES[i].abbr }); }
  }
  return DOTS;
}

const INK = [13, 16, 17], OR = [255, 77, 0], FAINT = '#c5cacb';
const mix = (a) => `rgb(${INK.map((v, j) => Math.round(v + (OR[j] - v) * a)).join(',')})`;
export const STATE_NAME = Object.fromEntries(Object.entries(ABBR).map(([n, a]) => [a, n]));

export default function USMap({ values, selected, onSelect, cities, height = 520 }) {
  const cv = useRef(null);
  const [hover, setHover] = useState(null);
  const dots = useMemo(() => (typeof document !== 'undefined' ? dotGrid() : []), []);
  const range = useMemo(() => {
    const v = Object.values(values || {}).filter((x) => x != null);
    return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1];
  }, [values]);

  useEffect(() => {
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, alive = true, t0 = performance.now();
    const draw = (now) => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const k = Math.min(W / VW, H / VH), ox = (W - VW * k) / 2, oy = (H - VH * k) / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const el = now - t0, r = Math.max(1.1, STEP * k * 0.34);
      const groups = new Map();
      for (const d of dots) {
        const v = values ? values[d.s] : null;
        const a = v == null ? -1 : (v - range[0]) / Math.max(1e-9, range[1] - range[0]);
        const appear = Math.min(1, Math.max(0, (el - d.x * 0.9) / 400));
        if (appear <= 0) continue;
        const focus = (selected && d.s === selected) || (hover && d.s === hover);
        const col = a < 0 ? FAINT : mix(0.08 + a * 0.92);
        const key = col + (focus ? '|f' : '');
        if (!groups.has(key)) groups.set(key, new Path2D());
        const rr = r * appear * (focus ? 1.35 : 1);
        const p = groups.get(key); p.moveTo(ox + d.x * k + rr, oy + d.y * k); p.arc(ox + d.x * k, oy + d.y * k, rr, 0, 6.2832);
      }
      groups.forEach((p, key) => { ctx.fillStyle = key.split('|')[0]; ctx.fill(p); });
      for (const cty of cities || []) {
        const pt = PROJ([cty.lon, cty.lat]); if (!pt) continue;
        const x = ox + pt[0] * k, y = oy + pt[1] * k, ph = ((el / 1600) % 1);
        ctx.strokeStyle = `rgba(255,77,0,${1 - ph})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6 + ph * 22, 0, 6.2832); ctx.stroke();
        ctx.fillStyle = '#ff4d00'; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.2832); ctx.fill();
        ctx.fillStyle = '#0d1011'; ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(cty.name, x + 12, y - 10);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [dots, values, range, selected, hover, cities]);

  const at = (e) => {
    const c = cv.current, b = c.getBoundingClientRect(), W = b.width, H = b.height;
    const k = Math.min(W / VW, H / VH), ox = (W - VW * k) / 2, oy = (H - VH * k) / 2;
    const x = (e.clientX - b.left - ox) / k, y = (e.clientY - b.top - oy) / k;
    let best = null, bd = (STEP * 1.2) ** 2;
    for (const d of dots) { const dd = (d.x - x) ** 2 + (d.y - y) ** 2; if (dd < bd) { bd = dd; best = d.s; } }
    return best;
  };

  return (
    <div className="usmap" style={{ position: 'relative' }}>
      <canvas ref={cv} style={{ width: '100%', height, display: 'block', cursor: onSelect ? 'pointer' : 'default' }}
        onMouseMove={(e) => setHover(at(e))} onMouseLeave={() => setHover(null)}
        onClick={(e) => { const s = at(e); if (s && onSelect) onSelect(s); }} aria-label="Map of the United States in dots" />
      {hover && <div className="map-tip">{STATE_NAME[hover]}{values && values[hover] != null ? ` · ${Math.round(values[hover] * 100)}% left` : ''}</div>}
    </div>
  );
}
