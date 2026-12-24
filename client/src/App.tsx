import React, { useEffect, useState } from 'react';
import { HomePage } from './pages/HomePage';
import { MainScreen } from './pages/MainScreen';
import { GameMaster } from './pages/GameMaster';

function parseRoute(pathname: string):
  | { view: 'home' }
  | { view: 'screen'; code: string }
  | { view: 'gm'; code: string } {
  const screenMatch = pathname.match(/^\/screen\/([A-Za-z0-9]+)/i);
  if (screenMatch) return { view: 'screen', code: screenMatch[1].toUpperCase() };

  const gmMatch = pathname.match(/^\/gm\/([A-Za-z0-9]+)/i);
  if (gmMatch) return { view: 'gm', code: gmMatch[1].toUpperCase() };

  return { view: 'home' };
}

export default function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    setPathname(path);
  };

  const route = parseRoute(pathname);

  if (route.view === 'screen') {
    return <MainScreen code={route.code} onNavigate={navigate} />;
  }
  if (route.view === 'gm') {
    return <GameMaster code={route.code} onNavigate={navigate} />;
  }
  return <HomePage onNavigate={navigate} />;
}
