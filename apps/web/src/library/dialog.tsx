import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/** A modal dialog. The browser keeps the focus inside, closes it with Escape and gives the focus back. */
export function Dialog({ title, describedBy, onClose, children }: {
  title: string;
  describedBy?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected && document.activeElement === document.body) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog} className="dialog library-dialog" aria-labelledby="library-dialog-title" aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}
    >
      <div>
        <h3 id="library-dialog-title">{title}</h3>
        {children}
      </div>
    </dialog>
  );
}
