import type { Tone } from './paper-colours';

export type { Tone } from './paper-colours';

export const families = ['serif', 'sans', 'easy', 'mono'] as const;
export const tones = ['light', 'sepia', 'dark', 'custom'] as const;
export const layouts = ['auto', 'one', 'two', 'scroll'] as const;
export const paragraphStyles = ['indent', 'space'] as const;
export const alignments = ['start', 'justify'] as const;
export const marginSizes = ['narrow', 'medium', 'wide'] as const;
export const pageWidths = ['narrow', 'medium', 'wide', 'full'] as const;
export const turnStyles = ['curl', 'slide', 'none'] as const;
export const turnSpeeds = ['slow', 'medium', 'fast'] as const;
export const controlModes = ['always', 'auto'] as const;

export type LayoutChoice = (typeof layouts)[number];
export type TurnStyle = (typeof turnStyles)[number];

export type ReaderSettings = {
  /** CSS pixels, so browser zoom still applies on top. */
  size: number;
  family: (typeof families)[number];
  leading: number;
  /** Added between letters, in em. */
  tracking: number;
  paragraphs: (typeof paragraphStyles)[number];
  align: (typeof alignments)[number];
  margins: (typeof marginSizes)[number];
  pageWidth: (typeof pageWidths)[number];
  tone: Tone;
  /** Used while the tone is `custom`. Always #rrggbb. */
  customPaper: string;
  customInk: string;
  texture: boolean;
  layout: LayoutChoice;
  turn: TurnStyle;
  turnSpeed: (typeof turnSpeeds)[number];
  turnSound: boolean;
  controls: (typeof controlModes)[number];
};

export const sizes = [14, 16, 18, 20, 22, 25, 28, 32, 38] as const;
export const leadings = [1.35, 1.55, 1.8, 2.1] as const;
export const trackings = [0, 0.03, 0.07] as const;

export const defaultSettings: ReaderSettings = {
  size: 18, family: 'serif', leading: 1.55, tracking: 0, paragraphs: 'indent', align: 'start', margins: 'medium', pageWidth: 'medium',
  tone: 'light', customPaper: '#e4ecdf', customInk: '#1f2a24', texture: true,
  layout: 'auto', turn: 'curl', turnSpeed: 'medium', turnSound: false, controls: 'always',
};

export type Geometry = {
  mode: 'paged' | 'scroll';
  pagesPerSpread: 1 | 2;
  pageWidth: number;
  pageHeight: number;
  /** Space above and below the book where the desk shows. */
  deskMargin: number;
  marginInline: number;
  marginTop: number;
  marginBottom: number;
  contentWidth: number;
  contentHeight: number;
  /** Height of a line of body text. A whole pixel, so lines on facing pages stay level. */
  line: number;
};

const minimumColumn = 200;
/** Room beside the book for the edges of the pages that are below the open ones. */
const deskMarginWide = 16;
const lettersPerPage = { narrow: 28, medium: 36, wide: 46, full: Infinity } as const;
const marginShares = {
  narrow: { share: 0.055, least: 14, most: 36 },
  medium: { share: 0.1, least: 20, most: 64 },
  wide: { share: 0.16, least: 30, most: 120 },
} as const;

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** A phone has no room for a desk. With a scene the book leaves some, so that the picture shows around it. */
function deskMargins(width: number, height: number, isScroll: boolean, hasScene: boolean) {
  const isSmall = width < 640 || height < 360;
  if (hasScene) {
    return {
      inline: Math.round(width * (isSmall ? 0.06 : 0.1)),
      block: isScroll ? 0 : Math.round(height * (isSmall ? 0.05 : 0.055)),
    };
  }
  const margin = isSmall || isScroll ? 0 : deskMarginWide;
  return { inline: margin, block: margin };
}

export function canShowTwoPages(stageWidth: number, size: number) {
  return stageWidth / 2 - 48 >= Math.max(minimumColumn, size * 12);
}

/** Chooses page and margin sizes from the measured reading area. */
export function bookGeometry(width: number, height: number, settings: ReaderSettings, hasScene = false): Geometry {
  const { layout, size, leading } = settings;
  const mode = layout === 'scroll' ? 'scroll' : 'paged';
  const desk = deskMargins(width, height, mode === 'scroll', hasScene);
  const stageWidth = width - desk.inline * 2;
  const stageHeight = height - desk.block * 2;
  const roomForTwo = canShowTwoPages(stageWidth, size);
  const comfortableForTwo = stageWidth > stageHeight && stageWidth / 2 - 96 >= size * 19;
  const pagesPerSpread = mode === 'paged' && ((layout === 'two' && roomForTwo) || (layout === 'auto' && comfortableForTwo)) ? 2 : 1;

  const widest = size * lettersPerPage[settings.pageWidth] + 128;
  const pageWidth = Math.floor(Math.min(stageWidth / pagesPerSpread, widest));
  const { share, least, most } = marginShares[settings.margins];
  const marginInline = Math.round(clamp(pageWidth * share, least, most));
  const marginTop = Math.round(clamp(stageHeight * 0.06, 24, 56));
  const marginBottom = Math.round(clamp(stageHeight * 0.07, 36, 60));
  const line = Math.round(size * leading);
  // Whole lines keep the bottom margin even on facing pages.
  const contentHeight = Math.max(line, Math.floor((stageHeight - marginTop - marginBottom) / line) * line);
  return {
    mode,
    pagesPerSpread,
    pageWidth,
    pageHeight: stageHeight,
    deskMargin: desk.block,
    marginInline,
    marginTop,
    marginBottom,
    contentWidth: Math.max(1, pageWidth - marginInline * 2),
    contentHeight,
    line,
  };
}

const familyStacks: Record<ReaderSettings['family'], string> = {
  serif: '"Iowan Old Style", Charter, "Palatino Linotype", Palatino, Georgia, serif',
  sans: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  easy: 'OpenDyslexic, "Atkinson Hyperlegible", "Atkinson Hyperlegible Next", Lexend, "Comic Sans MS", "Comic Sans", "Trebuchet MS", Verdana, sans-serif',
  mono: 'ui-monospace, "Cascadia Mono", Consolas, "SF Mono", Menlo, "DejaVu Sans Mono", monospace',
};

export const fontStack = (family: ReaderSettings['family']) => familyStacks[family];

/** What moves text. Paper, motion and controls are left out, so changing them does not lay the book out again. */
export const layoutKey = ({ size, family, leading, tracking, paragraphs, align, margins, pageWidth, layout }: ReaderSettings) => (
  [size, family, leading, tracking, paragraphs, align, margins, pageWidth, layout].join()
);

/** CSS variables that decide where lines break. Measuring and showing must use the same ones. */
export function typography(
  { size, family, tracking, paragraphs, align }: ReaderSettings, { line, contentWidth }: Geometry,
): Record<`--${string}`, string> {
  const isSpaced = paragraphs === 'space';
  return {
    '--reflow-size': `${size}px`,
    '--reflow-line': `${line}px`,
    '--reflow-width': `${contentWidth}px`,
    '--reflow-family': familyStacks[family],
    '--reflow-tracking': tracking === 0 ? 'normal' : `${tracking}em`,
    '--reflow-align': align,
    // Whole lines only, so that lines on facing pages stay level.
    '--reflow-paragraph': isSpaced ? `${line}px` : '0px',
    '--reflow-indent': isSpaced ? '0px' : '1.5em',
  };
}
