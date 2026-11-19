import React, { useEffect, useMemo, useRef, useState } from 'react';
import { feature, mesh } from 'topojson-client';
import { geoPath, geoMercator, geoGraticule, geoCentroid } from 'd3-geo';
import world from 'world-atlas/countries-110m.json';
import usStates from 'us-atlas/states-10m.json';

// A light "situation map": real country shapes, a lat/long grid, a crosshair with live coordinates.
// Only the US is selectable (the only market with personas). Click it and the camera flies in;
// the states fade in as dots, coloured by how their people reacted. One projection for both levels.
const ABBR = { Alabama: 'AL', Arizona: 'AZ', Arkansas: 'AR', California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE', 'District of Columbia': 'DC', Florida: 'FL', Georgia: 'GA', Idaho: 'ID', Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS', Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD', Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN', Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE', Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ', 'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC', 'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR', Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC', 'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT', Vermont: 'VT', Virginia: 'VA', Washington: 'WA', 'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY', Alaska: 'AK', Hawaii: 'HI' };
export const STATE_NAME = Object.fromEntries(Object.entries(ABBR).map(([n, a]) => [a, n]));
const WW = 1000, WH = 520, WSTEP = 5, F = 7, USTEP = 5;
const ROT = [97, 0];
// Flat Mercator, cropped to the inhabited latitudes, so the map is a clean rectangle with straight grid lines.
const FRAME = { type: 'Polygon', coordinates: [[[-277 + 0.01, -56], [83 - 0.01, -56], [83 - 0.01, 76], [-277 + 0.01, 76], [-277 + 0.01, -56]]] };
const PROJ = geoMercator().rotate(ROT).fitExtent([[0, 0], [WW, WH]], { type: 'MultiPoint', coordinates: [[-277 + 0.01, -56], [83 - 0.01, 76]] });
const LABELS = ['Canada', 'Mexico', 'Brazil', 'Argentina', 'Russia', 'China', 'India', 'Australia', 'Greenland', 'Algeria', 'Dem. Rep. Congo', 'Kazakhstan', 'Saudi Arabia', 'Indonesia'];

let GEO = null;
function geo() {
  if (GEO) return GEO;
  const P = geoPath(PROJ);
  const countries = feature(world, world.objects.countries).features.filter((f) => f.id !== '010');
  const shapes = countries.map((f) => ({ name: f.properties.name, us: f.id === '840', path: new Path2D(P(f)), c: PROJ(geoCentroid(f)) }));
  const borders = new Path2D(P(mesh(world, world.objects.countries, (a, b) => a !== b)));
  const coast = new Path2D(P(mesh(world, world.objects.countries, (a, b) => a === b)));
  const grat = new Path2D(P(geoGraticule().extent([[-180, -56], [180, 76]]).step([10, 10])()));
  const [[fx0, fy0], [fx1, fy1]] = P.bounds({ type: 'MultiPoint', coordinates: [[-277 + 0.01, -56], [83 - 0.01, 76]] });
  const sphere = new Path2D(); sphere.rect(fx0, fy0, fx1 - fx0, fy1 - fy0);
  // land dots: texture inside every country
  const c = document.createElement('canvas'); c.width = WW; c.height = WH;
  const ctx = c.getContext('2d');
  shapes.forEach((s) => { ctx.fillStyle = s.us ? 'rgb(1,0,7)' : 'rgb(2,0,7)'; ctx.fill(s.path); });
  const img = ctx.getImageData(0, 0, WW, WH).data, wdots = [];
  for (let y = WSTEP / 2; y < WH; y += WSTEP) for (let x = WSTEP / 2; x < WW; x += WSTEP) {
    const o = (Math.floor(y) * WW + Math.floor(x)) * 4;
    if (img[o + 3] > 160) wdots.push({ x, y, us: img[o] === 1 });
  }
  // US states
  const states = feature(usStates, usStates.objects.states).features.map((f) => ({ ...f, abbr: ABBR[f.properties.name] })).filter((f) => f.abbr);
  const l48 = states.filter((f) => f.abbr !== 'AK' && f.abbr !== 'HI');
  const statePaths = l48.map((f) => ({ abbr: f.abbr, path: new Path2D(P(f)) }));
  const stateBorders = new Path2D(P(mesh(usStates, usStates.objects.states, (a, b) => a !== b)));
  let [x0, y0, x1, y1] = [1e9, 1e9, -1e9, -1e9];
  l48.forEach((f) => { const [[a, b], [cc, d]] = P.bounds(f); x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, cc); y1 = Math.max(y1, d); });
  const uw = Math.ceil((x1 - x0) * F), uh = Math.ceil((y1 - y0) * F);
  const pU = geoMercator().rotate(ROT).scale(PROJ.scale() * F).translate([(PROJ.translate()[0] - x0) * F, (PROJ.translate()[1] - y0) * F]);
  const u = document.createElement('canvas'); u.width = uw; u.height = uh;
  const uc = u.getContext('2d'), upath = geoPath(pU, uc);
  l48.forEach((f, i) => { uc.fillStyle = `rgb(${i + 1},0,7)`; uc.beginPath(); upath(f); uc.fill(); });
  const ui = uc.getImageData(0, 0, uw, uh).data, udots = [];
  for (let y = USTEP / 2; y < uh; y += USTEP) for (let x = USTEP / 2; x < uw; x += USTEP) {
    const o = (Math.floor(y) * uw + Math.floor(x)) * 4;
    if (ui[o + 3] > 200 && ui[o + 2] === 7 && l48[ui[o] - 1]) udots.push({ x: x0 + x / F, y: y0 + y / F, s: l48[ui[o] - 1].abbr });
  }
  const hit = document.createElement('canvas').getContext('2d');
  GEO = { frame: { x0: fx0, y0: fy0, x1: fx1, y1: fy1 }, shapes, borders, coast, grat, sphere, wdots, udots, statePaths, stateBorders, hit, box: { x0, y0, x1, y1 } };
  return GEO;
}

