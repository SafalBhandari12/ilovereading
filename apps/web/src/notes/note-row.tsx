import { useState } from 'react';
import type { ReactNode } from 'react';
import type { NoteItem, NoteKind } from './note-items';
import { colorOf, kindOf, pageOf, shorten, wordsOf } from './note-items';
import { texts } from './texts';

const longQuote = 320;

const shapes: Record<NoteKind | 'missing', ReactNode> = {
  highlight: <path d="m9 11 7-7 4 4-7 7-5 1zM4 20h10" />,
  note: <path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8.5 8.5h7M8.5 12h4" />,
  bookmark: <path d="M7 4h10v16l-5-4-5 4z" />,
  missing: <path d="M12 4 3 19.5h18zM12 10v4.5M12 17v.2" />,
};

function Icon({ shape }: { shape: NoteKind | 'missing' }) {
  return (
    <svg className="notes-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      {shapes[shape]}
    </svg>
  );
}

export function NoteRow({ item: { annotation, state }, chapter, form, onGoTo, onEdit, onDelete }: {
  item: NoteItem;
  chapter: string | null;
  /** Shown instead of the note and the buttons while it is edited. */
  form: ReactNode | null;
  onGoTo: () => void;
  onEdit: () => void;
  onDelete: (isKeyboard: boolean) => void;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const kind = kindOf(annotation);
  const color = colorOf(annotation);
  const page = pageOf(annotation);
  const quote = wordsOf(annotation);
  const isLong = quote.length > longQuote;
  // Tells the buttons of one entry from those of all others.
  const entry = `${texts.kinds[kind]}, ${page === null ? texts.noPlace : texts.page(page)}${quote ? `, ${wordsOf(annotation, 40)}` : ''}`;
  const isMissing = state === 'unresolved';

  return (
    <li className="notes-row" data-id={annotation.id}>
      <p className="notes-facts">
        <span><Icon shape={kind} />{texts.kinds[kind]}</span>
        {color && <span><span className="notes-swatch" data-color={color} aria-hidden="true" />{texts.colors[color]}</span>}
        <span>{page === null ? texts.noPlace : chapter ? texts.placeInChapter(chapter, page) : texts.page(page)}</span>
      </p>
      {isMissing && (
        <div className="notes-missing">
          <p><Icon shape="missing" /><strong>{texts.missing}</strong></p>
          <p>{texts.missingWhy}</p>
        </div>
      )}
      {form ?? (
        <>
          <blockquote data-color={color ?? undefined} dir="auto">
            {quote ? (isLong && !isWhole ? shorten(quote, longQuote) : quote) : <em>{texts.noWords}</em>}
          </blockquote>
          {isLong && <button type="button" className="notes-more" aria-expanded={isWhole} onClick={() => setIsWhole(!isWhole)}>{isWhole ? texts.lessQuote : texts.wholeQuote}</button>}
          {annotation.note && <p className="notes-text" dir="auto">{annotation.note}</p>}
          <div className="notes-buttons">
            {page !== null && <button type="button" aria-label={texts.about(isMissing ? texts.goToOriginal : texts.goTo, entry)} onClick={onGoTo}>{isMissing ? texts.goToOriginal : texts.goTo}</button>}
            <button type="button" className="notes-edit" aria-label={texts.about(annotation.note ? texts.edit : kind === 'highlight' ? texts.edit : texts.addNote, entry)} onClick={onEdit}>
              {annotation.note || kind === 'highlight' ? texts.edit : texts.addNote}
            </button>
            <button type="button" className="notes-delete" aria-label={texts.about(texts.delete, entry)} onClick={(event) => onDelete(event.detail === 0)}>{texts.delete}</button>
          </div>
        </>
      )}
    </li>
  );
}
