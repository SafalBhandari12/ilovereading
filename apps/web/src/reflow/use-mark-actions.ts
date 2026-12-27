import { useCallback, useRef, useState } from 'react';
import type { Locator, ReflowDocument, TextRange } from '../document/model';
import type { Annotation, HighlightColor } from '../storage/reading';
import { copiedText } from './copied-text';
import type { PlacedHighlight } from './highlights';
import type { ReaderMessage } from './reader-hooks';
import { readerTexts as texts } from './reader-texts';
import type { OpenPanel } from './reader-panels';
import type { MenuActions } from './selection-menu';
import type { useAnnotations } from './use-annotations';
import type { ReaderMenu } from './use-selection';

const sameRanges = (a: readonly TextRange[], b: readonly TextRange[]) => (
  a.length === b.length && a.every(({ blockId, start, end }, index) => {
    const other = b[index]!;
    return blockId === other.blockId && start === other.start && end === other.end;
  })
);
const isWord = (text: string) => text.length <= 40 && /\p{L}/u.test(text) && text.trim().split(/\s+/).length <= 3;

/** The colour used last is the one that “Highlight” offers first, also in the next book. */
let lastColour: HighlightColor = 'yellow';

/** What the menu beside selected words and highlights does, in the text and on the original pages. */
export function useMarkActions({ document, canCorrect, marks, placed, onPanel, say, focusBook }: {
  document: ReflowDocument | null;
  canCorrect: boolean;
  marks: ReturnType<typeof useAnnotations>;
  /** The same marks with their places in this text. */
  placed: readonly PlacedHighlight[];
  onPanel: (panel: OpenPanel) => void;
  say: (message: ReaderMessage) => void;
  focusBook: () => void;
}) {
  const [colour, setColour] = useState(lastColour);
  const isSaving = useRef(false);
  const { annotations, add, change, remove, restore } = marks;

  /** Runs one change at a time and says how it ended. A failure stays until it is dismissed. */
  const run = useCallback(async (action: () => Promise<string | null>, success: string) => {
    if (isSaving.current) return false;
    isSaving.current = true;
    const problem = await action();
    isSaving.current = false;
    say(problem ? { text: problem, kind: 'problem' } : { text: success, kind: 'quiet' });
    return problem === null;
  }, [say]);

  /** Takes marks away. A note goes with its mark, so there is a way back wherever one tap more does not lead there. */
  const removeMarks = useCallback(async (gone: readonly Annotation[]) => {
    if (isSaving.current) return;
    isSaving.current = true;
    const isKeyboard = globalThis.document.activeElement?.matches(':focus-visible') ?? false;
    const removed: Annotation[] = [];
    let problem: string | null = null;
    for (const mark of gone) {
      problem = await remove(mark.id, mark.kind);
      if (problem) break;
      removed.push(mark);
    }
    isSaving.current = false;
    const putBack = async () => {
      while (removed.length > 0) {
        const failure = await restore(removed[0]!);
        if (failure) {
          say({ text: failure, kind: 'problem', undo: { run: putBack, isKeyboard: false } });
          return;
        }
        removed.shift();
      }
      say({ text: texts.putBack, kind: 'quiet' });
      focusBook();
    };
    const hasNote = removed.some(({ note }) => note);
    const [first] = removed;
    const undo = first && (first.kind === 'highlight' || hasNote || removed.length > 1) ? { run: putBack, isKeyboard } : undefined;
    if (problem) say({ text: problem, kind: 'problem', undo });
    else if (first) say({ text: first.kind === 'highlight' ? texts.highlightRemoved(hasNote) : texts.bookmarksRemoved(removed.length, hasNote), kind: undo ? 'brief' : 'quiet', undo });
  }, [remove, restore, say, focusBook]);

  const copy = useCallback(async (locator: Locator, done: () => void) => {
    try {
      const { ranges, quote } = locator;
      await navigator.clipboard.writeText((document && ranges.length > 0 && copiedText(document, ranges)) || quote.exact);
      say({ text: texts.copied, kind: 'brief' });
      done();
    } catch {
      say({ text: texts.copyBlocked, kind: 'problem' });
    }
  }, [document, say]);

  const actionsFor = useCallback((menu: ReaderMenu, done: () => void): MenuActions | null => {
    if (menu.kind === 'highlight') {
      const highlight: Annotation | undefined = annotations.find(({ id }) => id === menu.id);
      if (!highlight) return null;
      return {
        colour: highlight.color ?? 'yellow',
        onColour: (next) => {
          void run(() => change(highlight.id, { color: next }), texts.colourChanged);
          done();
        },
        onNote: () => {
          done();
          onPanel({ name: 'note', locator: highlight.locator, color: highlight.color ?? 'yellow', annotation: highlight });
        },
        onCopy: () => { void copy(highlight.locator, done); },
        onRemove: () => {
          void removeMarks([highlight]);
          done();
        },
        hasNote: Boolean(highlight.note),
      };
    }

    const { locator } = menu;
    const { ranges, quote } = locator;
    const block = ranges.length === 1 ? ranges[0]!.blockId : null;
    const same = placed.find((other) => other.kind === 'highlight' && other.ranges && ranges.length > 0 && sameRanges(other.ranges, ranges));
    return {
      colour,
      onColour: (next) => {
        lastColour = next;
        setColour(next);
        if (same?.color === next) {
          say({ text: texts.alreadyHighlighted, kind: 'brief' });
          done();
          return;
        }
        // The selection stays after a failure, so that the reader can try again.
        void run(
          () => (same ? change(same.id, { color: next }) : add({ kind: 'highlight', locator, color: next })),
          same ? texts.colourChanged : texts.highlighted,
        ).then((isDone) => { if (isDone) done(); });
      },
      onNote: () => {
        done();
        // The note belongs to the highlight that is there, not to a second one on top of it.
        onPanel({ name: 'note', locator, color: same?.color ?? colour, annotation: annotations.find(({ id }) => id === same?.id) ?? null });
      },
      onCopy: () => { void copy(locator, done); },
      onDefine: isWord(quote.exact) ? () => {
        done();
        onPanel({ name: 'define', word: quote.exact.trim(), locator });
      } : undefined,
      onCorrect: canCorrect && block !== null ? () => {
        done();
        onPanel({ name: 'correct', blockId: block, locator });
      } : undefined,
    };
  }, [annotations, placed, colour, canCorrect, run, change, removeMarks, add, copy, onPanel, say]);

  return { actionsFor, run, removeMarks };
}
