import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './reader-icons';
import { readerTexts as texts } from './reader-texts';

/** Beside the book on a wide window and over its lower part on a phone. It takes the focus when it opens. */
export function PanelFrame({ title, name, onClose, children }: { title: string; name: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => setHasMore(entry?.isIntersecting === false), { root: body.current });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section className="reader-panel" data-panel={name} aria-labelledby={id}>
      <header>
        <h3 id={id} ref={heading} tabIndex={-1}>{title}</h3>
        <button type="button" className="reader-button" aria-label={texts.close} title={texts.close} onClick={onClose}><Icon name="close" /></button>
      </header>
      <div ref={body} className="reader-panel-body">
        {children}
        <span ref={end} className="reader-panel-end" />
      </div>
      {hasMore && <span className="reader-panel-more" aria-hidden="true" />}
    </section>
  );
}
