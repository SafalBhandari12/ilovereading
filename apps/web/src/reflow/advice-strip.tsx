import { bookTexts } from './book-texts';

/** For advice that comes when somebody already reads the text. It stays until it is answered. */
export function AdviceStrip({ text, onOriginal, onKeep }: { text: string; onOriginal: () => void; onKeep: () => void }) {
  return (
    <>
      <p>{text}</p>
      <div className="reflow-buttons">
        <button type="button" onClick={onOriginal}>{bookTexts.showOriginal}</button>
        <button type="button" onClick={onKeep}>{bookTexts.keepText}</button>
      </div>
    </>
  );
}
