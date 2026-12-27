import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ActionButton } from '../action-button';
import { Icon } from './reader-icons';
import { readerTexts as texts } from './reader-texts';

export type Stops = {
  /** Number of places that can be chosen, such as spreads. */
  count: number;
  current: number;
  /** Says what is there, for the bubble and for screen readers. */
  describe: (stop: number) => { page: string; chapter: string | null };
  /** Stops where a chapter begins. */
  chapters: readonly number[];
};

/** Where the reader is, and the way to every other place. The bar follows the pointer and goes there on release. */
export function ReaderProgress({ stops, status, isScroll, isAtStart, isAtEnd, goBack, onTurn, onStop }: {
  stops: Stops | null;
  status: string;
  isScroll: boolean;
  isAtStart: boolean;
  isAtEnd: boolean;
  /** Back to the place before the last jump. */
  goBack: { label: string; go: () => void } | null;
  onTurn: (direction: 1 | -1) => void;
  onStop: (stop: number) => void;
}) {
  const slider = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const latest = useRef(onStop);
  latest.current = onStop;
  const count = stops?.count ?? 0;

  // React's onChange is the browser's `input` event. The jump waits for `change`, which comes at the end of a drag.
  useEffect(() => {
    const element = slider.current;
    if (!element) return;
    const commit = () => {
      setPreview(null);
      latest.current(element.valueAsNumber);
    };
    element.addEventListener('change', commit);
    return () => element.removeEventListener('change', commit);
  }, [count === 0]);

  // The last screen of a scrolling text begins before its last stop.
  const shown = preview ?? (isScroll && isAtEnd ? count - 1 : stops?.current ?? 0);
  const place = stops?.describe(shown);
  const at = count > 1 ? shown / (count - 1) : isAtEnd && count === 1 ? 1 : 0;

  return (
    <footer className="reflow-footer">
      <ActionButton className="reader-turn" disabled={isAtStart} onClick={() => onTurn(-1)}>
        <Icon name="back" /><span>{isScroll ? texts.back : texts.previous}</span>
      </ActionButton>
      <div className="reflow-progress">
        <p role="status">{status}</p>
        {goBack && <button type="button" className="reflow-link reader-go-back" onClick={goBack.go}>{goBack.label}</button>}
      </div>
      {/* Its room is there from the start. A bar that grows would lay the whole book out again. */}
      <div className="reader-slider" style={{ '--at': at } as CSSProperties}>
        <span className="reflow-track" aria-hidden="true">
          <span />
          {count > 1 && stops?.chapters.map((stop) => <i key={stop} style={{ insetInlineStart: `${stop / (count - 1) * 100}%` }} />)}
        </span>
        {count > 0 && (
          <input
            ref={slider} type="range" min={0} max={Math.max(1, count - 1)} step={1} value={shown} disabled={count < 2}
            aria-label={texts.place} aria-valuetext={place && texts.placeAt(place.page, place.chapter)}
            onChange={(event) => setPreview(event.currentTarget.valueAsNumber)}
            onBlur={() => setPreview(null)}
          />
        )}
        {preview !== null && place && (
          <output className="reader-bubble" aria-hidden="true">
            {place.chapter && <strong>{place.chapter}</strong>}
            <span>{place.page}</span>
          </output>
        )}
      </div>
      <ActionButton className="reader-turn" disabled={isAtEnd} onClick={() => onTurn(1)}>
        <span>{isScroll ? texts.forward : texts.next}</span><Icon name="next" />
      </ActionButton>
    </footer>
  );
}
