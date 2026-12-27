/** Drawn for this app. Strokes follow the text colour, and the label is always beside the icon or on its button. */
const paths = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  contents: 'M8.5 6.5H20M8.5 12H20M8.5 17.5H20M4 6.5h.01M4 12h.01M4 17.5h.01',
  highlights: 'M4.5 20h15M8 12.5l8-8 3.5 3.5-8 8H8zM8 16l-2.5 1.5',
  appearance: 'M3 18.5L7.75 6l4.75 12.5M4.7 14.5h6.1M20.5 18.5v-6.2M20.5 15.4a2.9 3.1 0 1 1-5.8 0a2.9 3.1 0 0 1 5.8 0z',
  about: 'M12 4a8 8 0 1 1 0 16a8 8 0 0 1 0-16zM12 11.2V16M12 8.2h.01',
  fullscreen: 'M9 4.5H4.5V9M15 4.5h4.5V9M9 19.5H4.5V15M15 19.5h4.5V15',
  window: 'M4.5 9H9V4.5M19.5 9H15V4.5M4.5 15H9v4.5M19.5 15H15v4.5',
  close: 'M6 6l12 12M18 6L6 18',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="reader-icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
