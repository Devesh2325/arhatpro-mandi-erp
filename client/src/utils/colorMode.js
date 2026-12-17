// Light / dark mode, chosen per device. Stored in localStorage as 'light' or 'dark';
// with nothing stored the device's own setting is followed. The colours themselves come
// from tailwind.config.js (class "dark" on <html>).
//
// Only the signed-in app switches: the public website, blog and sign-in pages have their own
// fixed design, so the class is put on only while setColorModeEnabled(true) is in force.
const KEY = 'mandi_color_mode';
let enabled = false;

const systemDark = () => typeof window !== 'undefined' && window.matchMedia
  && window.matchMedia('(prefers-color-scheme: dark)').matches;

export const storedMode = () => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
};

export const isDarkMode = () => (storedMode() || (systemDark() ? 'dark' : 'light')) === 'dark';

export const applyColorMode = () => {
  const dark = enabled && isDarkMode();
  document.documentElement.classList.toggle('dark', dark);
  return dark;
};

export const setColorModeEnabled = (on) => {
  enabled = !!on;
  applyColorMode();
};

export const setColorMode = (mode) => {
  try { localStorage.setItem(KEY, mode); } catch { /* private mode: only this visit */ }
  applyColorMode();
  window.dispatchEvent(new CustomEvent('colormode:change', { detail: mode }));
};

// Follow the device setting while the user has not picked one
export const watchSystemMode = () => {
  if (!window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => { if (!storedMode()) { applyColorMode(); window.dispatchEvent(new CustomEvent('colormode:change')); } };
  mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener(onChange);
  return () => (mq.removeEventListener ? mq.removeEventListener('change', onChange) : mq.removeListener(onChange));
};
