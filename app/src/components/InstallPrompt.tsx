import { useSyncExternalStore } from 'react';
import { installHint, isInstalled } from '../lib/installHint';
import { strings } from '../strings';
import { Banner } from './Banner';
import { Button } from './Button';

const KEY = 'infralert.install.dismissed';

type InstallEvent = Event & { prompt: () => Promise<void> };

// Chrome fires this once, early, so it is kept from the moment the app loads
let offer: InstallEvent | null = null;
let closed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event as InstallEvent;
  changed();
});
window.addEventListener('appinstalled', () => close());

function close() {
  closed = true;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // private mode, it stays closed until reload
  }
  changed();
}

function dismissed(): boolean {
  try {
    return closed || localStorage.getItem(KEY) === '1';
  } catch {
    return closed;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function InstallPrompt() {
  const prompt = useSyncExternalStore(subscribe, () => offer);
  const hidden = useSyncExternalStore(subscribe, dismissed);
  const hint = hidden ? null : installHint(navigator.userAgent, isInstalled());
  if (!hint) return null;
  const text = strings.install;

  const install = async () => {
    await prompt?.prompt();
    // the browser allows one use of the event
    offer = null;
    close();
  };

  return (
    <div className="install-prompt">
      <Banner
        action={
          <>
            {prompt ? (
              <Button size="sm" onClick={() => void install()}>{text.install}</Button>
            ) : null}
            <Button size="sm" variant="plain" onClick={close}>{text.later}</Button>
          </>
        }
      >
        <strong>{text.title}</strong>
        <p>{prompt ? text.ready : text[hint]}</p>
      </Banner>
    </div>
  );
}
