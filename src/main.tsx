import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { initTheme } from './state/theme';
import { initPreferences } from './state/preferences';
import { registerServiceWorker } from './pwa';

// Apply the persisted theme before first paint to avoid a flash of the wrong one.
initTheme();
initPreferences();
registerServiceWorker();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
