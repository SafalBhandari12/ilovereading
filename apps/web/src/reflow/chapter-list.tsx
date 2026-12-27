import type { Chapter } from '../document/chapters';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';

/** The chapters of the book, each a way to where it starts. */
export function ChapterList({ chapters, soFar, onGoTo }: {
  chapters: readonly Chapter[];
  soFar: BookText['soFar'];
  onGoTo: (blockId: string) => void;
}) {
  const outermost = Math.min(...chapters.map(({ level }) => level));
  return (
    <>
      {soFar && <p className="reflow-hint">{bookTexts.chaptersSoFar(soFar)}</p>}
      <ol className="reflow-chapters">
        {chapters.map(({ id, title, level, startBlockId, pageIndex }) => (
          <li key={id} style={{ paddingInlineStart: `${Math.min(3, level - outermost)}rem` }}>
            <button type="button" onClick={() => onGoTo(startBlockId)}>
              <span>{title}</span>
              <span className="reflow-pdf-page">PDF {pageIndex + 1}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
