import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type Theme = { choice: ThemeChoice; resolved: 'light' | 'dark'; setChoice: (choice: ThemeChoice) => void };

// The one setting outside of the library database, because it is needed before the first paint.
const key = 'reader-theme';
/** --surface in style.css. */
const surfaces = { light: '#f6f7f6', dark: '#131516' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function readChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(key);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    // Private windows can block it. The choice then lasts until the tab is closed.
    return 'system';
  }
}

function setChoice(choice: ThemeChoice) {
  try {
    window.localStorage.setItem(key, choice);
  } catch {
    // See above.
  }
  apply(choice);
}

const themeOf = (choice: ThemeChoice): Theme => ({
  choice, setChoice, resolved: choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice,
});

let theme = themeOf(readChoice());

function apply(choice: ThemeChoice) {
  theme = themeOf(choice);
  document.documentElement.dataset.theme = theme.resolved;
  // The bars of the browser around the page.
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = surfaces[theme.resolved];
  for (const listener of listeners) listener();
}

apply(theme.choice);
systemDark.addEventListener('change', () => apply(theme.choice));
// Another tab chose something else.
window.addEventListener('storage', (event) => { if (event.key === key) apply(readChoice()); });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** The look of the app around the book. The paper of the book has its own setting. */
export const useTheme = (): Theme => useSyncExternalStore(subscribe, () => theme);
