import { Component, Suspense, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Icon } from './reader-icons';
import { readerTexts as texts } from './reader-texts';

/** A part of the app that arrives late can fail to arrive. Then only its panel says so, and the book stays. */
class PartBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    return this.state.hasFailed ? <p role="alert">{texts.partFailed}</p> : this.props.children;
  }
}

/** The keyboard of a phone lies over the page, and with it over whatever is written at the lower edge. */
function useRoomForKeyboard(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => {
      const element = panel.current;
      if (!element) return;
      const below = element.parentElement!.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
      const given = parseFloat(element.style.getPropertyValue('--keyboard')) || 0;
      const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height - view.offsetTop - (below - given);
      element.style.setProperty('--keyboard', `${Math.max(0, Math.round(covered))}px`);
    };
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, [panel]);
}

/** Beside the book on a wide window and over its lower part on a phone. It takes the focus when it opens. */
export function PanelFrame({ title, name, onClose, children }: { title: string; name: string; onClose: () => void; children: ReactNode }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [hasMore, setHasMore] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useRoomForKeyboard(panel);

  useEffect(() => {
    // A form or a search has a better place for it.
    if (!body.current?.contains(document.activeElement)) heading.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(([entry]) => setHasMore(entry?.isIntersecting === false), { root: body.current });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section ref={panel} className="reader-panel" data-panel={name} aria-labelledby={id}>
      <header>
        <h3 id={id} ref={heading} tabIndex={-1}>{title}</h3>
        <button type="button" className="reader-button" aria-label={texts.close} title={texts.close} onClick={onClose}><Icon name="close" /></button>
      </header>
      <div ref={body} className="reader-panel-body">
        <PartBoundary><Suspense fallback={<p role="status">{texts.loading}</p>}>{children}</Suspense></PartBoundary>
        <span ref={end} className="reader-panel-end" />
      </div>
      {hasMore && <span className="reader-panel-more" aria-hidden="true" />}
    </section>
  );
}
