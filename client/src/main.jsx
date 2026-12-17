import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { setColorModeEnabled, watchSystemMode } from './utils/colorMode';
import { preloadSavedLanguage } from './context/LanguageContext';

// Light / dark mode before the first render (signed-in app only; App.jsx keeps it in step)
let signedIn = false;
try { signedIn = !!localStorage.getItem('mandi_jwt_token'); } catch { /* storage blocked */ }
setColorModeEnabled(signedIn && !/^\/blog(\/|$)/.test(window.location.pathname));
watchSystemMode();

// The saved language's text first (Hindi is a separate file), then the app
preloadSavedLanguage().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
