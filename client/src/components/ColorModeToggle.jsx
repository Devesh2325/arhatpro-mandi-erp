import React, { useEffect, useState } from 'react';
import { Sun, Moon } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { isDarkMode, setColorMode } from '../utils/colorMode';

// Sun / moon button: switches this device between light and dark mode.
export default function ColorModeToggle({ className = '' }) {
  const { t } = useLanguage();
  const [dark, setDark] = useState(isDarkMode);

  useEffect(() => {
    const sync = () => setDark(isDarkMode());
    window.addEventListener('colormode:change', sync);
    return () => window.removeEventListener('colormode:change', sync);
  }, []);

  const label = dark ? t('colorMode.switchToLight') : t('colorMode.switchToDark');
  return (
    <button
      type="button"
      data-colormode-toggle
      onClick={() => setColorMode(dark ? 'light' : 'dark')}
      title={label}
      aria-label={label}
      aria-pressed={dark}
      className={`p-2 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer ${className}`}
    >
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}
