import { lazy } from 'react';
import type { Locator, ReflowDocument } from '../document/model';
import type { Chapter } from '../document/chapters';
import type { Annotation, HighlightColor } from '../storage/reading';
import type { ToolName } from './reader-toolbar';
import { readerTexts as texts } from './reader-texts';

export const NotesPanel = lazy(() => import('../notes/notes-panel'));
export const NoteForm = lazy(async () => ({ default: (await import('../notes/note-form')).NoteForm }));
export const CorrectionForm = lazy(async () => ({ default: (await import('../corrections/correction-form')).CorrectionForm }));
export const CorrectionReview = lazy(async () => ({ default: (await import('../corrections/correction-review')).CorrectionReview }));
export const UnfinishedCorrections = lazy(async () => ({ default: (await import('../corrections/unfinished-corrections')).UnfinishedCorrections }));

export const DefineCard = lazy(async () => ({ default: (await import('../dictionary/define-card')).DefineCard }));

/** What the side panel shows. The last three work on words of the page. */
export type OpenPanel =
  | { name: ToolName }
  | { name: 'note'; locator: Locator; color: HighlightColor; annotation: Annotation | null }
  | { name: 'define'; word: string; locator: Locator }
  | { name: 'correct'; blockId: string; locator: Locator };

export const isTool = (panel: OpenPanel): panel is { name: ToolName } => !('locator' in panel);

export function panelTitle(panel: OpenPanel): string {
  switch (panel.name) {
    case 'note': return panel.annotation?.note ? texts.editNote : texts.addNote;
    case 'define': return panel.word;
    case 'correct': return texts.correct;
    case 'about': return texts.about;
    default: return texts[panel.name];
  }
}

/** The chapter a page of the PDF is in. */
export const chapterOfPage = (chapters: readonly Chapter[], pageIndex: number) => chapters.filter((chapter) => chapter.pageIndex <= pageIndex).at(-1) ?? null;

export const textBlock = (document: ReflowDocument, id: string) => {
  const block = document.blocks.find((candidate) => candidate.id === id);
  return block && 'text' in block ? block : null;
};
