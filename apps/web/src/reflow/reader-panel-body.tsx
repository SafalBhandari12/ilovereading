import type { ComponentProps, ReactNode } from 'react';
import { texts as correctionTexts } from '../corrections/texts';
import type { useCorrections } from '../corrections/use-corrections';
import type { Locator, ReflowDocument } from '../document/model';
import { texts as noteTexts } from '../notes/texts';
import { ScenePanel } from '../scenes';
// Not loaded when it is needed, because letters typed right after Ctrl+F would have no field yet.
import SearchPanel from '../search/search-panel';
import type { Annotation } from '../storage/reading';
import { sceneFileStore } from '../storage/scene-files';
import type { BookFile } from './book-file';
import { plainSummary } from './coverage-notes';
import type { PlacedHighlight } from './highlights';
import type { BookText } from './open-book';
import { CoverageNotes } from './panel-content';
import { ContentsPanel } from './reader-contents';
import { Appearance } from './reader-controls';
import type { ReaderMessage } from './reader-hooks';
import {
  chapterOfPage, CorrectionForm, CorrectionReview, DefineCard, NoteForm, NotesPanel, textBlock, UnfinishedCorrections,
} from './reader-panels';
import type { OpenPanel } from './reader-panels';
import { readerTexts as texts } from './reader-texts';
import type { SettingsControl } from './settings-store';
import type { useAnnotations } from './use-annotations';

