import type { ReactNode } from 'react';

const icon = (shape: ReactNode) => (
  <svg className="original-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    {shape}
  </svg>
);

export const icons = {
  thumbnails: icon(<><rect x="4" y="4" width="6.5" height="7" rx="1" /><rect x="13.5" y="4" width="6.5" height="7" rx="1" /><rect x="4" y="14" width="6.5" height="6" rx="1" /><rect x="13.5" y="14" width="6.5" height="6" rx="1" /></>),
  minus: icon(<path d="M6 12h12" />),
  plus: icon(<path d="M6 12h12M12 6v12" />),
  rotate: icon(<><path d="M19 12a7 7 0 1 1-2.2-5.1" /><path d="M19.5 3.5v4h-4" /></>),
  previous: icon(<path d="M14.5 6 8.5 12l6 6" />),
  next: icon(<path d="m9.5 6 6 6-6 6" />),
};