const INK = [13, 16, 17], OR = [255, 77, 0];
const mix = (a) => `rgb(${INK.map((v, j) => Math.round(v + (OR[j] - v) * a)).join(',')})`;
// heat ramp for the dark map: ember → orange → amber → white-hot
const HEAT = [[110, 18, 8], [255, 77, 0], [255, 170, 60], [255, 238, 205]];
const heat = (a) => { const x = Math.min(0.999, Math.max(0, a)) * (HEAT.length - 1), i = Math.floor(x), t = x - i, A = HEAT[i], B = HEAT[i + 1]; return `rgb(${A.map((v, j) => Math.round(v + (B[j] - v) * t)).join(',')})`; };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (v) => Math.max(0, Math.min(1, v));
const fmtCoord = (v, pos, neg) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`;

// diverging ramp for elections: red (Hale) <- grey -> blue (Ortiz); v is Ortiz's two-party share
const DIV_R = [255, 77, 31], DIV_G = [80, 90, 94], DIV_B = [78, 163, 255];
const divCol = (v) => { const t = Math.min(1, Math.abs(v - 0.5) / 0.07), C = v >= 0.5 ? DIV_B : DIV_R; return `rgb(${C.map((c, j) => Math.round(DIV_G[j] + (c - DIV_G[j]) * t)).join(',')})`; };

export default function GeoMap({ values, selected, onSelect, cities, level, onLevel, height = 520, padRight = 0, padTop = 0, diverging = false, usOnly = false }) {
  const cv = useRef(null);
  const [hover, setHover] = useState(null);
  const G = useMemo(() => geo(), []);
  const z = useRef({ p: level === 'us' ? 1 : 0, from: 0, to: level === 'us' ? 1 : 0, t0: 0 });
  const live = useRef({});
  const mouse = useRef(null);
  live.current = { values, selected, hover, cities, diverging };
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
      const Z = z.current; Z.p = Z.from + (Z.to - Z.from) * ease(clamp((now - Z.t0) / 1300));
      const p = Z.p, { box, frame } = G;
      const Wv = Math.max(200, W - padRight), Hv = Math.max(200, H - padTop);
      const k0 = Math.min(Wv / (frame.x1 - frame.x0), Hv / (frame.y1 - frame.y0)) * 0.97, k1 = Math.min(Wv / (box.x1 - box.x0), Hv / (box.y1 - box.y0)) * 0.86;
      const k = k0 * Math.pow(k1 / k0, p);
      const fcx = (frame.x0 + frame.x1) / 2, fcy = (frame.y0 + frame.y1) / 2;
      const cx = fcx + ((box.x0 + box.x1) / 2 - fcx) * p, cy = fcy + ((box.y0 + box.y1) / 2 - fcy) * p;
      const ox = Wv / 2 - cx * k, oy = padTop + Hv / 2 - cy * k;
      cam.current = { k, ox, oy, p };
      const { values: vals, selected: sel, hover: hv, cities: cts, diverging: dv } = live.current;
      const intro = clamp((now - born) / 800);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#07090a'; ctx.fillRect(0, 0, W, H);

      // ---- vector layer, drawn in world units
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
      const px = 1 / k;
      ctx.globalAlpha = intro;
      ctx.save(); ctx.clip(G.sphere);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = px; ctx.stroke(G.grat);
      
      const wa = 1 - clamp((p - 0.4) / 0.45);
      for (const s of G.shapes) {
        const isHover = hv && ((s.us && hv === 'US') || hv === 'C:' + s.name);
        ctx.fillStyle = s.us ? (isHover ? 'rgba(255,77,0,0.55)' : `rgba(255,77,0,${0.38 * wa + 0.04})`) : isHover ? 'rgba(255,255,255,0.17)' : 'rgba(255,255,255,0.07)';
        ctx.fill(s.path);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.42)'; ctx.lineWidth = 0.8 * px; ctx.stroke(G.coast);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 0.6 * px; ctx.stroke(G.borders);
      const us = G.shapes.find((s) => s.us);
      ctx.strokeStyle = `rgba(255,77,0,${0.5 + 0.5 * wa})`; ctx.lineWidth = 1.6 * px; ctx.stroke(us.path);

      // ---- state layer
      const ua = clamp((p - 0.5) / 0.45);
      if (ua > 0) {
        ctx.globalAlpha = ua * intro;
        for (const sp of G.statePaths) {
          const v = vals ? vals[sp.abbr] : null;
          if (v == null) continue;
          const a = (v - range[0]) / Math.max(1e-9, range[1] - range[0]);
          if (dv) { const t = Math.min(1, Math.abs(v - 0.5) / 0.07); ctx.fillStyle = v >= 0.5 ? `rgba(78,163,255,${0.05 + t * 0.16})` : `rgba(255,77,31,${0.05 + t * 0.16})`; } else ctx.fillStyle = `rgba(255,77,0,${0.02 + a * 0.1})`;
          ctx.fill(sp.path);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.8 * px; ctx.stroke(G.stateBorders);
        const focus = G.statePaths.find((sp) => sp.abbr === (hv && hv.length === 2 ? hv : sel));
        if (focus) { ctx.strokeStyle = '#ff4d00'; ctx.lineWidth = 2.2 * px; ctx.stroke(focus.path); }
      }
      ctx.restore();

      // ---- dot layer, drawn in screen pixels
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (wa > 0) {
        // country labels
        ctx.globalAlpha = wa * 0.7; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.font = '500 10px "JetBrains Mono", monospace'; ctx.textAlign = 'center';
        for (const s of G.shapes) if (LABELS.includes(s.name) && s.c) ctx.fillText(s.name.toUpperCase(), ox + s.c[0] * k, oy + s.c[1] * k);
        if (p < 0.05) {
          ctx.globalAlpha = 1; ctx.fillStyle = hv === 'US' ? '#ffb070' : '#fff'; ctx.font = '700 12px "JetBrains Mono", monospace';
          ctx.fillText(hv === 'US' ? 'UNITED STATES · CLICK TO ZOOM' : 'UNITED STATES', ox + ((box.x0 + box.x1) / 2) * k, oy + box.y0 * k - 12);
        }
      }
      if (ua > 0) {
        const r = Math.max(1.1, (USTEP / F) * k * 0.36);
        const groups = new Map();
        for (const d of G.udots) {
          const v = vals ? vals[d.s] : null;
          const a = v == null ? -1 : (v - range[0]) / Math.max(1e-9, range[1] - range[0]);
          const col = a < 0 ? (dv ? '#262d30' : '#3a4245') : dv ? divCol(v) : heat(0.12 + a * 0.88);
          if (!groups.has(col)) groups.set(col, new Path2D());
          const X = ox + d.x * k, Y = oy + d.y * k, g = groups.get(col);
          g.moveTo(X + r, Y); g.arc(X, Y, r, 0, 6.2832);
        }
        ctx.globalAlpha = ua; ctx.globalCompositeOperation = 'lighter'; groups.forEach((g, col) => { ctx.fillStyle = col; ctx.fill(g); }); ctx.globalCompositeOperation = 'source-over';
        for (const cty of cts || []) {
          const pt = PROJ([cty.lon, cty.lat]); if (!pt) continue;
          const X = ox + pt[0] * k, Y = oy + pt[1] * k, ph = (now / 1600) % 1;
          ctx.strokeStyle = `rgba(255,77,0,${(1 - ph) * ua})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X, Y, 7 + ph * 24, 0, 6.2832); ctx.stroke();
          ctx.fillStyle = '#ff4d00'; ctx.beginPath(); ctx.arc(X, Y, 7, 0, 6.2832); ctx.fill();
          ctx.fillStyle = '#fff'; ctx.font = '600 13px Inter, sans-serif'; ctx.textAlign = X > Wv * 0.7 ? 'right' : 'left';
          ctx.fillText(cty.name, X + (X > Wv * 0.7 ? -14 : 14), Y - 12);
        }
      }
      ctx.globalAlpha = 1;

      // ---- HUD: crosshair + live coordinates, corner ticks
      const m = mouse.current;
      if (m) {
        ctx.strokeStyle = 'rgba(255,77,0,0.55)'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.moveTo(m.x, 0); ctx.lineTo(m.x, H); ctx.moveTo(0, m.y); ctx.lineTo(W, m.y); ctx.stroke(); ctx.setLineDash([]);
        const ll = PROJ.invert([(m.x - ox) / k, (m.y - oy) / k]);
        if (ll && isFinite(ll[0])) {
          ctx.fillStyle = '#fff'; ctx.font = '500 11px "JetBrains Mono", monospace'; ctx.textAlign = 'left';
          ctx.fillText(`${fmtCoord(ll[1], 'N', 'S')}  ${fmtCoord(ll[0], 'E', 'W')}`, m.x + 10, m.y - 10);
        }
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 1.5;
      const L = 14, I = 16, x2 = Wv - I, y2 = H - I, y1t = padTop + I;
      ctx.beginPath();
      ctx.moveTo(I, y1t + L); ctx.lineTo(I, y1t); ctx.lineTo(I + L, y1t);
      ctx.moveTo(x2 - L, y1t); ctx.lineTo(x2, y1t); ctx.lineTo(x2, y1t + L);
      ctx.moveTo(I, y2 - L); ctx.lineTo(I, y2); ctx.lineTo(I + L, y2);
      ctx.moveTo(x2 - L, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - L);
      ctx.stroke();
      ctx.fillStyle = '#8d979a'; ctx.font = '500 10px "JetBrains Mono", monospace'; ctx.textAlign = 'right';
      ctx.fillText(`MERCATOR · ZOOM ${(k / k0).toFixed(1)}×`, x2 - 4, y2 - 6);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [G, range, padRight, padTop]);

  // hit-test against the real shapes, in world units
  const pickAt = (e) => {
    const C = cam.current; if (!C) return null;
    const b = cv.current.getBoundingClientRect(), x = (e.clientX - b.left - C.ox) / C.k, y = (e.clientY - b.top - C.oy) / C.k;
    if (C.p < 0.5) {
      for (const s of G.shapes) if (G.hit.isPointInPath(s.path, x, y)) return s.us ? 'US' : 'C:' + s.name;
      return null;
    }
    for (const sp of G.statePaths) if (G.hit.isPointInPath(sp.path, x, y)) return sp.abbr;
    return null;
  };
  const inUS = level === 'us';
  const tip = hover && inUS && hover.length === 2 ? `${STATE_NAME[hover]}${values && values[hover] != null ? (diverging ? ` · Ortiz ${(values[hover] * 100).toFixed(1)}%` : ` · ${Math.round(values[hover] * 100)}% leave`) : diverging ? ' · not in the district' : ''}`
    : hover && !inUS && hover.startsWith('C:') ? `${hover.slice(2)} · coming soon` : null;

  return (
    <div className="geo" style={{ position: 'relative' }}>
      <canvas ref={cv} style={{ width: '100%', height, display: 'block', cursor: hover === 'US' || (inUS && hover) ? 'pointer' : 'crosshair' }}
        onMouseMove={(e) => { const b = cv.current.getBoundingClientRect(); mouse.current = { x: e.clientX - b.left, y: e.clientY - b.top }; setHover(pickAt(e)); }}
        onMouseLeave={() => { mouse.current = null; setHover(null); }}
        onClick={(e) => { const h = pickAt(e); if (!inUS && h === 'US') onLevel('us'); else if (inUS && h && h.length === 2 && onSelect) onSelect(h); }}
        aria-label={inUS ? 'United States, coloured by how many people leave in each state' : 'World map; only the United States is selectable'} />
      {inUS && !usOnly && <button className="geo-back" onClick={() => onLevel('world')}>← All countries</button>}
      {tip && <div className="map-tip">{tip}</div>}
    </div>
  );
}
