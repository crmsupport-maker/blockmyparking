import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import App from './App';
import { initAnalytics } from '@/lib/firebase';
import { registerAppServiceWorker } from '@/lib/pwa';

// Best-effort, production-only analytics bootstrap (no-op in emulator mode).
void initAnalytics();
// App-shell caching for offline use (production only; no-op otherwise).
void registerAppServiceWorker();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
