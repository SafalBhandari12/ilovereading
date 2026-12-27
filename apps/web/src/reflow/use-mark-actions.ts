import { useCallback, useRef, useState } from 'react';
import type { Locator, ReflowDocument, TextRange } from '../document/model';
import type { Annotation, HighlightColor } from '../storage/reading';
import { copiedText } from './copied-text';
import type { PlacedHighlight } from './highlights';
import type { ReaderMessage } from './reader-hooks';
import { readerTexts as texts } from './reader-texts';
import type { MenuActions } from './selection-menu';
import type { useAnnotations } from './use-annotations';
import type { ReaderMenu } from './use-selection';

const sameRanges = (a: readonly TextRange[], b: readonly TextRange[]) => (
  a.length === b.length && a.every(({ blockId, start, end }, index) => {
    const other = b[index]!;
    return blockId === other.blockId && start === other.start && end === other.end;
  })
);

/** The colour used last is the one that “Highlight” offers first, also in the next book. */
let lastColour: HighlightColor = 'yellow';

/** What the menu beside selected words and highlights does, in the text and on the original pages. */
export function useMarkActions({ document, marks, placed, say }: {
  document: ReflowDocument | null;
  marks: ReturnType<typeof useAnnotations>;
  /** The same marks with their places in this text. */
  placed: readonly PlacedHighlight[];
  say: (message: ReaderMessage) => void;
}) {
  const [colour, setColour] = useState(lastColour);
  const isSaving = useRef(false);
  const { annotations, add, change, remove } = marks;

  /** Runs one change at a time and says how it ended. A failure stays until it is dismissed. */
  const run = useCallback(async (action: () => Promise<string | null>, success: string) => {
    if (isSaving.current) return false;
    isSaving.current = true;
    const problem = await action();
    isSaving.current = false;
    say(problem ? { text: problem, kind: 'problem' } : { text: success, kind: 'quiet' });
    return problem === null;
  }, [say]);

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
        onCopy: () => { void copy(highlight.locator, done); },
        onRemove: () => {
          void run(() => remove(highlight.id), texts.highlightRemoved);
          done();
        },
      };
    }

    const { locator } = menu;
    const { ranges } = locator;
    return {
      colour,
      onColour: (next) => {
        lastColour = next;
        setColour(next);
        const same = placed.find((other) => other.ranges && ranges.length > 0 && sameRanges(other.ranges, ranges));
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
      onCopy: () => { void copy(locator, done); },
    };
  }, [annotations, placed, colour, run, change, remove, add, copy, say]);

  return { actionsFor, run };
}
