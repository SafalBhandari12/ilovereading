import { arcAt, foldAt, placeAt, progressAt } from './turn-fold';
import type { Corner, LeafSize, Point } from './turn-fold';

/** What a page does during a turn. `under` lies below the leaf and comes into view, `over` slides over the others. */
export type PageRole = 'front' | 'back' | 'under' | 'still' | 'lower' | 'upper';

export type TurnDrawing = {
  /** 0 shows the lower spread and 1 the upper one, whichever way the reader goes. */
  draw: (progress: number, corner?: Point) => void;
  /** Where the corner is now, to go on from there. */
  corner: () => Point;
  clear: () => void;
};

type Parts = Partial<Record<'clip' | 'unclip' | 'page' | 'shade' | 'cast', HTMLElement | null>>;

const degrees = (radians: number) => `${radians * 180 / Math.PI}deg`;

function partsOf(page: HTMLElement | null | undefined): Parts {
  const clip = page?.closest<HTMLElement>('.reflow-clip');
  return {
    page: page ?? null, clip: clip ?? null, unclip: clip?.querySelector<HTMLElement>('.reflow-unclip') ?? null,
    shade: page?.querySelector<HTMLElement>('.reflow-shade') ?? null, cast: clip?.querySelector<HTMLElement>('.reflow-cast') ?? null,
  };
}

const find = (book: HTMLElement, role: PageRole) => book.querySelector<HTMLElement>(`[data-role="${role}"]`);

/**
 * Bends the leaf along a fold. Front and back are both cut at the fold by a box that turns with it, and
 * turn back inside that box. So only transform and opacity change, and the text is not painted again.
 */
export function drawCurl(book: HTMLElement, size: LeafSize, from: Corner): TurnDrawing {
  const [front, back, under] = (['front', 'back', 'under'] as const).map((role) => partsOf(find(book, role)));
  let place: Point = { x: size.width, y: from === 'bottom' ? size.height : 0 };
  const written = new Set<HTMLElement>();
  const set = (element: HTMLElement | null | undefined, transform: string | null, opacity?: number) => {
    if (!element) return;
    written.add(element);
    if (transform !== null) element.style.transform = transform;
    if (opacity !== undefined) element.style.opacity = String(opacity);
  };

  return {
    corner: () => place,
    draw(progress, corner) {
      const x = placeAt(progress, size.width);
      place = corner ?? { x, y: from === 'bottom' ? size.height - arcAt(x, size) : arcAt(x, size) };
      const fold = foldAt(place, from, size);
      const raised = Math.sin(Math.PI * progressAt(place.x, size.width));
      const isFlat = fold === null;
      const { at, angle, back: turned } = fold ?? { at: { x: size.width, y: 0 }, angle: 0, back: { angle: 0, x: 2 * size.width, y: 0 } };
      const clip = `translate(${at.x}px, ${at.y}px) rotate(${degrees(angle)})`;
      const unclip = `rotate(${degrees(-angle)}) translate(${-at.x}px, ${-at.y}px)`;
      for (const { clip: box, unclip: inner } of [front!, back!]) {
        set(box, clip);
        set(inner, unclip);
      }
      const way = `translate(${turned.x}px, ${turned.y}px) rotate(${degrees(turned.angle)})`;
      set(back!.page, way, isFlat ? 0 : 1);
      set(back!.cast, way, isFlat ? 0 : Math.sqrt(raised));
      // On its own back the fold is mirrored, and the shine of the bend starts there.
      set(back!.shade, `translate(${size.width - at.x}px, ${at.y}px) rotate(${degrees(Math.PI - angle)}) scaleX(${0.35 + raised * 0.65})`, 0.25 + raised * 0.75);
      set(front!.shade, `translate(${at.x}px, ${at.y}px) rotate(${degrees(angle)})`, raised);
      set(under!.shade, `translate(${at.x}px, ${at.y}px) rotate(${degrees(angle)}) scaleX(${0.3 + raised * 0.7})`, isFlat ? 0 : Math.min(1, raised * 1.4));
    },
    clear() {
      for (const { style } of written) {
        style.transform = '';
        style.opacity = '';
      }
      written.clear();
    },
  };
}

/** The upper pages slide over the lower ones, which give way a little. */
export function drawSlide(book: HTMLElement, bookWidth: number, size: LeafSize): TurnDrawing {
  const [lower, upper] = (['lower', 'upper'] as const).map((role) => [...book.querySelectorAll<HTMLElement>(`[data-role="${role}"]`)]);
  let place: Point = { x: size.width, y: size.height };
  return {
    corner: () => place,
    draw(progress, corner) {
      const share = corner ? progressAt(corner.x, size.width) : progress;
      place = { x: placeAt(share, size.width), y: size.height };
      for (const page of upper!) page.style.transform = `translateX(${(1 - share) * (bookWidth + 24)}px)`;
      for (const page of lower!) {
        page.style.transform = `translateX(${-share * bookWidth * 0.18}px)`;
        page.style.opacity = String(1 - share * 0.35);
      }
    },
    clear() {
      for (const { style } of [...lower!, ...upper!]) {
        style.transform = '';
        style.opacity = '';
      }
    },
  };
}
