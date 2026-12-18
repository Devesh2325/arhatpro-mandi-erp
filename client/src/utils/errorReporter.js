import { reportClientError } from '../api';

// Sends browser crashes to the server, where the super admin sees them
// (Super Admin → Business & payments → System). At most a few per page load, each one once.
const MAX_REPORTS = 5;
let sent = 0;
const seen = new Set();

function send(message, stack) {
  const text = String(message || '').slice(0, 300);
  if (!text || sent >= MAX_REPORTS || seen.has(text)) return;
  // Noise from browser extensions and cancelled loads, not from the app
  if (/ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:/i.test(text + ' ' + (stack || ''))) return;
  seen.add(text);
  sent += 1;
  reportClientError({
    message: text,
    stack: String(stack || '').slice(0, 1500),
    url: window.location.pathname,
    userAgent: navigator.userAgent
  });
}

export function startErrorReporter() {
  if (import.meta.env.DEV) return; // the developer sees errors in the console
  window.addEventListener('error', (event) => {
    send(event.message || event.error?.message, event.error?.stack);
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    // Failed API calls are shown to the user already; only real crashes are reported
    if (reason && typeof reason.status === 'number') return;
    send(reason?.message || String(reason || ''), reason?.stack);
  });
}
