import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { PhoneFrame, shouldFrame } from './components/PhoneFrame';
import { LANGUAGE_TAG, getSettings } from './lib/settings';
import { pruneTripClips } from './lib/tripClips';
import { prefetchModels } from './lib/prefetch';
import { installGate } from './lib/installHint';
import { startAppUpdates } from './lib/appUpdate';

import '@fontsource/overpass/400.css';
import '@fontsource/overpass/600.css';
import '@fontsource/overpass/800.css';
import 'material-symbols/rounded.css';
import 'maplibre-gl/dist/maplibre-gl.css';

import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

document.documentElement.lang = LANGUAGE_TAG[getSettings().language];

// old event clips go even when no new drive is recorded
void pruneTripClips().catch(() => undefined);

// a deploy removes the old screen files, so a tab left open reloads once to get the new ones
window.addEventListener('vite:preloadError', () => {
  if (location.pathname === '/drive') return;
  if (Date.now() - Number(sessionStorage.getItem('infralert.reloadedAt')) < 60_000) return;
  sessionStorage.setItem('infralert.reloadedAt', String(Date.now()));
  window.location.reload();
});

// an iPhone browser tab shares no storage with the installed app, so it downloads nothing
if (!shouldFrame() && !installGate(location.pathname)) void prefetchModels().catch(() => undefined);

startAppUpdates();

const root = document.getElementById('root');
if (!root) throw new Error('Root element missing');

createRoot(root).render(
  <StrictMode>
    {shouldFrame() ? (
      <PhoneFrame />
    ) : (
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )}
  </StrictMode>,
);
