import type { ComponentProps, ReactNode } from 'react';
import type { Locator, ReflowDocument } from '../document/model';
import type { Annotation } from '../storage/reading';
import { plainSummary } from './coverage-notes';
import type { PlacedHighlight } from './highlights';
import type { BookText } from './open-book';
import { CoverageNotes, HighlightList } from './panel-content';
import { ContentsPanel } from './reader-contents';
import { Appearance } from './reader-controls';
import type { OpenPanel } from './reader-panels';
import type { SettingsControl } from './settings-store';

/** Connects the panel that is open with the book. */
export function PanelBody({
  open, isStored, text, document, isWaiting, entries, currentChapterId, onChapter, onGoTo, annotations, placed, advice, onRemove,
  notes, progress, settings, prefersReducedMotion, hasForcedColors, roomForTwo,
}: {
  open: OpenPanel;
  isStored: boolean;
  text: BookText | null;
  document: ReflowDocument | null;
  /** The text is still being prepared. */
  isWaiting: boolean;
  entries: ComponentProps<typeof ContentsPanel>['entries'];
  currentChapterId: string | null;
  onChapter: (id: string) => void;
  onGoTo: (locator: Locator) => void;
  annotations: readonly Annotation[];
  placed: readonly PlacedHighlight[];
  /** From the longest text known, which can be a newer one than this. */
  advice: BookText['advice'];
  onRemove: (id: string) => void;
  notes: ComponentProps<typeof CoverageNotes>['notes'];
  progress: ReactNode;
  settings: SettingsControl;
  prefersReducedMotion: boolean;
  hasForcedColors: boolean;
  roomForTwo: boolean;
}) {
  const soFar = text?.soFar ?? null;
  const stateOf = ({ id }: Annotation) => placed.find((highlight) => highlight.id === id)?.state ?? 'unknown';
  switch (open.name) {
    case 'contents': return (
      <ContentsPanel
        entries={entries} currentId={currentChapterId}
        isWaiting={isWaiting} soFar={soFar} onGoTo={onChapter}
      />
    );
    case 'highlights': return (
      <HighlightList
        items={annotations.map((annotation) => ({ annotation, state: stateOf(annotation) }))} soFar={soFar} isStored={isStored}
        onGoTo={({ locator }) => onGoTo(locator)} onRemove={onRemove}
      />
    );
    case 'appearance': return (
      <Appearance
        settings={settings.settings} onChange={settings.onChange} onReset={settings.onReset} isOwn={settings.isOwn} onOwn={settings.onOwn}
        prefersReducedMotion={prefersReducedMotion} hasForcedColors={hasForcedColors}
        roomForTwo={roomForTwo}
      />
    );
    case 'about': return document && (
      <CoverageNotes notes={notes} summary={plainSummary(document, soFar !== null)} soFar={soFar} advice={advice} progress={progress} />
    );
  }
}
