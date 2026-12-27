import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { NormBox } from '../document/model';
import type { OriginalPlace } from './types';

export type PageLink = { id: string; box: NormBox } & (
  | { kind: 'outside'; address: string }
  | { kind: 'inside'; target: unknown }
  | { kind: 'step'; step: 'NextPage' | 'PrevPage' | 'FirstPage' | 'LastPage' }
);

const maxLinks = 500;
const steps = new Set(['NextPage', 'PrevPage', 'FirstPage', 'LastPage']);
/** Anything else, such as a script, a file on this device or a program to start, is not offered at all. */
const safeProtocols = new Set(['http:', 'https:', 'mailto:']);

type Annotation = { id?: string; subtype?: string; rect?: number[]; url?: string; dest?: unknown; action?: string };

export function safeAddress(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  try {
    const url = new URL(address);
    return safeProtocols.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export async function readLinks(page: PDFPageProxy): Promise<PageLink[]> {
  const annotations = await page.getAnnotations({ intent: 'display' }) as Annotation[];
  const viewport = page.getViewport({ scale: 1, rotation: 0 });
  return annotations.filter(({ subtype }) => subtype === 'Link').slice(0, maxLinks).flatMap((annotation, index): PageLink[] => {
    const { rect, url, dest, action } = annotation;
    if (rect?.length !== 4 || !rect.every(Number.isFinite)) return [];
    const [x0, y0] = viewport.convertToViewportPoint(rect[0]!, rect[1]!) as [number, number];
    const [x1, y1] = viewport.convertToViewportPoint(rect[2]!, rect[3]!) as [number, number];
    const box: NormBox = [
      clamp(Math.min(x0, x1) / viewport.width), clamp(Math.min(y0, y1) / viewport.height),
      clamp(Math.max(x0, x1) / viewport.width), clamp(Math.max(y0, y1) / viewport.height),
    ];
    if (box[2] <= box[0] || box[3] <= box[1]) return [];
    const base = { id: annotation.id ?? String(index), box };
    const address = safeAddress(url);
    if (address) return [{ ...base, kind: 'outside', address }];
    if (dest) return [{ ...base, kind: 'inside', target: dest }];
    if (action && steps.has(action)) return [{ ...base, kind: 'step', step: action as 'NextPage' }];
    return [];
  });
}

const isReference = (value: unknown): value is { num: number; gen: number } => (
  typeof value === 'object' && value !== null && 'num' in value && 'gen' in value
);

/** Finds the page and the height that a link means. Null when the file names a place that it does not have. */
export async function resolveTarget(pdf: PDFDocumentProxy, target: unknown): Promise<OriginalPlace | null> {
  try {
    const place = typeof target === 'string' ? await pdf.getDestination(target) : target;
    if (!Array.isArray(place)) return null;
    const [reference, kind, ...values] = place as [unknown, { name?: string } | undefined, ...unknown[]];
    const pageIndex = isReference(reference) ? await pdf.getPageIndex(reference) : Number(reference);
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.numPages) return null;
    const top = kind?.name === 'XYZ' ? values[1] : kind?.name === 'FitH' || kind?.name === 'FitBH' ? values[0] : kind?.name === 'FitR' ? values[3] : null;
    if (typeof top !== 'number') return { pageIndex };
    const page = await pdf.getPage(pageIndex + 1);
    const viewport = page.getViewport({ scale: 1, rotation: 0 });
    const left = typeof values[0] === 'number' && kind?.name === 'XYZ' ? values[0] : 0;
    const [x, y] = viewport.convertToViewportPoint(left, top) as [number, number];
    const [across, down] = [clamp(x / viewport.width), clamp(y / viewport.height)];
    return { pageIndex, box: [across, down, across, down] };
  } catch {
    return null;
  }
}
