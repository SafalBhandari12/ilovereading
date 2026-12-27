import type { Excerpt } from './excerpt';
import { texts } from './texts';

export type HitView = Pick<Excerpt, 'parts'> & { pageIndex: number | null; isPicture: boolean };

/** One result: the words around a match, and where they are. */
export function HitButton({ hit: { parts, pageIndex, isPicture }, isCurrent = false, chapter, onGo }: {
  hit: HitView;
  isCurrent?: boolean;
  /** Set where no heading above the list says it. */
  chapter?: string | null;
  onGo: () => void;
}) {
  const place = [chapter, pageIndex !== null && texts.page(pageIndex), isPicture && texts.inPicture].filter(Boolean);
  return (
    <button type="button" className="search-hit" aria-current={isCurrent || undefined} onClick={onGo}>
      <span className="search-excerpt" dir="auto">
        {parts.map(({ text, isMatch }, index) => (isMatch ? <mark key={index}>{text}</mark> : <span key={index}>{text}</span>))}
      </span>
      {place.length > 0 && <span className="search-place">{place.join(' · ')}</span>}
    </button>
  );
}
