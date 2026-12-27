import type { Chapter } from '../document/chapters';
import type { ToolName } from './reader-toolbar';

/** What the side panel shows. */
export type OpenPanel = { name: ToolName };

/** The chapter a page of the PDF is in. */
export const chapterOfPage = (chapters: readonly Chapter[], pageIndex: number) => chapters.filter((chapter) => chapter.pageIndex <= pageIndex).at(-1) ?? null;
