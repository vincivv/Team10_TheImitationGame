import React, { useEffect, useState } from 'react';
import Landing from './Landing.jsx';
import Login from './Login.jsx';
import Dashboard from './Dashboard.jsx';
import Pitch from './Pitch.jsx';

// Three screens: landing -> Enigma sign-in -> dashboard. The hash keeps a refresh on the same screen.
const SCREENS = ['landing', 'login', 'dashboard', 'pitch'];
const fromHash = () => { const h = location.hash.replace('#', ''); return SCREENS.includes(h) ? h : 'landing'; };

export default function App() {
  const [screen, setScreen] = useState(fromHash);
  useEffect(() => {
    const on = () => setScreen(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (s) => { if (location.hash !== '#' + s) location.hash = s; setScreen(s); window.scrollTo(0, 0); };

  if (screen === 'login') return <Login onDone={() => go('dashboard')} onBack={() => go('landing')} />;
  if (screen === 'pitch') return <Pitch onBack={() => go('landing')} onStart={() => go('landing')} />;
  if (screen === 'dashboard') return <Dashboard onSignOut={() => go('landing')} />;
  return <Landing onEnter={() => go('login')} onPitch={() => go('pitch')} />;
}
