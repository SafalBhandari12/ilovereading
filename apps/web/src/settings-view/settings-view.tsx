import { useRef } from 'react';
import type { ReactNode } from 'react';
import { PreparationSetting } from '../library/preparation-setting';
import { OfflineSetup } from '../offline-setup';
import { ErrorBoundary } from '../shell/error-boundary';
import { AppearanceSection } from './appearance-section';
import { AboutSection, DiagnosticsSection } from './plain-sections';
import { Section } from './section';
import { StorageSection } from './storage-section';
import { texts } from './texts';
import { useAnchor } from './use-anchor';
import '../library/library.css';
import './settings.css';


/** In the order of the page. The ids are addresses that other parts of the app link to. */
const sections: readonly { id: string; title: string; content: ReactNode }[] = [
  { id: 'appearance', title: texts.appearance, content: <AppearanceSection /> },
  {
    id: 'library', title: texts.library,
    content: <Section id="library" title={texts.library}><PreparationSetting /><p>{texts.libraryHint} <a href="#library">{texts.toLibrary}</a></p></Section>,
  },
  { id: 'offline', title: texts.offline, content: <OfflineSetup /> },
  { id: 'storage', title: texts.storage, content: <StorageSection /> },
  { id: 'diagnostics', title: texts.diagnostics, content: <DiagnosticsSection /> },
  { id: 'about', title: texts.about, content: <AboutSection /> },
];

export default function SettingsView() {
  const content = useRef<HTMLDivElement>(null);
  useAnchor(content);
  return (
    <div className="settings">
      <h2 className="settings-title">{texts.title}</h2>
      <nav className="settings-nav" aria-label={texts.sections}>
        <ul>{sections.map(({ id, title }) => <li key={id}><a href={`#settings/${id}`}>{title}</a></li>)}</ul>
      </nav>
      <div ref={content} className="settings-content">
        {sections.map(({ id, content: section }) => <ErrorBoundary key={id}>{section}</ErrorBoundary>)}
      </div>
    </div>
  );
}
