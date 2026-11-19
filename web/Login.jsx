import React, { useEffect, useRef, useState } from 'react';
import { Mark } from './Landing.jsx';

// A normal sign-in form that fills itself in and signs in on its own.
// Any input works; clicking Sign in or pressing a key just jumps to the end.
const EMAIL = 'alan@turing.ai';
const PASS = 'imitation1950';

export default function Login({ onDone, onBack }) {
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [state, setState] = useState('idle'); // idle | typing | loading | done
  const timers = useRef([]);
  const done = useRef(false);
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms));
  const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };

  const submit = () => {
    if (done.current) return;
    done.current = true; clear();
    setEmail(EMAIL); setPass(PASS); setState('loading');
    later(700, () => setState('done'));
    later(1100, onDone);
  };

  useEffect(() => {
    let t = 600;
    later(t, () => setState('typing'));
    for (let i = 1; i <= EMAIL.length; i++) { t += 45; later(t, () => setEmail(EMAIL.slice(0, i))); }
    t += 200;
    for (let i = 1; i <= PASS.length; i++) { t += 50; later(t, () => setPass(PASS.slice(0, i))); }
    later(t + 350, submit);
    const onKey = (e) => { if (e.key === 'Enter' || e.key === 'Escape') submit(); };
    window.addEventListener('keydown', onKey);
    return () => { clear(); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const typingEmail = state === 'typing' && email.length < EMAIL.length;
  const typingPass = state === 'typing' && email.length === EMAIL.length && pass.length < PASS.length;

  return (
    <div className="si paper">
      <header className="land-top">
        <button className="brand si-home" onClick={onBack}><Mark /> The Imitation Game</button>
      </header>
      <form className="si-card" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h1>Sign in</h1>
        <p className="si-sub">Welcome back. Your crowd is waiting.</p>
        <label className="si-field" htmlFor="si-email">
          <span>Email</span>
          <div className={`si-input ${typingEmail ? 'focus' : ''}`}>
            <input id="si-email" value={email} readOnly tabIndex={-1} aria-readonly="true" />
            {typingEmail && <i className="si-caret" />}
          </div>
        </label>
        <label className="si-field" htmlFor="si-pass">
          <span>Password</span>
          <div className={`si-input ${typingPass ? 'focus' : ''}`}>
            <input id="si-pass" type="password" value={pass} readOnly tabIndex={-1} aria-readonly="true" />
            {typingPass && <i className="si-caret" />}
          </div>
        </label>
        <button type="submit" className={`si-btn ${state}`} disabled={state === 'loading' || state === 'done'}>
          {state === 'loading' ? <span className="si-spin" aria-label="Signing in" /> : state === 'done' ? 'Signed in' : 'Sign in'}
        </button>
        <p className="si-note">Demo access · signs you in automatically</p>
      </form>
    </div>
  );
}
