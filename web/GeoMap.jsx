import React, { useEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import { geoPath, geoNaturalEarth1 } from 'd3-geo';
import world from 'world-atlas/countries-110m.json';
import usStates from 'us-atlas/states-10m.json';

// World in dots → click the US → the camera zooms in and the states fade in, each coloured by
// how its people reacted. One projection for both, so the zoom is a real camera move.
const ABBR = { Alabama: 'AL', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY', Alaska: 'AK', Hawaii: 'HI' };
export const STATE_NAME = Object.fromEntries(Object.entries(ABBR).map(([n, a]) => [a, n]));
const WW = 1000, WH = 520, WSTEP = 6, F = 7, USTEP = 7;
const ROT = [97, 0];
const PROJ = geoNaturalEarth1().rotate(ROT).fitExtent([[0, 0], [WW, WH]], { type: 'Sphere' });

let GEO = null;
function geo() {
  if (GEO) return GEO;
  // world dots
  const countries = feature(world, world.objects.countries).features.filter((f) => f.id !== '010');
  const c = document.createElement('canvas'); c.width = WW; c.height = WH;
  const ctx = c.getContext('2d'), path = geoPath(PROJ, ctx);
  countries.forEach((f) => { ctx.fillStyle = f.id === '840' ? 'rgb(1,0,7)' : 'rgb(2,0,7)'; ctx.beginPath(); path(f); ctx.fill(); });
  const img = ctx.getImageData(0, 0, WW, WH).data, wdots = [];
  for (let y = WSTEP / 2; y < WH; y += WSTEP) for (let x = WSTEP / 2; x < WW; x += WSTEP) {
    const o = (Math.floor(y) * WW + Math.floor(x)) * 4;
    if (img[o + 3] > 160) wdots.push({ x, y, us: img[o] === 1 });
  }
  // lower-48 bounds in world space
  const states = feature(usStates, usStates.objects.states).features.map((f) => ({ ...f, abbr: ABBR[f.properties.name] })).filter((f) => f.abbr);
  const l48 = states.filter((f) => f.abbr !== 'AK' && f.abbr !== 'HI');
  const bp = geoPath(PROJ);
  let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
  l48.forEach((f) => { const [[a, b], [cc, d]] = bp.bounds(f); x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, cc); y1 = Math.max(y1, d); });
  // state dots on a finer grid
  const uw = Math.ceil((x1 - x0) * F), uh = Math.ceil((y1 - y0) * F);
  const pU = geoNaturalEarth1().rotate(ROT).scale(PROJ.scale() * F).translate([(PROJ.translate()[0] - x0) * F, (PROJ.translate()[1] - y0) * F]);
  const u = document.createElement('canvas'); u.width = uw; u.height = uh;
  const uc = u.getContext('2d'), upath = geoPath(pU, uc);
  l48.forEach((f, i) => { uc.fillStyle = `rgb(${i + 1},0,7)`; uc.beginPath(); upath(f); uc.fill(); });
  const ui = uc.getImageData(0, 0, uw, uh).data, udots = [];
  for (let y = USTEP / 2; y < uh; y += USTEP) for (let x = USTEP / 2; x < uw; x += USTEP) {
    const o = (Math.floor(y) * uw + Math.floor(x)) * 4;
    if (ui[o + 3] > 200 && ui[o + 2] === 7 && l48[ui[o] - 1]) udots.push({ x: x0 + x / F, y: y0 + y / F, s: l48[ui[o] - 1].abbr });
  }
  GEO = { wdots, udots, box: { x0, y0, x1, y1 } };
  return GEO;
}

const INK = [13, 16, 17], OR = [255, 77, 0];
const mix = (a) => `rgb(${INK.map((v, j) => Math.round(v + (OR[j] - v) * a)).join(',')})`;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v) => Math.max(0, Math.min(1, v));

