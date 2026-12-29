import type { ReactNode } from 'react';

/** Line icons drawn for this app. They are decoration, so the text beside them or an aria-label says what they mean. */
const shapes = {
  library: <path d="M5 4v16M9 4v16M13 4.6l3.9-1 4.1 15.4-3.9 1z M3 20h12" />,
  notes: <path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4" />,
  stats: <path d="M4 20h16M7 20v-6M12 20V6M17 20v-9" />,
  dictionary: <path d="M6 4h12v16H7.5A1.5 1.5 0 0 1 6 18.5zM6 18.5A1.5 1.5 0 0 1 7.5 17H18M9.5 13l2.5-6 2.5 6M10.3 11h3.4" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  add: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>,
  grid: <path d="M5 5h5v6H5zM14 5h5v6h-5zM5 15h5v4H5zM14 15h5v4h-5z" />,
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.5 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />,
  more: <path strokeWidth="2.6" d="M6 12h.01M12 12h.01M18 12h.01" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  warning: <path d="M12 4 2.8 19.5h18.4zM12 10v4.5M12 17h.01" />,
  lock: <><rect x="5.5" y="11" width="13" height="9" rx="1.5" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></>,
  folder: <path d="M3.5 6h6l2 2.5h9V19h-17z" />,
  tag: <path d="M4 4h7.5L20 12.5 12.5 20 4 11.5zM8 8h.01" />,
  drop: <path d="M12 4v11M7 10.5l5 5 5-5M4 20h16" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof shapes;

export function Icon({ name, isFilled = false }: { name: IconName; isFilled?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" data-filled={isFilled || undefined}>
      {shapes[name]}
    </svg>
  );
}
