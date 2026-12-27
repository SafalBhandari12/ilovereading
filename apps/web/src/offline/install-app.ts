import { useSyncExternalStore } from 'react';

/** Chromium offers this. Other browsers only have a menu entry. */
type InstallPrompt = Event & { prompt(): Promise<unknown>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
export type InstallWay = 'button' | 'ios' | 'mac' | 'other' | 'installed';

const isInstalled = () => window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches
  || ('standalone' in navigator && navigator.standalone === true);

function usualWay(): InstallWay {
  if (isInstalled()) return 'installed';
  const { userAgent, maxTouchPoints } = navigator;
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  return /Macintosh/.test(userAgent) && /Safari/.test(userAgent) && !/Chrome|Chromium|Edg/.test(userAgent) ? 'mac' : 'other';
}

let offer: InstallPrompt | null = null;
let way = usualWay();
const listeners = new Set<() => void>();
function change(next: InstallWay) {
  way = next;
  for (const listener of listeners) listener();
}

// The browser says this once, soon after the start, so the listener cannot wait for a view.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offer = event as InstallPrompt;
  change('button');
});
window.addEventListener('appinstalled', () => change('installed'));

export async function install() {
  const current = offer;
  if (!current) return;
  // Each offer works once. The browser makes a new one when it was declined.
  offer = null;
  await current.prompt();
  change((await current.userChoice).outcome === 'accepted' ? 'installed' : usualWay());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useInstallWay = () => useSyncExternalStore(subscribe, () => way);
