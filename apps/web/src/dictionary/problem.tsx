import type { LookupResult } from './lookup';
import { texts } from './texts';

type Failed = Exclude<LookupResult, { status: 'found' }>;

/** A missing word, a missing dictionary and a damaged one are different things, and each says what to do. */
function describe(result: Failed) {
  switch (result.status) {
    case 'no-entry':
      return result.functionWord
        ? { title: texts.grammarWord(result.word), hint: texts.grammarWordHint, canRetry: false }
        : { title: texts.noEntry(result.word), hint: texts.noEntryHint, canRetry: false };
    case 'no-word': return { title: texts.noWord, hint: texts.noWordHint, canRetry: false };
    case 'pack-missing':
      return { title: texts.notAvailable, hint: result.reason === 'unreachable' ? texts.unreachable : texts.notFound, canRetry: true };
    case 'pack-damaged': return { title: texts.damaged, hint: texts.damagedHint, canRetry: true };
  }
}

export function Problem({ result, onRetry }: { result: Failed; onRetry: () => void }) {
  const { title, hint, canRetry } = describe(result);
  return (
    <div className="dictionary-problem">
      <h3>{title}</h3>
      <p>{hint}</p>
      {canRetry && <button type="button" onClick={onRetry}>{texts.tryAgain}</button>}
    </div>
  );
}
