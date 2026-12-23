import { useSyncExternalStore } from 'react';
import { strings } from '../strings';
import { Button } from './Button';
import './InstallGate.css';

type InstallEvent = Event & { prompt: () => Promise<void> };

// Chrome fires this once, early, so it is kept from the moment the app loads
let offer: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event as InstallEvent;
  changed();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  changed();
});

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What a phone browser sees in place of the app until it is opened from the home screen. */
export function InstallGate({ platform }: { platform: 'ios' | 'android' }) {
  const prompt = useSyncExternalStore(subscribe, () => offer);
  const done = useSyncExternalStore(subscribe, () => installed);
  const text = strings.install;

  const install = async () => {
    await prompt?.prompt();
    // the browser allows one use of the event
    offer = null;
    changed();
  };

  return (
    <main className="install-gate">
      <img src="/images/icons/icon-512.png" alt="" width="96" height="96" />
      <h1>{text.title}</h1>
      <p>{done ? text.done : prompt ? text.ready : text[platform]}</p>
      {prompt && !done ? <Button onClick={() => void install()}>{text.install}</Button> : null}
      {done ? null : <p className="install-gate__note">{text.inApp}</p>}
    </main>
  );
}
