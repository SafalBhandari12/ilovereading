import { lazy, Suspense, useRef } from 'react';
import type { ReactNode } from 'react';
import PackList from '../dictionary/pack-list';
import { PreparationSetting } from '../library/preparation-setting';
import { ErrorBoundary } from '../shell/error-boundary';
import { texts as backupTexts } from '../backup/texts';
import { texts as feedbackTexts } from '../feedback/texts';
import { texts as offlineTexts } from '../offline/texts';
import { AppearanceSection } from './appearance-section';
import { AboutSection, AccessibilitySection, DiagnosticsSection, HelpSection, PrivacySection } from './plain-sections';
import { Section } from './section';
import { StorageSection } from './storage-section';
import { texts } from './texts';
import { useAnchor } from './use-anchor';
import '../library/library.css';
import './settings.css';

const OfflineSection = lazy(() => import('../offline/offline-section'));
const BackupSection = lazy(() => import('../backup/backup-section'));
const FeedbackSection = lazy(() => import('../feedback/feedback-section'));
const ReadingDefaults = lazy(() => import('./reading-defaults'));

/** In the order of the page. The ids are addresses that other parts of the app link to. */
const sections: readonly { id: string; title: string; content: ReactNode }[] = [
  { id: 'appearance', title: texts.appearance, content: <AppearanceSection /> },
  { id: 'reader', title: texts.reading, content: <Section id="reader" title={texts.reading}><p>{texts.readingHint}</p><ReadingDefaults /></Section> },
  {
    id: 'library', title: texts.library,
    content: <Section id="library" title={texts.library}><PreparationSetting /><p>{texts.libraryHint} <a href="#library">{texts.toLibrary}</a></p></Section>,
  },
  { id: 'offline', title: offlineTexts.title, content: <OfflineSection /> },
  { id: 'packs', title: texts.packs, content: <Section id="packs" title={texts.packs}><p>{texts.packsHint}</p><PackList /></Section> },
  { id: 'backup', title: backupTexts.title, content: <BackupSection /> },
  { id: 'storage', title: texts.storage, content: <StorageSection /> },
  { id: 'privacy', title: texts.privacy, content: <PrivacySection /> },
  { id: 'accessibility', title: texts.accessibility, content: <AccessibilitySection /> },
  { id: 'help', title: texts.help, content: <HelpSection /> },
  { id: 'feedback', title: feedbackTexts.title, content: <FeedbackSection /> },
  { id: 'diagnostics', title: texts.diagnostics, content: <DiagnosticsSection /> },
  { id: 'about', title: texts.about, content: <AboutSection /> },
];

export default function SettingsView() {
  return (
    <div className="settings">
      <h2 className="settings-title">{texts.title}</h2>
      <nav className="settings-nav" aria-label={texts.sections}>
        <ul>{sections.map(({ id, title }) => <li key={id}><a href={`#settings/${id}`}>{title}</a></li>)}</ul>
      </nav>
      {/* All at once, so that the way to a section is not longer than it was when it began. */}
      <Suspense fallback={<p role="status">{texts.loading}</p>}><Sections /></Suspense>
    </div>
  );
}

function Sections() {
  const content = useRef<HTMLDivElement>(null);
  useAnchor(content);
  return (
    <div ref={content} className="settings-content">
      {sections.map(({ id, content: section }) => <ErrorBoundary key={id}>{section}</ErrorBoundary>)}
    </div>
  );
}
