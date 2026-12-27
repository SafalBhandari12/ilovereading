import { useState } from 'react';
import { ActionButton } from '../action-button';
import type { Locator, ReflowDocument } from '../document/model';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Correction } from '../storage/library-records';
import { passageInstead } from './apply-corrections';
import './corrections.css';
import { texts } from './texts';

/** Corrections that no longer fit, each beside the text that is there now. Nothing happens until the reader chooses. */
export function CorrectionReview({ document, unplaced, onUse, onDelete, onGoTo }: {
  /** The text as it was extracted. */
  document: ReflowDocument;
  unplaced: readonly Correction[];
  onUse: (correction: Correction, blockId: string) => Promise<unknown>;
  onDelete: (correction: Correction) => Promise<unknown>;
  onGoTo?: (locator: Locator) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  if (unplaced.length === 0) return null;
  const run = (action: Promise<unknown>) => {
    setIsBusy(true);
    setProblem(null);
    action
      .catch((error: unknown) => setProblem(texts.notChanged(explainUnsaved(toStorageError(error).code, texts.thisBook))))
      .finally(() => setIsBusy(false));
  };

  return (
    <section className="correction-review" aria-labelledby="correction-review-title">
      <h4 id="correction-review-title" tabIndex={-1}>{texts.reviewTitle}</h4>
      <p>{texts.reviewIntro(unplaced.length)}</p>
      {problem && <p role="alert">{problem}</p>}
      <ul>
        {unplaced.map((correction) => {
          const { id, text, locator } = correction;
          const instead = passageInstead(document, correction);
          const page = locator.source[0]?.pageIndex;
          return (
            <li key={id}>
              {page !== undefined && <h5>{texts.page(page + 1)}</h5>}
              <dl>
                <div><dt>{texts.before}</dt><dd dir="auto">{locator.quote.exact}</dd></div>
                <div><dt>{texts.yours}</dt><dd dir="auto">{text}</dd></div>
                <div><dt>{texts.now}</dt><dd dir="auto">{instead?.text ?? texts.nothingThere}</dd></div>
              </dl>
              <div className="correction-buttons">
                {instead && <ActionButton disabled={isBusy} onClick={() => run(onUse(correction, instead.id))}>{texts.useMine}</ActionButton>}
                <ActionButton disabled={isBusy} onClick={() => run(onDelete(correction))}>{instead ? texts.useNew : texts.delete}</ActionButton>
                {onGoTo && page !== undefined && <button type="button" onClick={() => onGoTo(locator)}>{texts.openPage}</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
