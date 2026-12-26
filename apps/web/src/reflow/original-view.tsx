import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ActionButton } from '../action-button';
import type { NormBox } from '../document/model';
import type { SourceHighlight } from './highlights';
import { useStageSize } from './reader-hooks';
import { displayBox } from './source-geometry';
import type { SourcePageSize } from './source-geometry';
import { renderCrop, sourcePageSize } from './source-render';

const wholePage: NormBox = [0, 0, 1, 1];

/** The pages of the PDF as they are, one at a time. Only the page on screen is in memory. */
export function OriginalView({ pdf, title, pageIndex, startsLarge, highlights, action, notice, onPage, onStarted }: {
  pdf: PDFDocumentProxy;
  title: string;
  pageIndex: number;
  startsLarge: boolean;
  highlights: readonly SourceHighlight[];
  /** The way to the text, once there is one. */
  action: ReactNode;
  /** How the text is coming along. */
  notice: ReactNode;
  onPage: (pageIndex: number) => void;
  /** The reader did something here, so these pages must not go away by themselves. */
  onStarted: () => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const pageInput = useRef<HTMLInputElement>(null);
  const [isLarge, setIsLarge] = useState(startsLarge);
  const { size } = useStageSize(area);
  const total = pdf.numPages;

  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
    if (pageInput.current) pageInput.current.value = String(pageIndex + 1);
  }, [pageIndex]);

  function goTo(next: number) {
    onStarted();
    if (next >= 0 && next < total && next !== pageIndex) onPage(next);
  }

  function goToNumber(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wanted = Number(new FormData(event.currentTarget).get('page'));
    if (Number.isInteger(wanted)) goTo(wanted - 1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    onStarted();
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if ((event.target as HTMLElement).closest('input')) return;
    // An enlarged page needs these keys to be moved sideways.
    const isWide = area.current !== null && area.current.scrollWidth > area.current.clientWidth;
    if (isWide || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return;
    goTo(pageIndex + (event.key === 'ArrowRight' ? 1 : -1));
    event.preventDefault();
  }

  return (
    <section className="reflow-original" aria-label="Original pages" onKeyDown={onKeyDown} onPointerDown={onStarted} onWheel={onStarted}>
      <header className="reflow-bar">
        <h3 title={title}>{title}</h3>
        <div className="reflow-buttons">
          <button type="button" aria-pressed={isLarge} onClick={() => setIsLarge(!isLarge)}>Enlarge</button>
          {action}
        </div>
      </header>
      {notice}
      <div ref={area} className="reflow-source-scroll" data-view-focus tabIndex={0} role="group" aria-label={`Original page ${pageIndex + 1}`}>
        {size && (
          <SourcePageView
            key={`${pageIndex}:${isLarge}`} pdf={pdf} pageIndex={pageIndex} isLarge={isLarge} room={size.width - 32}
            highlights={highlights.filter((highlight) => highlight.pageIndex === pageIndex)}
          />
        )}
      </div>
      <footer className="reflow-footer">
        <ActionButton disabled={pageIndex === 0} onClick={() => goTo(pageIndex - 1)}>
          <span aria-hidden="true">←</span> Previous
        </ActionButton>
        <div className="reflow-original-place">
          <p role="status">Original page {pageIndex + 1} of {total}</p>
          <form onSubmit={goToNumber}>
            <label>
              Page
              <input
                ref={pageInput} name="page" type="number" inputMode="numeric" min={1} max={total} required
                defaultValue={pageIndex + 1}
              />
            </label>
            <button type="submit">Go</button>
          </form>
        </div>
        <ActionButton disabled={pageIndex >= total - 1} onClick={() => goTo(pageIndex + 1)}>
          Next <span aria-hidden="true">→</span>
        </ActionButton>
      </footer>
    </section>
  );
}

function SourcePageView({ pdf, pageIndex, isLarge, room, highlights }: {
  pdf: PDFDocumentProxy;
  pageIndex: number;
  isLarge: boolean;
  room: number;
  highlights: readonly SourceHighlight[];
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<SourcePageSize & { shownWidth: number }>();
  const [state, setState] = useState<'pending' | 'ready' | 'error'>('pending');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const measured = await sourcePageSize(pdf, pageIndex);
      if (signal.aborted || !canvas.current) return;
      const fit = Math.min(room, measured.width * 1.5);
      const shownWidth = isLarge ? Math.max(fit * 1.8, measured.width * 1.5) : fit;
      setSize({ ...measured, shownWidth });
      await renderCrop(pdf, pageIndex, wholePage, canvas.current, shownWidth, signal);
      if (!signal.aborted) setState('ready');
      // Decoded pictures of a page that was looked at once would pile up.
      (await pdf.getPage(pageIndex + 1)).cleanup();
    })().catch(() => { if (!signal.aborted) setState((previous) => (previous === 'ready' ? previous : 'error')); });
    return () => controller.abort();
  }, [pdf, pageIndex, isLarge, room]);

  return (
    <>
      {state === 'pending' && <p role="status">Drawing the original page…</p>}
      {state === 'error' && <p role="alert">This page could not be drawn.</p>}
      <div className="reflow-source-page" style={{ inlineSize: size?.shownWidth }} hidden={state === 'error'}>
        <canvas ref={canvas} role="img" aria-label={`Original page ${pageIndex + 1}`} data-drawn={state === 'ready' || undefined} />
        {size && state === 'ready' && highlights.map(({ id, box }, index) => {
          const [xMin, yMin, xMax, yMax] = displayBox(box, size.rotation);
          return (
            <span
              key={index} className="reflow-source-highlight" data-highlight-id={id}
              style={{
                insetInlineStart: `${xMin * 100}%`,
                insetBlockStart: `${yMin * 100}%`,
                inlineSize: `${(xMax - xMin) * 100}%`,
                blockSize: `${(yMax - yMin) * 100}%`,
              }}
            />
          );
        })}
      </div>
    </>
  );
}
