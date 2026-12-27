import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Locator, ReflowDocument } from '../document/model';
import { onAnyChange } from '../storage/changes';
import { addCorrection, changeCorrection, deleteCorrection, getCorrections, moveCorrection, undoCorrection } from '../storage/corrections';
import { getCorrectionDrafts, saveCorrectionDraft, withDraft } from '../storage/correction-drafts';
import type { CorrectionDraft } from '../storage/correction-drafts';
import { StorageError } from '../storage/errors';
import type { Correction } from '../storage/library-records';
import { applyCorrections, isStillToCome, passageLocator, passageOf } from './apply-corrections';
import { texts } from './texts';

const none: readonly Correction[] = [];
const noDrafts: readonly CorrectionDraft[] = [];

/**
 * The text of a book with the reader's corrections. `extracted` is the text as it was rebuilt from the
 * PDF. The same document comes back as long as nothing is corrected. A temporary book has none.
 */
export function useCorrections(bookId: string | null, extracted: ReflowDocument | null) {
  const [corrections, setCorrections] = useState(none);
  const [drafts, setDrafts] = useState(noDrafts);
  /** Which book they were loaded for. A form that opened before that would not know its draft. */
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;
    setCorrections(none);
    setDrafts(noDrafts);
    setProblem(null);
    if (bookId === null) return;
    const load = () => {
      getCorrections(bookId).then(
        (loaded) => {
          if (!isActive) return;
          setCorrections(loaded);
          setProblem(null);
        },
        () => { if (isActive) setProblem(texts.loadFailed); },
      );
    };
    const loadDrafts = () => getCorrectionDrafts(bookId).then((found) => { if (isActive) setDrafts(found); }, () => undefined);
    load();
    void loadDrafts().then(() => { if (isActive) setLoadedId(bookId); });
    const stop = onAnyChange((change) => {
      if (change.kind === 'corrections' && change.bookId === bookId) load();
      if (change.kind === 'correction-drafts' && change.bookId === bookId) void loadDrafts();
    });
    return () => {
      isActive = false;
      stop();
    };
  }, [bookId]);

  const corrected = useMemo(() => (extracted ? applyCorrections(extracted, corrections) : null), [extracted, corrections]);

  /** For a block of the corrected text. Changes its correction, or begins one. */
  const save = useCallback(async (blockId: string, text: string) => {
    if (bookId === null || !extracted) throw new StorageError('unavailable');
    const existing = corrected?.placed.get(blockId)?.[0];
    if (existing) {
      await changeCorrection(existing.id, text);
      return;
    }
    const locator = passageLocator(extracted, blockId);
    if (!locator) throw new StorageError('io');
    await addCorrection(bookId, locator, text);
  }, [bookId, extracted, corrected]);

  /** What a wording for a block of the corrected text is stored with. */
  const locatorOf = useCallback((blockId: string) => (
    corrected?.placed.get(blockId)?.[0]?.locator ?? (extracted && passageLocator(extracted, blockId))
  ), [extracted, corrected]);

  /** Keeps a wording that is not saved yet, or forgets it. Here it is known at once, also when it cannot be stored. */
  const keepDraft = useCallback(async (locator: Locator, content: Pick<CorrectionDraft, 'text' | 'base'> | null) => {
    if (bookId === null) return;
    const draft = content && { ...content, locator, at: Date.now() };
    setDrafts((all) => withDraft(all, locator, draft));
    await saveCorrectionDraft(bookId, locator, draft);
  }, [bookId]);

  const unfinished = useMemo(() => (extracted && corrected ? drafts.filter((draft) => !isStillToCome(extracted, draft)).map((draft) => (
    { draft, blockId: passageOf(extracted, corrected.placed, draft.locator) }
  )) : []), [extracted, corrected, drafts]);

  /** The reader looked at both and wants their wording for the passage that is there now. */
  const useHere = useCallback(async (correction: Correction, blockId: string) => {
    const locator = extracted && passageLocator(extracted, blockId);
    if (!locator) throw new StorageError('io');
    await moveCorrection(correction.id, locator);
  }, [extracted]);

  return {
    document: corrected?.document ?? null,
    placed: corrected?.placed ?? null,
    unplaced: corrected?.unplaced ?? none,
    corrections, problem, save, useHere, unfinished, keepDraft, locatorOf,
    areDraftsLoaded: loadedId === bookId,
    undo: undoCorrection,
    restore: deleteCorrection,
  };
}
