import { useEffect, useRef } from 'react';

// Quick search (Ctrl+K) opens a screen already showing what was picked: the buyer's khata,
// the farmer's account, the lot. The pick is kept for the screen until it reads it, so it works
// both when the screen is opened by the pick and when it is already open.
const KEY = 'mandi_search_prefill';

/** Sends { q, ...details } to the screen `tab` (call before switching to it) */
export function sendToScreen(tab, details) {
  const payload = { tab, ...details };
  try { sessionStorage.setItem(KEY, JSON.stringify(payload)); } catch { /* storage blocked */ }
  window.dispatchEvent(new CustomEvent('search:prefill', { detail: payload }));
}

/** In a screen: apply(details) runs once for each pick sent to `tab` (null tab: never) */
export function useSearchPrefill(tab, apply) {
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!tab) return undefined;
    const take = (payload) => {
      if (!payload || payload.tab !== tab) return;
      try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
      applyRef.current(payload);
    };
    try { take(JSON.parse(sessionStorage.getItem(KEY) || 'null')); } catch { /* bad value */ }
    const onPick = (e) => take(e.detail);
    window.addEventListener('search:prefill', onPick);
    return () => window.removeEventListener('search:prefill', onPick);
  }, [tab]);
}
