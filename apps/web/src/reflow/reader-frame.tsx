import { useLayoutEffect } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode, RefObject } from 'react';
import { ReaderToolbar } from './reader-toolbar';

/**
 * The book gets the whole window. The rest of the app stays as it is behind it, out of sight and out of reach.
 * The shell ends this as well, because it gives the focus to another view before this part of the page hears of it.
 */
export function useWholeWindow(isShown: boolean) {
  useLayoutEffect(() => {
    if (!isShown) return;
    const { dataset } = document.documentElement;
    dataset.reading = '';
    return () => { delete dataset.reading; };
  }, [isShown]);
}

export function ReaderFrame({ ref, tone, style, children, ...data }: {
  ref?: RefObject<HTMLDivElement | null>;
  tone: string;
  style?: CSSProperties | undefined;
  children: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  'data-controls'?: 'always' | 'auto' | undefined;
  'data-bare'?: true | undefined;
  'data-panel'?: true | undefined;
  'data-mode'?: string | undefined;
}) {
  return <div ref={ref} className="reflow-reader" data-tone={tone} style={style} {...data}>{children}</div>;
}

const noTools = { mode: null, isTextReady: false, onMode: () => undefined, tools: [], panel: null, onPanel: () => undefined, bookmark: null, fullscreen: null } as const;
const noButtons = { current: {} };

/** The reader while there is no book to show yet, or none at all. */
export function ReaderState({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <ReaderFrame tone={window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}>
      <ReaderToolbar {...noTools} buttons={noButtons} title={title} onBack={onBack} />
      <div className="reader-state">{children}</div>
    </ReaderFrame>
  );
}
