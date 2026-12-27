import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { APP_NAME } from '../app-name';
import { useImportQueue } from '../library/import-queue';
import { NoticeBar } from '../library/notice';
import { OfflineChip } from '../offline/offline-chip';
import { OfflineSetup } from '../offline-setup';
import { viewOf } from '../route';
import { ErrorBoundary } from './error-boundary';
import { Icon } from './icons';
import type { IconName } from './icons';
import { texts } from './texts';
import './shell.css';

const ReaderPanel = lazy(() => import('../reflow/reader-panel'));

type View = { id: string; label: string; View: ComponentType };

const views: readonly View[] = [
  { id: 'library', label: texts.library, View: lazy(() => import('../library/library-view')) },
  { id: 'notes', label: texts.notes, View: lazy(() => import('../notes/notes-view')) },
  { id: 'stats', label: texts.stats, View: lazy(() => import('../progress/stats-view')) },
  { id: 'dictionary', label: texts.dictionary, View: lazy(() => import('../dictionary/dictionary-panel')) },
  { id: 'settings', label: texts.settings, View: lazy(() => import('../settings-view/settings-view')) },
  // Reached from the settings, from tests and by address only.
  { id: 'feedback', label: texts.feedback, View: lazy(() => import('../feedback/feedback-view')) },
  { id: 'reader', label: texts.reader, View: ReaderPanel },
  { id: 'device', label: texts.device, View: DeviceView },
  { id: 'inspect', label: texts.inspect, View: lazy(async () => ({ default: (await import('../pdf-inspector')).PdfInspector })) },
];

const menu: readonly { id: string; icon: IconName; label: string; short?: string }[] = [
  { id: 'library', icon: 'library', label: texts.library },
  { id: 'notes', icon: 'notes', label: texts.notes },
  { id: 'stats', icon: 'stats', label: texts.stats, short: texts.statsShort },
  { id: 'dictionary', icon: 'dictionary', label: texts.dictionary },
  { id: 'settings', icon: 'settings', label: texts.settings },
];

const BrowserChecks = lazy(async () => ({ default: (await import('../browser-checks-panel')).BrowserChecks }));

function DeviceView() {
  return (
    <>
      <BrowserChecks />
      <OfflineSetup />
      {import.meta.env.PROD && (
        <p className="shell-licences">
          <a href="/licenses/THIRD-PARTY.txt">{texts.licences}</a>
          <a href="/licenses/ocr/NOTICE.txt">{texts.ocrLicences}</a>
        </p>
      )}
    </>
  );
}

function currentView() {
  const id = viewOf(window.location.hash);
  return views.find((view) => view.id === id) ?? views[0]!;
}

const loading = <p role="status">{texts.loading}</p>;

/** The menu and the view that the address names. An open book stays mounted behind the other views. */
export function Shell() {
  const [active, setActive] = useState(currentView);
  const [readerVisited, setReaderVisited] = useState(active.id === 'reader');
  const content = useRef<HTMLDivElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const isReader = active.id === 'reader';

  // Only the name of the view. The browser keeps titles in its history and may sync them, so the
  // name of a book must never be part of one.
  useEffect(() => { document.title = `${active.label} – ${APP_NAME}`; }, [active]);

  useEffect(() => {
    // The browser would restore a position measured on another view.
    window.history.scrollRestoration = 'manual';
    let shown = currentView().id;
    const onHashChange = () => {
      const next = currentView();
      // A view follows changes inside of it by itself, for example from one book to another.
      if (next.id === shown) return;
      positions.set(shown, window.scrollY);
      // Everything outside an open dialog is inert, so the new view could not take the focus.
      // The same goes for everything that the reader hides, see useWholeWindow.
      if (shown === 'reader') delete document.documentElement.dataset.reading;
      if (shown === 'reader') for (const dialog of reader.current?.querySelectorAll('dialog') ?? []) dialog.close();
      shown = next.id;
      setActive(next);
      if (next.id === 'reader') setReaderVisited(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const isFirstView = useRef(true);
  useLayoutEffect(() => {
    if (isFirstView.current) {
      isFirstView.current = false;
      return;
    }
    // An open book takes the focus itself, so that the arrow keys go on turning its pages.
    const target = active.id === 'reader' ? reader.current?.querySelector<HTMLElement>('[data-view-focus]') : null;
    (target ?? content.current)?.focus({ preventScroll: true });
    window.scrollTo(0, keepsPlace.includes(active.id) ? positions.get(active.id) ?? 0 : 0);
  }, [active]);

  return (
    <div className="shell">
      <a className="shell-skip" href="#content" onClick={(event) => { event.preventDefault(); content.current?.focus(); }}>{texts.skip}</a>
      <header className="shell-side">
        <h1 className="shell-brand">{APP_NAME}</h1>
        <Menu activeId={active.id} />
        <div className="shell-foot"><OfflineChip /></div>
      </header>
      <main>
        <div ref={content} id="content" tabIndex={-1} className="shell-view">
          {readerVisited && (
            <div ref={reader} hidden={!isReader}>
              <ErrorBoundary isHidden={!isReader}><Suspense fallback={loading}><ReaderPanel /></Suspense></ErrorBoundary>
            </div>
          )}
          {!isReader && <ErrorBoundary key={active.id}><Suspense fallback={loading}><active.View /></Suspense></ErrorBoundary>}
        </div>
      </main>
      <NoticeBar />
    </div>
  );
}

/** Where each view was scrolled to. The others start at their top. */
const positions = new Map<string, number>();
const keepsPlace: readonly string[] = ['reader', 'library'];

function Menu({ activeId }: { activeId: string }) {
  const { items } = useImportQueue();
  const isAdding = items.some(({ state }) => state.step === 'waiting' || state.step === 'working');
  return (
    <nav className="shell-nav" aria-label={texts.navigation}>
      <ul>
        {menu.map(({ id, icon, label, short }) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={activeId === id ? 'page' : undefined}>
              <Icon name={icon} />
              {short ? <><span className="shell-long">{label}</span><span className="shell-short" aria-hidden="true">{short}</span></> : label}
              {id === 'library' && isAdding && activeId !== 'library' && (
                <span className="shell-busy"><span className="visually-hidden">, {texts.importing}</span></span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
