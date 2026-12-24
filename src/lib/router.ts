import { useEffect, useState } from 'react';

export type Tab = 'overview' | 'portfolio' | 'entry' | 'analytics' | 'history' | 'reports' | 'settings';
export interface Route {
  tab: Tab;
  /** Sub-path, e.g. an investment id for portfolio/12 or a section for settings/backup. */
  param: string | null;
}

const TABS: Tab[] = ['overview', 'portfolio', 'entry', 'analytics', 'history', 'reports', 'settings'];

function parse(hash: string): Route {
  const [tab, param] = hash.replace(/^#\/?/, '').split('/');
  return { tab: (TABS as string[]).includes(tab) ? (tab as Tab) : 'overview', param: param ? decodeURIComponent(param) : null };
}

export function navigate(tab: Tab, param?: string | number | null) {
  const next = `#/${tab}${param !== undefined && param !== null ? '/' + encodeURIComponent(String(param)) : ''}`;
  if (window.location.hash !== next) window.location.hash = next;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
