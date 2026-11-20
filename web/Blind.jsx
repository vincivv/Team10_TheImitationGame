import React, { useEffect, useRef, useState } from 'react';
import { BLIND } from './blindCases.js';

// Blind test screen: pick a real price rise the engine never trained on, run it live in the browser
// with day-0 facts only, then reveal what really happened (Antenna).
const getJSON = async (p) => { try { const r = await fetch('/data/' + p); return r.ok ? r.json() : null; } catch { return null; } };

export default function BlindScreen({ caseId, worker, meta, listen }) {
  const id = caseId;
  const [state, setState] = useState('idle'); // idle | running | predicted | revealed
  const [prog, setProg] = useState(0);
  const [result, setResult] = useState(null);
  const [fallback, setFallback] = useState(null);
  const timer = useRef(null);
  const c = BLIND.find((x) => x.id === id);

  useEffect(() => { getJSON('results/blind_web.json').then(setFallback); }, []);
  useEffect(() => {
    listen((m) => {
      if (m.case !== id) return;
      if (m.type === 'blindProgress') setProg(m.k / m.n);
      if (m.type === 'blindResult') { clearTimeout(timer.current); setResult(m); setState('predicted'); }
    });
    return () => listen(null);
  }, [id, listen]);
  const run = () => {
    if (state === 'running') return;
    setState('running'); setProg(0); setResult(null);
    const useFallback = () => { const f = fallback?.cases?.[id]; if (f) { setResult({ ...f, fallback: true }); setState('predicted'); } };
    if (!worker || !meta) { setTimeout(useFallback, 1200); return; }
    timer.current = setTimeout(useFallback, 25000); // never stall on stage
    worker.postMessage({ type: 'blind', case: id, k: 40 });
  };
  const close = result ? result.months.filter((m) => Math.abs(m.p50 - m.real) <= 0.5).length : 0;

  return (
    <div className="bt">
      <header className="db-head bt-head">
        <h1>{c.name} · {c.when} price rise</h1>
        <p>The engine has never seen {c.name}. Its behaviour was learned only from Netflix's 2022 and 2023 price rises. It runs live, here, with only what was known on announcement day. Then we show what really happened.</p>
      </header>


      <div className="rp-grid bt-grid">
        <section className="rp">
          <div className="rp-h"><span>What the engine is told</span><span>day 0</span></div>
          <table className="rp-t"><tbody>
            {c.facts.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}
            <tr><td>Not told</td><td className="bt-not">what happened next</td></tr>
          </tbody></table>
          <div className="rp-b bt-actions">
            {state === 'idle' && <button className="bt-btn" onClick={run}>Run blind →</button>}
            {state === 'running' && <div className="bt-prog"><span>Simulating 12,000 people across {Math.max(1, Math.round(prog * 40))} of 40 futures…</span><i><b style={{ width: `${Math.max(4, prog * 100)}%` }} /></i></div>}
            {state === 'predicted' && <button className="bt-btn reveal" onClick={() => setState('revealed')}>Reveal what really happened →</button>}
            {state === 'revealed' && <div className="bt-verdict"><b>Close in {close} of {result.months.length} months</b><span>within half a point of the real cancellation rate</span><button className="bt-again" onClick={run}>Run again</button></div>}
          </div>
        </section>

        <section className="rp">
          <div className="rp-h"><span>{c.name} · share of subscribers who cancel each month</span><span>{result ? (result.fallback ? 'saved run' : `${(result.ms / 1000).toFixed(1)}s live`) : ''}</span></div>
          <div className="rp-b"><BlindChart c={c} result={result} state={state} /></div>
          <div className="rp-f bt-legend"><span><i className="me" />Our engine (80% range shaded)</span><span><i className="real" />Real (Antenna)</span><span><i className="norm" />Normal month</span></div>
        </section>
      </div>

      {result && (
        <section className="rp bt-table">
          <table className="rp-t"><thead><tr><th>Month</th>{result.months.map((m) => <th key={m.month} className="n">{m.month}</th>)}</tr></thead>
            <tbody>
              <tr><td>Our engine</td>{result.months.map((m) => <td key={m.month} className="n o">{m.p50.toFixed(1)}%</td>)}</tr>
              <tr><td>Real</td>{result.months.map((m) => <td key={m.month} className="n">{state === 'revealed' ? `${m.real.toFixed(1)}%` : '?'}</td>)}</tr>
              {state === 'revealed' && <tr><td>Close?</td>{result.months.map((m) => <td key={m.month} className={`n ${Math.abs(m.p50 - m.real) <= 0.5 ? 'bt-ok' : 'bt-no'}`}>{Math.abs(m.p50 - m.real) <= 0.5 ? 'yes' : m.p50 < m.real ? 'too low' : 'too high'}</td>)}</tr>}
            </tbody>
          </table>
          <div className="rp-f">Source: {c.source}. Not there yet: gyms and phone carriers (switching is hard) and Apple TV+ (often free in bundles).</div>
        </section>
      )}
    </div>
  );
}

