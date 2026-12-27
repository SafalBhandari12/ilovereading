import { createContext } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Block } from '../document/model';
import type { BookFacts } from './book-facts';

export type PageSource = {
  pdf: PDFDocumentProxy;
  viewOriginal: (pageIndex: number, isLarge: boolean) => void;
};

/** Absent while measuring, when pictures only need to hold their space. */
export const SourceContext = createContext<PageSource | null>(null);

export const FactsContext = createContext<BookFacts>({ pageSizes: new Map(), startNotices: new Map(), notices: new Map(), apart: new Set() });

/** All blocks of the book, to find the text of a footnote. */
export const BlocksContext = createContext<readonly Block[]>([]);
