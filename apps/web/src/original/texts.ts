/** Everything this folder says to the reader, in one place for a later translation. */
export const texts = {
  view: 'Original pages',
  tools: 'Page view',
  area: (page: number) => `Original page ${page}`,
  page: (page: number) => `Page ${page}`,
  status: (pages: readonly number[], total: number) => (
    pages.length > 1 ? `Original pages ${pages[0]} and ${pages[1]} of ${total}` : `Original page ${pages[0]} of ${total}`
  ),

  previous: 'Previous',
  next: 'Next',
  pageField: 'Page',
  ofPages: (total: number) => `of ${total}`,
  go: 'Go',
  back: (page: number) => `Back to page ${page}`,

  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoom: 'Zoom',
  zooms: { auto: 'Automatic', width: 'Fit width', page: 'Fit page' },
  percent: (zoom: number) => `${Math.round(zoom * 100)}%`,
  rotate: 'Rotate',
  layout: 'Layout',
  layouts: { scroll: 'Scroll', single: 'One page', double: 'Two pages' },
  thumbnails: 'Page previews',

  opening: 'Opening the page…',
  drawing: (page: number) => `Drawing page ${page}…`,
  failed: (page: number) => `Page ${page} could not be drawn.`,
  retry: 'Try again',
  noText: 'This page has no text that can be selected.',
  textFailed: 'The text of this page could not be read, so it cannot be selected.',

  highlight: (text: string | undefined, hasNote: boolean) => (
    hasNote
      ? text ? `Highlight with a note: ${text}` : 'Highlight with a note'
      : text ? `Highlight: ${text}` : 'Highlight'
  ),
  selectWords: 'Words are being selected. Move with the arrow keys, extend with Shift, press Enter for what to do with them, or Escape to stop.',

  linkToPage: (page: number) => `Link to page ${page}`,
  linkInside: 'Link inside this PDF',
  linkOutside: (address: string) => `Link to ${address}`,
  linkTitle: 'This link leaves the app',
  linkHint: 'It opens a website in a new tab and needs a connection.',
  mailHint: 'It opens your mail app.',
  linkOpen: 'Open link',
  cancel: 'Cancel',
  linkBroken: 'This link points to a page that is not in the PDF.',
} as const;