// Inline comparison under the New simulation page: runs automatically for the real price rise, shows both lines.
export function BlindCompare({ caseId, worker, meta, listen, runKey }) {
  const c = BLIND.find((x) => x.id === caseId);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listen((m) => { if (m.case === caseId && m.type === 'blindResult') { setResult(m); setBusy(false); } });
    return () => listen(null);
  }, [caseId, listen]);
  useEffect(() => {
    if (!worker || !meta) { getJSON('results/blind_web.json').then((f) => f?.cases?.[caseId] && setResult({ ...f.cases[caseId], fallback: true })); return; }
    setBusy(true); setResult(null);
    worker.postMessage({ type: 'blind', case: caseId, k: 40 });
  }, [caseId, worker, meta, runKey]);
  const close = result ? result.months.filter((m) => Math.abs(m.p50 - m.real) <= 0.5).length : 0;
  return (
    <section className="rp bt-inline">
      <div className="rp-h"><span>Compared with what really happened · {c.name}, {c.when}</span><span>{busy ? 'running…' : result ? `close in ${close} of ${result.months.length} months` : ''}</span></div>
      <div className="rp-b"><BlindChart c={c} result={result} state={result ? 'revealed' : 'running'} /></div>
      <div className="rp-f bt-legend"><span><i className="me" />Our engine, monthly cancellations</span><span><i className="real" />Real (Antenna)</span><span><i className="norm" />Normal month</span></div>
      {result && (
        <table className="rp-t bt-mini"><thead><tr><th>Month</th>{result.months.map((m) => <th key={m.month} className="n">{m.month}</th>)}</tr></thead>
          <tbody>
            <tr><td>Our engine</td>{result.months.map((m) => <td key={m.month} className="n o">{m.p50.toFixed(1)}%</td>)}</tr>
            <tr><td>Real</td>{result.months.map((m) => <td key={m.month} className="n">{m.real.toFixed(1)}%</td>)}</tr>
          </tbody>
        </table>
      )}
      <div className="rp-f">The engine learned only from Netflix's 2022–23 price rises; it never saw {c.name}'s numbers. Source: {c.source}.</div>
    </section>
  );
}

function BlindChart({ c, result, state }) {
  const W = 640, H = 300, L = 40, R = 16, T = 18, B = 30;
  const labels = [...c.pre.map((p) => p[0]), ...c.cal.map((m) => m[0])];
  const vals = [...c.pre.map((p) => p[1]), ...c.cal.map((m) => m[3]), ...(result ? result.months.flatMap((m) => [m.p10, m.p90]) : [])];
  const lo = Math.floor(Math.min(...vals) - 0.6), hi = Math.ceil(Math.max(...vals) + 0.6);
  const x = (i) => L + (i / (labels.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const k0 = c.pre.length;
  const path = (pts) => pts.map(([i, v], j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const pre = c.pre.map((p, i) => [i, p[1]]);
  const realAfter = [[k0 - 1, c.pre[k0 - 1][1]], ...c.cal.map((m, i) => [k0 + i, m[3]])];
  const ours = result ? [[k0 - 1, c.pre[k0 - 1][1]], ...result.months.map((m, i) => [k0 + i, m.p50])] : null;
  const band = result ? `${path(result.months.map((m, i) => [k0 + i, m.p90]))}${result.months.map((m, i) => [k0 + i, m.p10]).reverse().map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')}Z` : null;
  const ax = x(k0 - 0.5);
  const ticks = []; for (let v = lo; v <= hi; v += hi - lo > 6 ? 2 : 1) ticks.push(v);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="bt-svg" role="img" aria-label={`${c.name}: monthly cancellations, engine versus real`}>
      {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="g" /><text x={L - 8} y={y(v) + 4} textAnchor="end" className="ax">{v}%</text></g>)}
      {labels.map((m, i) => <text key={m + i} x={x(i)} y={H - 8} textAnchor="middle" className="ax">{m}</text>)}
      <line x1={L} x2={W - R} y1={y(c.base)} y2={y(c.base)} className="norm" />
      <line x1={ax} x2={ax} y1={T} y2={H - B} className="hike" />
      <text x={ax + 6} y={T + 10} className="ax">price rise</text>
      {state !== 'revealed' && <rect x={ax} y={T} width={W - R - ax} height={H - T - B} className="unknown" />}
      {state !== 'revealed' && !result && <text x={(ax + W - R) / 2} y={(T + H - B) / 2} textAnchor="middle" className="q">?</text>}
      <path d={path(pre)} className="real" />
      {pre.map(([i, v]) => <circle key={i} cx={x(i)} cy={y(v)} r={4} className="real-d" />)}
      {band && <path d={band} className="band" />}
      {ours && <path key={'o' + c.id + (result.ms || 0)} d={path(ours)} className="me draw" pathLength="1" />}
      {ours && ours.slice(1).map(([i, v]) => <circle key={i} cx={x(i)} cy={y(v)} r={4} className="me-d" />)}
      {state === 'revealed' && <path key={'r' + c.id} d={path(realAfter)} className="real draw slow" pathLength="1" />}
      {state === 'revealed' && realAfter.slice(1).map(([i, v], j) => <circle key={i} cx={x(i)} cy={y(v)} r={4.5} className="real-d pop" style={{ animationDelay: `${0.2 + j * 0.18}s` }} />)}
    </svg>
  );
}
