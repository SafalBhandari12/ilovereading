import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, RefObject } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { NormBox, SourcePage } from '../document/model';
import { displayBox } from '../reflow/source-geometry';
import type { PageBox } from './layout';
import { sourceBox } from './layout';
import { readLinks, resolveTarget } from './links';
import type { PageLink } from './links';
import { fitToWords } from './page-text';
import type { PageText } from './page-text';
import type { RenderQueue } from './render-queue';
import { buildFileText, buildStoredText, hasRecognizedText } from './text-layer';
import { texts } from './texts';
import type { OriginalHighlight, OriginalMark } from './types';
import { useDrawing } from './use-drawing';

const placeOf = (box: NormBox, rotation: number): CSSProperties => {
  const [xMin, yMin, xMax, yMax] = displayBox(box, rotation);
  return { left: `${xMin * 100}%`, top: `${yMin * 100}%`, width: `${(xMax - xMin) * 100}%`, height: `${(yMax - yMin) * 100}%` };
};

export type PageShared = {
  pdf: PDFDocumentProxy;
  queue: RenderQueue;
  isFast: () => boolean;
  scroller: RefObject<HTMLDivElement | null>;
  pageText: ((pageIndex: number) => Promise<SourcePage | null | undefined>) | undefined;
  onText: (pageIndex: number, text: PageText | null) => void;
  onLink: (link: PageLink, element: HTMLElement) => void;
  onHighlight: ((id: string, rect: DOMRect, byKeyboard: boolean) => void) | undefined;
};

/** Boxes that come from the book are moved to their words as soon as it is known where the letters are. */
function useFitted<T extends { box: NormBox; text?: string | undefined }>(text: PageText | null, marked: readonly T[]) {
  const [exact, setExact] = useState<PageText | null>(null);
  const hasWords = marked.some(({ text }) => text);
  useEffect(() => {
    if (!text || !hasWords) return;
    let isGone = false;
    text.makeExact().then(() => { if (!isGone) setExact(text); }, () => undefined);
    return () => { isGone = true; };
  }, [text, hasWords]);
  return useMemo(() => (
    exact && exact === text ? marked.map((item) => (item.text ? { ...item, box: fitToWords(exact, item.box, item.text) } : item)) : marked
  ), [exact, text, marked]);
}

export function PageView({ shared: given, box, rotation, seen, distance, isDrawn, highlights: givenHighlights, marks: givenMarks }: {
  shared: PageShared;
  box: PageBox;
  rotation: number;
  seen: NormBox | null;
  distance: number;
  /** False for a page that only stays because the selection begins or ends on it. */
  isDrawn: boolean;
  highlights: readonly OriginalHighlight[];
  marks: readonly OriginalMark[];
}) {
  const [text, setText] = useState<PageText | null>(null);
  const { onText } = given;
  const keepText = useCallback((pageIndex: number, text: PageText | null) => {
    setText(text);
    onText(pageIndex, text);
  }, [onText]);
  const shared = useMemo(() => ({ ...given, onText: keepText }), [given, keepText]);
  const highlights = useFitted(text, givenHighlights);
  const marks = useFitted(text, givenMarks);
  const { scroller, onHighlight } = shared;
  const { pageIndex } = box;
  const root = useRef<HTMLDivElement>(null);

  // The arrow keys stop working when the focus falls to the document, so it goes back to the pages.
  useLayoutEffect(() => {
    const element = root.current;
    return () => {
      if (element?.contains(document.activeElement)) scroller.current?.focus({ preventScroll: true });
    };
  }, [scroller]);

  function onClick(event: MouseEvent<HTMLElement>) {
    if (!onHighlight || !document.getSelection()?.isCollapsed || (event.target as HTMLElement).closest('button')) return;
    const area = root.current!.getBoundingClientRect();
    const [x, y] = [(event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height];
    const [px, py] = sourceBox([x, y, x, y], rotation);
    const hit = [...highlights].reverse().find(({ box: [xMin, yMin, xMax, yMax] }) => px >= xMin && px <= xMax && py >= yMin && py <= yMax);
    if (!hit) return;
    // Otherwise it would also be a tap on the page.
    event.stopPropagation();
    const [left, top, right, bottom] = displayBox(hit.box, rotation);
    onHighlight(hit.id, new DOMRect(
      area.left + left * area.width, area.top + top * area.height, (right - left) * area.width, (bottom - top) * area.height,
    ), false);
  }

  return (
    <div
      ref={root} className="original-page reflow-source-page" role="region" aria-label={texts.page(pageIndex + 1)} data-page={pageIndex + 1}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }} onClick={onClick}
    >
      {isDrawn && <Drawing shared={shared} box={box} rotation={rotation} seen={seen} distance={distance} />}
      <div className="original-marks">
        {highlights.map(({ id, box, color = 'yellow', text, hasNote }, index) => {
          const isFirst = highlights.findIndex((other) => other.id === id) === index;
          const props = {
            className: 'original-highlight reflow-source-highlight', style: placeOf(box, rotation), 'data-highlight-id': id, 'data-color': color,
          };
          return isFirst && onHighlight ? (
            <button
              key={index} type="button" {...props} data-note={hasNote || undefined} aria-label={texts.highlight(text, hasNote ?? false)}
              onClick={(event) => onHighlight(id, event.currentTarget.getBoundingClientRect(), true)}
            />
          ) : <span key={index} {...props} data-note={(isFirst && hasNote) || undefined} />;
        })}
        {marks.map((mark, index) => (
          <span key={index} className="original-found" data-current={mark.isCurrent || undefined} style={placeOf(mark.box, rotation)} />
        ))}
      </div>
      <PageTextLayer shared={shared} box={box} rotation={rotation} />
      {isDrawn && <Links shared={shared} pageIndex={pageIndex} rotation={rotation} />}
    </div>
  );
}

