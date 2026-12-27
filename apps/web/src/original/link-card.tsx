import { useEffect, useRef } from 'react';
import { texts } from './texts';

/** Says where a link goes. Only the reader's own click on "Open link" makes a request. */
export function LinkCard({ address, onClose }: { address: string; onClose: () => void }) {
  const open = useRef<HTMLAnchorElement>(null);
  const isMail = address.startsWith('mailto:');
  useEffect(() => { open.current?.focus(); }, []);
  return (
    <div
      className="original-card" role="dialog" aria-label={texts.linkTitle}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <p><strong>{texts.linkTitle}</strong></p>
      <p className="original-address">{address}</p>
      <p>{isMail ? texts.mailHint : texts.linkHint}</p>
      <div className="original-card-buttons">
        <a ref={open} href={address} target="_blank" rel="noopener noreferrer" onClick={() => window.setTimeout(onClose)}>{texts.linkOpen}</a>
        <button type="button" onClick={onClose}>{texts.cancel}</button>
      </div>
    </div>
  );
}
