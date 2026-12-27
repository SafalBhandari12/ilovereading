import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Locator, NormBox, ReflowDocument, SourcePage } from '../document/model';
import type { HighlightColor } from '../storage/reading';

/** One box of a highlight on an original page. Boxes with the same id belong together. */
export type OriginalHighlight = {
  id: string;
  pageIndex: number;
  box: NormBox;
  color?: HighlightColor | undefined;
  /** The highlighted words, for people who cannot see the page. The box is also fitted to them. */
  text?: string | undefined;
  hasNote?: boolean | undefined;
};

/** One box of a search hit. With its words the box is fitted to them. */
export type OriginalMark = { pageIndex: number; box: NormBox; text?: string | undefined; isCurrent?: boolean | undefined };

/** Somewhere to go. The box is brought into sight. */
export type OriginalPlace = { pageIndex: number; box?: NormBox | undefined };

export type OriginalLayout = 'scroll' | 'single' | 'double';
/** `auto` fits the width without making the type larger than comfortable. A number is the share of the real size. */
export type OriginalZoom = 'auto' | 'width' | 'page' | number;
export type OriginalSettings = {
  layout: OriginalLayout;
  zoom: OriginalZoom;
  /** Clockwise quarter turns on top of the page's own rotation. */
  turns: 0 | 1 | 2 | 3;
};

export type OriginalViewProps = {
  pdf: PDFDocumentProxy;
  /** The page being read. A change that did not come from `onPage` goes to that page. */
  pageIndex: number;
  startsLarge: boolean;
  highlights: readonly OriginalHighlight[];
  onPage: (pageIndex: number) => void;
  /** The reader did something here, so these pages must not go away by themselves. */
  onStarted: () => void;

  /** The text of the book. With it a selection also gets its exact place in the book. */
  document?: ReflowDocument | null | undefined;
  /** The stored page, whose recognized words make a scan selectable. A new function is asked again. */
  pageText?: ((pageIndex: number) => Promise<SourcePage | null | undefined>) | undefined;
  marks?: readonly OriginalMark[] | undefined;
  /** Goes to this place whenever it is another object than before. */
  place?: OriginalPlace | null | undefined;
  /**
   * Words were selected. `rect` is where they are in the window, for a menu. After Enter in a
   * selection made with the keyboard `byKeyboard` is true, and the menu should take the focus.
   */
  onSelection?: ((locator: Locator, rect: DOMRect, byKeyboard: boolean) => void) | undefined;
  /** The selection reported last is gone. */
  onSelectionEnd?: (() => void) | undefined;
  /** A highlight was clicked, tapped or opened with the keyboard. */
  onHighlight?: ((id: string, rect: DOMRect, byKeyboard: boolean) => void) | undefined;
  /** A tap or click on the pages that did nothing else. */
  onTap?: (() => void) | undefined;
  /** The page previews were opened or closed. */
  onPreviews?: ((isOpen: boolean) => void) | undefined;
  /** The pages on screen, for the reading time. Only called when they change. */
  onPagesShown?: ((pages: readonly number[]) => void) | undefined;
  /** What the view starts with. Later changes of this prop are ignored. */
  settings?: OriginalSettings | undefined;
  onSettings?: ((settings: OriginalSettings) => void) | undefined;
};