function Drawing({ shared, box, rotation, seen, distance }: {
  shared: PageShared; box: PageBox; rotation: number; seen: NormBox | null; distance: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { state, retry } = useDrawing({
    pdf: shared.pdf, queue: shared.queue, isFast: shared.isFast, pageIndex: box.pageIndex, host,
    width: box.width, height: box.height, rotation, seen, distance,
  });
  const number = box.pageIndex + 1;
  return (
    <>
      <div ref={host} className="original-ink" hidden={state === 'failed'} />
      {state === 'pending' && <p className="original-wait">{texts.drawing(number)}</p>}
      {state === 'failed' && (
        <div className="original-failed">
          <p role="alert">{texts.failed(number)}</p>
          <button
            type="button"
            onClick={() => {
              shared.scroller.current?.focus({ preventScroll: true });
              retry();
            }}
          >
            {texts.retry}
          </button>
        </div>
      )}
    </>
  );
}

function PageTextLayer({ shared, box, rotation }: { shared: PageShared; box: PageBox; rotation: number }) {
  const { pageIndex } = box;
  const { pdf, pageText, onText } = shared;
  const layer = useRef<HTMLDivElement>(null);
  const built = useRef<PageText | null>(null);
  const [state, setState] = useState<'pending' | 'ready' | 'none' | 'failed'>('pending');

  useEffect(() => {
    const element = layer.current;
    // A page keeps the text it has when the file is opened again or more pages were prepared.
    if (!element || built.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    /** Everything is put in at once, so half a page is never selectable. */
    const container = document.createElement('div');
    const build = async () => {
      const stored = await pageText?.(pageIndex).catch(() => null);
      signal.throwIfAborted();
      if (hasRecognizedText(stored)) return buildStoredText(stored, container);
      return buildFileText(await pdf.getPage(pageIndex + 1), container, signal);
    };
    build().then((text) => {
      if (signal.aborted) return;
      built.current = text;
      if (text) {
        const sheet = document.createElement('div');
        sheet.className = 'original-sheet';
        element.style.setProperty('--original-unit', container.style.getPropertyValue('--original-unit'));
        element.style.setProperty('--min-font-size', container.style.getPropertyValue('--min-font-size') || '1');
        element.replaceChildren(...container.childNodes, sheet);
        element.dataset.origin = text.origin;
        onText(pageIndex, text);
      }
      setState(text ? 'ready' : 'none');
    }, () => { if (!signal.aborted) setState('failed'); });
    return () => controller.abort();
  }, [pdf, pageText, pageIndex, onText]);

  useEffect(() => () => {
    built.current = null;
    onText(pageIndex, null);
  }, [pageIndex, onText]);

  // The text is laid out on the unrotated page and turned as a whole.
  const [width, height] = rotation % 180 === 0 ? [box.width, box.height] : [box.height, box.width];
  const style = { width, height, '--original-scale': box.scale } as CSSProperties;
  return (
    <>
      <div ref={layer} className="original-text" data-turned={rotation || undefined} style={style} />
      {state === 'none' && <p className="original-hidden">{texts.noText}</p>}
      {state === 'failed' && <p className="original-hidden">{texts.textFailed}</p>}
    </>
  );
}

function Links({ shared, pageIndex, rotation }: { shared: PageShared; pageIndex: number; rotation: number }) {
  const { pdf, onLink } = shared;
  const [links, setLinks] = useState<{ link: PageLink; label: string }[]>([]);

  useEffect(() => {
    if (links.length > 0) return;
    let isGone = false;
    void (async () => {
      const found = await readLinks(await pdf.getPage(pageIndex + 1));
      const named = await Promise.all(found.map(async (link) => {
        if (link.kind === 'outside') return { link, label: texts.linkOutside(link.address) };
        const target = link.kind === 'inside' ? await resolveTarget(pdf, link.target) : null;
        return { link, label: target ? texts.linkToPage(target.pageIndex + 1) : texts.linkInside };
      }));
      if (!isGone) setLinks(named);
      // A page is complete without its links. They are an extra that the file could not give.
    })().catch(() => undefined);
    return () => { isGone = true; };
  }, [pdf, pageIndex]);

  return links.map(({ link, label }) => (
    <button
      key={link.id} type="button" role="link" className="original-link" aria-label={label} title={link.kind === 'outside' ? link.address : label}
      style={placeOf(link.box, rotation)} onClick={(event) => onLink(link, event.currentTarget)}
    />
  ));
}
