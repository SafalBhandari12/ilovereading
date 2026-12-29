import { useRef } from 'react';
import type { ReactNode } from 'react';

/** A button that opens the file picker of the browser. */
export function FileButton({ accept, multiple = false, className, label, onFiles, children }: {
  accept: string;
  multiple?: boolean;
  className?: string;
  /** Names the hidden input, which some tools show. */
  label: string;
  onFiles: (files: File[]) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()}>{children}</button>
      <input
        ref={input} type="file" hidden accept={accept} multiple={multiple} aria-label={label}
        onChange={({ currentTarget }) => {
          const files = [...currentTarget.files ?? []];
          // So that the same file can be chosen again.
          currentTarget.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

export const pdfTypes = 'application/pdf,.pdf';
