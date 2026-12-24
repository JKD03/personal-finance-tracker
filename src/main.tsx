import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

// finance_tracker is local-only: block any accidental network use of fetch to non-local origins.
const nativeFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(url, window.location.href);
  const local = u.origin === window.location.origin || u.protocol === 'data:' || u.protocol === 'blob:' || u.hostname === 'ipc.localhost' || u.protocol === 'ipc:';
  if (!local) return Promise.reject(new Error(`finance_tracker blocks network requests (${u.origin}).`));
  return nativeFetch(input, init);
};

// Disable the browser context menu in the desktop app, except in text fields.
if ('__TAURI_INTERNALS__' in window) {
  window.addEventListener('contextmenu', (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
  });
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
