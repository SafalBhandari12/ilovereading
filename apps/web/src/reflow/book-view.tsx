import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { displayName } from '../file-name';
import { onRemoteChange } from '../storage/changes';
import { useCorrections } from '../corrections/use-corrections';
import type { BookFile } from './book-file';
import { BookShell } from './book-shell';
import { PasswordForm } from './password-form';
import { ReaderState, useWholeWindow } from './reader-frame';
import { useMessage } from './reader-hooks';
import { useScene } from './reader-scene';
import { readerTexts as texts } from './reader-texts';
import { useReaderSettings } from './settings-store';
import { useAnnotations } from './use-annotations';
import { useBookPdf } from './use-book-pdf';
import { useBookText } from './use-book-text';
import { useBookTitle } from './use-book-title';
import { usePosition } from './use-position';
import { useQuietTakeOver } from './use-quiet-take-over';
import { useReadingMode } from './use-reading-mode';

/** One open book: everything that is loaded for it, and what is said until it can be shown. */
export function BookView({ file, isCurrent, onClose, onReplaced }: {
  file: BookFile;
  /** False while another view of the app is shown. */
  isCurrent: boolean;
  onClose: () => void;
  /** Another tab repaired the stored file. */
  onReplaced: () => void;
}) {
  useWholeWindow(isCurrent);
  const title = useBookTitle(file);
  const { state: opened, password, unlock, freeMemory } = useBookPdf(file);
  const pdf = opened.phase === 'open' ? opened.pdf : null;
  const textState = useBookText(file, pdf, password);
  const { text, newer, status, preparation, showNewer, reaches } = textState;
  const reading = usePosition(file);
  const marks = useAnnotations(file);
  const corrections = useCorrections(file.id, text?.document ?? null);
  const settings = useReaderSettings(file.id);
  const scene = useScene();
  const [message, say] = useMessage();
  const [isDeleted, setIsDeleted] = useState(false);

  // Another tab can delete the book, or repair its file, which makes this open one useless.
  useEffect(() => onRemoteChange(({ kind }) => {
    if (kind !== 'library') return;
    file.state().then((state) => {
      if (state === 'deleted') setIsDeleted(true);
      if (state === 'replaced') onReplaced();
    }, () => undefined);
  }), [file, onReplaced]);

  const { document } = corrections;
  const book = useMemo(() => (text && document && pdf ? { ...text, document, pdf } : null), [text, document, pdf]);
  const mode = useReadingMode({
    bookId: file.id, pdf, text: book, newer, status, hasFailed: preparation.phase === 'failed' && text === null,
    reading, reaches, onMoved: freeMemory, say,
  });
  useQuietTakeOver({
    text, newer, isReading: mode.mode === 'text', isUntouched: mode.isUntouched, pageIndex: mode.readPage, showNewer,
  });

  const isShown = mode.mode === 'original' || (mode.mode === 'text' && book !== null);

  if (isDeleted) return <Problem title={title} onBack={onClose} text={texts.deleted(displayName(file.name))} />;
  if (opened.phase === 'failed') return <Problem title={title} onBack={onClose} text={opened.message} />;
  if (opened.phase === 'locked') {
    return (
      <ReaderState title={title} onBack={onClose}>
        <PasswordForm name={displayName(file.name)} isWrong={opened.isWrong} isStored={file.id !== null} onPassword={unlock} onCancel={onClose} />
      </ReaderState>
    );
  }
  if (opened.phase === 'opening' || !pdf || !isShown || !settings || !scene.isLoaded) {
    return (
      <ReaderState title={title} onBack={onClose}>
        <p role="status">{pdf ? texts.arranging : texts.opening}</p>
        <button type="button" onClick={onClose}>{texts.cancel}</button>
      </ReaderState>
    );
  }
  return (
    <BookShell
      file={file} title={title} pdf={pdf} pdfProblem={opened.problem} book={book} isCurrent={isCurrent} textState={textState}
      mode={mode} reading={reading} marks={marks} corrections={corrections} settings={settings} scene={scene}
      message={message} say={say} onClose={onClose}
    />
  );
}

export function Problem({ title, text, onBack }: { title: string; text: string; onBack: () => void }) {
  const alert = useRef<HTMLParagraphElement>(null);
  const focus = useCallback(() => { if (document.activeElement === document.body) alert.current?.focus(); }, []);
  // The Cancel button may have held the focus until this replaced it.
  useEffect(focus, [focus]);
  return (
    <ReaderState title={title} onBack={onBack}>
      <p ref={alert} role="alert" tabIndex={-1}>{text}</p>
      <button type="button" className="primary" onClick={onBack}>{texts.toLibrary}</button>
    </ReaderState>
  );
}