/** Connects the panel that is open with the book. The parts of other folders know nothing about the reader. */
export function PanelBody({
  open, file, title, text, document, isWaiting, chapters, entries, currentChapterId, onChapter, onGoTo, annotations, placed, advice, strict,
  corrections, notes, progress, settings, prefersReducedMotion, hasForcedColors, roomForTwo, scene, say, onPanel, onClose,
}: {
  open: OpenPanel;
  file: BookFile;
  title: string;
  text: BookText | null;
  document: ReflowDocument | null;
  /** The text is still being prepared. */
  isWaiting: boolean;
  chapters: BookText['chapters'];
  entries: ComponentProps<typeof ContentsPanel>['entries'];
  currentChapterId: string | null;
  onChapter: (id: string) => void;
  /** `isMatch` for a search result, whose words are marked on the original page as well. */
  onGoTo: (locator: Locator, isMatch?: boolean) => void;
  annotations: readonly Annotation[];
  placed: readonly PlacedHighlight[];
  /** From the longest text known, which can be a newer one than this. */
  advice: BookText['advice'];
  strict: ReturnType<typeof useAnnotations>['strict'];
  corrections: ReturnType<typeof useCorrections>;
  notes: ComponentProps<typeof CoverageNotes>['notes'];
  progress: ReactNode;
  settings: SettingsControl;
  prefersReducedMotion: boolean;
  hasForcedColors: boolean;
  roomForTwo: boolean;
  scene: Omit<ComponentProps<typeof ScenePanel>, 'store'>;
  say: (message: ReaderMessage) => void;
  onPanel: (panel: OpenPanel) => void;
  onClose: () => void;
}) {
  /** What lies behind the pages read so far may still turn up. */
  const stateOf = ({ id, locator }: Annotation) => {
    const isAhead = text?.soFar != null && !document?.coverage.some(({ pageIndex }) => pageIndex === locator.source[0]?.pageIndex);
    return isAhead ? 'unknown' : placed.find((highlight) => highlight.id === id)?.state ?? 'unknown';
  };
  /** A form was closed around text that is not saved. */
  const sayLeft = ({ leftKept, leftFailed }: Record<'leftKept' | 'leftFailed', string>) => (isKept: boolean) => (
    say(isKept ? { text: leftKept, kind: 'brief' } : { text: leftFailed, kind: 'problem' })
  );
  switch (open.name) {
    case 'contents': return (
      <ContentsPanel
        entries={entries} currentId={currentChapterId}
        isWaiting={isWaiting} soFar={text?.soFar ?? null} onGoTo={onChapter}
      />
    );
    case 'search': return (
      <SearchPanel bookId={file.id} document={document} chapters={chapters} isPartial={text?.soFar != null} onGoTo={(locator) => onGoTo(locator, true)} />
    );
    case 'notes': return (
      <NotesPanel
        items={annotations.map((annotation) => ({ annotation, state: stateOf(annotation) }))}
        title={title} isKept={file.id !== null} chapterOf={({ locator }) => chapterOfPage(chapters, locator.source[0]?.pageIndex ?? 0)?.title ?? null}
        onGoTo={({ locator }) => onGoTo(locator)} onChange={strict.change} onRemove={strict.remove} onRestore={strict.restore}
        drafts={file.noteDrafts} onLeft={sayLeft(noteTexts)}
      />
    );
    case 'appearance': return (
      <Appearance
        settings={settings.settings} onChange={settings.onChange} onReset={settings.onReset} isOwn={settings.isOwn} onOwn={settings.onOwn}
        prefersReducedMotion={prefersReducedMotion} hasForcedColors={hasForcedColors}
        roomForTwo={roomForTwo}
      />
    );
    case 'scene': return <ScenePanel {...scene} store={sceneFileStore} />;
    case 'about': return document && (
      <>
        {corrections.unfinished.length > 0 && (
          <UnfinishedCorrections
            items={corrections.unfinished} onOpen={(blockId, locator) => onPanel({ name: 'correct', blockId, locator })}
            onDelete={({ locator }) => { corrections.keepDraft(locator, null).catch(() => undefined); }} onGoTo={onGoTo}
          />
        )}
        {text && corrections.unplaced.length > 0 && (
          <CorrectionReview
            document={text.document} unplaced={corrections.unplaced} onGoTo={onGoTo}
            onUse={corrections.useHere} onDelete={corrections.restore}
          />
        )}
        <CoverageNotes
          notes={notes} summary={plainSummary(document, text?.soFar != null)} soFar={text?.soFar ?? null} advice={advice} progress={progress}
        />
      </>
    );
    case 'note': {
      // As it is stored now. Another tab can have changed it since the form was opened.
      const annotation = open.annotation && (annotations.find(({ id }) => id === open.annotation?.id) ?? open.annotation);
      return (
        <NoteForm
          key={annotation?.id ?? JSON.stringify(open.locator)}
          quote={open.locator.quote.exact} note={annotation?.note} color={annotation?.color ?? open.color}
          draft={{ place: file.noteDrafts, annotationId: annotation?.id ?? null }} onCancel={onClose} onLeft={sayLeft(noteTexts)}
          onSave={async (value, change) => {
            if (annotation && change) await strict.change(annotation.id, change);
            else if (!annotation) await strict.add({ kind: 'highlight', locator: open.locator, ...value });
            say({ text: texts.noteSaved, kind: 'quiet' });
            onClose();
          }}
        />
      );
    }
    case 'define': return <DefineCard word={open.word} onClose={onClose} />;
    case 'correct': {
      const block = document && textBlock(document, open.blockId);
      const correction = corrections.placed?.get(open.blockId)?.[0] ?? null;
      const locator = corrections.locatorOf(open.blockId);
      return block && locator && corrections.areDraftsLoaded && (
        <CorrectionForm
          key={`${open.blockId} ${locator.quote.exact}`}
          draft={corrections.unfinished.find(({ blockId }) => blockId === open.blockId)?.draft}
          onKeep={(draft) => corrections.keepDraft(locator, draft)}
          onLeft={sayLeft(correctionTexts)}
          block={block} correction={correction} hasTitle={false} onCancel={onClose}
          onSave={async (wording) => {
            await corrections.save(open.blockId, wording);
            say({ text: texts.corrected, kind: 'brief' });
            onClose();
          }}
          onUndo={async () => { if (correction) await corrections.undo(correction.id); }}
          onRestore={async () => {
            if (correction) await corrections.restore(correction);
            say({ text: texts.restored, kind: 'brief' });
            onClose();
          }}
        />
      );
    }
  }
}
