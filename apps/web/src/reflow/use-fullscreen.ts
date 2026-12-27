import { useCallback, useEffect, useState } from 'react';

type State = 'off' | 'screen' | 'window';

/**
 * The whole screen for the book. Where the browser has no full screen for pages, as on an iPhone, the
 * reader already fills the window and only its controls step back. Resolves to what it became.
 */
export function useFullscreen() {
  const [state, setState] = useState<State>(() => (document.fullscreenElement ? 'screen' : 'off'));

  useEffect(() => {
    const onChange = () => setState(document.fullscreenElement ? 'screen' : 'off');
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const enter = useCallback(async (): Promise<State> => {
    try {
      // The whole page and not only the reader, or messages and dialogs outside it would not be seen.
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      return 'screen';
    } catch {
      setState('window');
      return 'window';
    }
  }, []);

  const leave = useCallback(() => {
    setState('off');
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);

  return { state, enter, leave };
}
