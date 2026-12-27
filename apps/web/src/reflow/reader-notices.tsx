import type { ReactNode } from 'react';
import { readerTexts as texts } from './reader-texts';

export type Notice = {
  id: string;
  body: ReactNode;
  /** Problems are read out at once. */
  isProblem?: boolean;
  canDismiss?: boolean;
};

/**
 * Words about the book that is open. Above the original pages they have a row of their own. Over the text
 * they lie on the lower margin, because a row that comes and goes would lay the whole book out again.
 */
export function ReaderNotices({ notices, isOverText, onDismiss, children }: {
  notices: readonly Notice[];
  isOverText: boolean;
  onDismiss: (id: string) => void;
  /** What stands below them. */
  children?: ReactNode;
}) {
  if (notices.length === 0 && !children) return null;
  return (
    <div className="reader-notices" data-over-text={isOverText || undefined}>
      {notices.map(({ id, body, isProblem = false, canDismiss = true }) => (
        <div key={id} className="reader-notice" role={isProblem ? 'alert' : 'note'} data-kind={isProblem ? 'problem' : undefined}>
          {body}
          {canDismiss && <button type="button" className="reflow-link" onClick={() => onDismiss(id)}>{texts.dismiss}</button>}
        </div>
      ))}
      {children}
    </div>
  );
}
