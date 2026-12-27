import type { Locator } from '../document/model';
import type { CorrectionDraft } from '../storage/correction-drafts';
import './corrections.css';
import { texts } from './texts';

/** A draft with the passage it belongs to. Null when that passage is no longer in the text as it was. */
export type Unfinished = { draft: CorrectionDraft; blockId: string | null };

/** What was typed into a correction and not saved, so that it is found again without knowing the passage. */
export function UnfinishedCorrections({ items, onOpen, onDelete, onGoTo }: {
  items: readonly Unfinished[];
  onOpen: (blockId: string, locator: Locator) => void;
  onDelete: (draft: CorrectionDraft) => void;
  onGoTo: (locator: Locator) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="correction-review" aria-labelledby="correction-unfinished-title">
      <h4 id="correction-unfinished-title">{texts.unfinishedTitle}</h4>
      <p>{texts.unfinishedIntro}</p>
      <ul>
        {items.map(({ draft, blockId }) => {
          const { locator, text, at } = draft;
          const page = locator.source[0]?.pageIndex;
          return (
            <li key={at}>
              {page !== undefined && <h5>{texts.page(page + 1)}</h5>}
              <p className="correction-text" dir="auto">{text}</p>
              {blockId === null && <p className="correction-hint">{texts.passageGone}</p>}
              <div className="correction-buttons">
                {blockId !== null && <button type="button" onClick={() => onOpen(blockId, locator)}>{texts.goOn}</button>}
                {page !== undefined && <button type="button" onClick={() => onGoTo(locator)}>{texts.openPage}</button>}
                <button type="button" onClick={() => onDelete(draft)}>{texts.deleteDraft}</button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
