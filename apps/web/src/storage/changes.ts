/** What one tab tells the others after it has saved something. Never any content. */
export type Change = { kind: 'library' } | { kind: 'annotations'; bookId: string };

const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('reader-storage') : null;

export const announce = (change: Change) => channel?.postMessage(change);

/** Calls the listener for changes made in other tabs. Returns a function that stops it. */
export function onRemoteChange(listener: (change: Change) => void) {
  const receive = ({ data }: MessageEvent<Change>) => listener(data);
  channel?.addEventListener('message', receive);
  return () => channel?.removeEventListener('message', receive);
}
