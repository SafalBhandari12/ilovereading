import { useEffect, useRef } from 'react';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';
import { readerTexts as texts } from './reader-texts';

export type ContentsEntry = { id: string; title: string; level: number; /** What stands on the right, such as its page. */ page: string };

/** The chapters of the book, with the one being read marked and in view. */
export function ContentsPanel({ entries, currentId, isWaiting, soFar, onGoTo }: {
  entries: readonly ContentsEntry[];
  currentId: string | null;
  /** The text that names the chapters is still being prepared. */
  isWaiting: boolean;
  soFar: BookText['soFar'];
  onGoTo: (id: string) => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  // Only when the panel opens. Later the list stays where the reader scrolled it.
  useEffect(() => { current.current?.scrollIntoView({ block: 'center' }); }, [entries.length > 0]);
  const missing = soFar && <p className="reflow-hint">{bookTexts.chaptersSoFar(soFar)}</p>;
  if (entries.length === 0) return missing ?? <p className="reflow-hint">{isWaiting ? texts.chaptersLater : texts.noChapters}</p>;
  const outermost = Math.min(...entries.map(({ level }) => level));
  return (
    <>
      {missing}
      <ol className="reader-contents">
        {entries.map(({ id, title, level, page }) => {
          const isCurrent = id === currentId;
          return (
            <li key={id} style={{ paddingInlineStart: `${Math.min(3, level - outermost) * 1.1}rem` }}>
              <button type="button" ref={isCurrent ? current : undefined} aria-current={isCurrent ? 'location' : undefined} onClick={() => onGoTo(id)}>
                <span>{title}</span>
                <span className="reader-contents-page">{page}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