export default function GeoMap({ values, selected, onSelect, cities, level, onLevel, height = 520, padRight = 0, padTop = 0 }) {
  const cv = useRef(null);
  const [hover, setHover] = useState(null);
  const G = useMemo(() => geo(), []);
  const z = useRef({ p: level === 'us' ? 1 : 0, from: 0, to: level === 'us' ? 1 : 0, t0: 0 });
  const live = useRef({});
  live.current = { values, selected, hover, cities };
  const range = useMemo(() => { const v = Object.values(values || {}).filter((x) => x != null); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 1]; }, [values]);
  const cam = useRef(null);

  useEffect(() => { const Z = z.current, to = level === 'us' ? 1 : 0; if (Z.to !== to) { Z.from = Z.p; Z.to = to; Z.t0 = performance.now(); } }, [level]);

  useEffect(() => {
    const c = cv.current, ctx = c.getContext('2d');
    let raf = 0, alive = true; const born = performance.now();
    const draw = (now) => {
      if (!alive) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight;
      if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
      const Z = z.current, dur = 1300;
      const q = clamp((now - Z.t0) / dur); Z.p = Z.from + (Z.to - Z.from) * ease(q);
      const p = Z.p, { box } = G;
      const Wv = Math.max(200, W - padRight), Hv = Math.max(200, H - padTop);
      const k0 = Math.min(Wv / WW, Hv / WH) * 0.96, k1 = Math.min(Wv / (box.x1 - box.x0), Hv / (box.y1 - box.y0)) * 0.86;
      const k = k0 * Math.pow(k1 / k0, p);
      const cx = WW / 2 + ((box.x0 + box.x1) / 2 - WW / 2) * p, cy = WH / 2 + ((box.y0 + box.y1) / 2 - WH / 2) * p;
      const ox = Wv / 2 - cx * k, oy = padTop + Hv / 2 - cy * k;
      cam.current = { k, ox, oy, p };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      const { values: vals, selected: sel, hover: hv, cities: cts } = live.current;
      const intro = clamp((now - born) / 900);
      // world layer
      const wa = 1 - clamp((p - 0.45) / 0.4);
      if (wa > 0) {
        const r = Math.min(4, Math.max(1, WSTEP * k * 0.3));
        const other = new Path2D(), usP = new Path2D();
        for (const d of G.wdots) {
          if (d.x * k + ox < -10 || d.x * k + ox > W + 10) continue;
          const X = ox + d.x * k, Y = oy + d.y * k, rr = r * (d.us ? 1 : 0.85) * intro;
          (d.us ? usP : other).moveTo(X + rr, Y); (d.us ? usP : other).arc(X, Y, rr, 0, 6.2832);
        }
        ctx.globalAlpha = wa * 0.85; ctx.fillStyle = '#c3c8c9'; ctx.fill(other);
        ctx.globalAlpha = wa; ctx.fillStyle = hv === 'US' ? '#ff4d00' : '#0d1011'; ctx.fill(usP);
        if (p < 0.05) {
          const ux = ox + ((box.x0 + box.x1) / 2) * k, uy = oy + box.y0 * k - 14;
          ctx.globalAlpha = 1; ctx.fillStyle = hv === 'US' ? '#ff4d00' : '#0d1011'; ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(hv === 'US' ? 'United States · click to zoom in' : 'United States', ux, uy);
        }
        ctx.globalAlpha = 1;
      }
      // state layer
      const ua = clamp((p - 0.5) / 0.45);
      if (ua > 0) {
        const r = Math.max(1, (USTEP / F) * k * 0.34);
        const groups = new Map();
        for (const d of G.udots) {
          const v = vals ? vals[d.s] : null;
          const a = v == null ? -1 : (v - range[0]) / Math.max(1e-9, range[1] - range[0]);
          const focus = d.s === sel || d.s === hv;
          const col = a < 0 ? '#c5cacb' : mix(0.06 + a * 0.94);
          const key = col + (focus ? 'f' : '');
          if (!groups.has(key)) groups.set(key, new Path2D());
          const X = ox + d.x * k, Y = oy + d.y * k, rr = r * (focus ? 1.4 : 1);
          const pth = groups.get(key); pth.moveTo(X + rr, Y); pth.arc(X, Y, rr, 0, 6.2832);
        }
        ctx.globalAlpha = ua; groups.forEach((pth, key) => { ctx.fillStyle = key.replace('f', ''); ctx.fill(pth); });
        for (const cty of cts || []) {
          const pt = PROJ([cty.lon, cty.lat]); if (!pt) continue;
          const X = ox + pt[0] * k, Y = oy + pt[1] * k, ph = (now / 1600) % 1;
          ctx.strokeStyle = `rgba(255,77,0,${(1 - ph) * ua})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X, Y, 7 + ph * 24, 0, 6.2832); ctx.stroke();
          ctx.fillStyle = '#ff4d00'; ctx.beginPath(); ctx.arc(X, Y, 7, 0, 6.2832); ctx.fill();
          ctx.fillStyle = '#0d1011'; ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = X > W * 0.7 ? 'right' : 'left';
          ctx.fillText(cty.name, X + (X > W * 0.7 ? -14 : 14), Y - 12);
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [G, range, padRight, padTop]);

  const pickAt = (e) => {
    const C = cam.current; if (!C) return null;
    const b = cv.current.getBoundingClientRect(), x = (e.clientX - b.left - C.ox) / C.k, y = (e.clientY - b.top - C.oy) / C.k;
    if (C.p < 0.5) {
      let best = null, bd = (WSTEP * 1.5) ** 2;
      for (const d of G.wdots) { const dd = (d.x - x) ** 2 + (d.y - y) ** 2; if (dd < bd) { bd = dd; best = d; } }
      return best ? (best.us ? 'US' : 'other') : null;
    }
    let best = null, bd = ((USTEP / F) * 1.6) ** 2;
    for (const d of G.udots) { const dd = (d.x - x) ** 2 + (d.y - y) ** 2; if (dd < bd) { bd = dd; best = d.s; } }
    return best;
  };
  const inUS = level === 'us';
  const tip = hover && hover !== 'US' && hover !== 'other' && inUS ? `${STATE_NAME[hover]}${values && values[hover] != null ? ` · ${Math.round(values[hover] * 100)}% leave` : ''}` : hover === 'other' && !inUS ? 'Coming soon: needs its own persona set' : null;

  return (
    <div className="geo" style={{ position: 'relative' }}>
      <canvas ref={cv} style={{ width: '100%', height, display: 'block', cursor: hover === 'US' || (inUS && hover) ? 'pointer' : 'default' }}
        onMouseMove={(e) => setHover(pickAt(e))} onMouseLeave={() => setHover(null)}
        onClick={(e) => { const h = pickAt(e); if (!inUS && h === 'US') onLevel('us'); else if (inUS && h && h.length === 2 && onSelect) onSelect(h); }}
        aria-label={inUS ? 'United States in dots, coloured by reaction' : 'World map in dots; the United States is selectable'} />
      {inUS && <button className="geo-back" onClick={() => onLevel('world')}>← All countries</button>}
      {tip && <div className="map-tip">{tip}</div>}
    </div>
  );
}
