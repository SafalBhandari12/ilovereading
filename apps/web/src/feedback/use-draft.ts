import { useCallback, useEffect, useRef, useState } from 'react';
import { onRemoteChange } from '../storage/changes';
import { getFeedbackDraft, isSameDraft, saveFeedbackDraft } from '../storage/drafts';
import type { DraftContent } from '../storage/drafts';
import { kindFrom } from './message';
import type { FeedbackKind } from './message';

export type Draft = { kind: FeedbackKind; text: string; diagnostics: string | null };
export type DraftState =
  | 'loading' | 'unread' | 'idle' | 'saved' | 'failed' | 'deleted' | 'not-deleted'
  /** Another tab changed or deleted the draft, and this one shows the same. */
  | 'followed' | 'gone'
  /** The same, but this tab has text of its own. That is not saved before the reader has decided. */
  | 'changed-elsewhere' | 'deleted-elsewhere';

const noDraft: Draft = { kind: 'problem', text: '', diagnostics: null };
const typingPauseMs = 400;

/** One step after the other, also when the form was closed and opened again meanwhile. */
let lastStep: Promise<void> = Promise.resolve();
function inOrder(step: () => Promise<void>): Promise<void> {
  lastStep = lastStep.then(step);
  return lastStep;
}

/** Text that could not be stored when the form was closed. The next one goes on with it. */
let left: { draft: Draft; seen: DraftContent | null } | null = null;

/**
 * Keeps what is typed on the device. `saved` is only said once the draft is stored, and as long as it is. All tabs
 * share one draft: each shows what another one stores, and none replaces or brings back what it has not seen.
 */
export function useDraft() {
  const [draft, setDraft] = useState(noDraft);
  const [state, setState] = useState<DraftState>('loading');
  const latest = useRef(noDraft);
  const unsaved = useRef<Draft | null>(null);
  const timer = useRef<number | undefined>(undefined);
  /** The stored draft, as far as this tab knows. */
  const seen = useRef<DraftContent | null>(null);
  /** What another tab has made of it, while the reader has to decide. */
  const other = useRef<{ stored: DraftContent | null } | null>(null);

  const show = useCallback((stored: DraftContent | null, next: DraftState) => {
    window.clearTimeout(timer.current);
    seen.current = stored;
    other.current = null;
    unsaved.current = null;
    latest.current = stored ? { ...stored, kind: kindFrom(stored.kind) } : noDraft;
    setDraft(latest.current);
    setState(next);
  }, []);

  /** Another tab has stored something else. */
  const meet = useCallback((stored: DraftContent | null) => {
    if (!unsaved.current) return show(stored, stored ? 'followed' : 'gone');
    other.current = { stored };
    setState(stored ? 'changed-elsewhere' : 'deleted-elsewhere');
  }, [show]);

  const saveNow = useCallback(() => {
    window.clearTimeout(timer.current);
    return inOrder(async () => {
      const next = unsaved.current;
      if (!next || other.current) return;
      try {
        const { isDone, stored } = await saveFeedbackDraft(next, seen.current);
        if (!isDone) return meet(stored);
        seen.current = next;
        // Something newer may have been typed meanwhile. Its own save will tell.
        if (unsaved.current !== next) return;
        unsaved.current = null;
        setState('saved');
      } catch {
        setState('failed');
      }
    });
  }, [meet]);

  const look = useCallback(() => inOrder(async () => {
    try {
      const stored = await getFeedbackDraft();
      if (!isSameDraft(stored, seen.current)) return meet(stored);
      if (!other.current) return;
      // The other tab went back to what this one knows.
      other.current = null;
      setState('idle');
      void saveNow();
    } catch {
      setState((now) => (now === 'saved' ? 'idle' : now));
    }
  }), [meet, saveNow]);

  useEffect(() => {
    let isActive = true;
    void inOrder(async () => {
      const found = await getFeedbackDraft().then((stored) => ({ stored }), () => null);
      if (!isActive) return;
      show(found?.stored ?? null, found ? 'idle' : 'unread');
      if (!left) return;
      seen.current = left.seen;
      latest.current = left.draft;
      unsaved.current = left.draft;
      left = null;
      setDraft(latest.current);
      void saveNow();
    });
    const onVisibility = () => { void (document.visibilityState === 'hidden' ? saveNow() : look()); };
    document.addEventListener('visibilitychange', onVisibility);
    const stopListening = onRemoteChange(({ kind }) => { if (kind === 'feedback-draft') void look(); });
    return () => {
      isActive = false;
      document.removeEventListener('visibilitychange', onVisibility);
      stopListening();
      void saveNow();
      void inOrder(async () => { if (unsaved.current) left = { draft: unsaved.current, seen: seen.current }; });
    };
  }, [look, saveNow, show]);

  const change = useCallback((part: Partial<Draft>) => {
    latest.current = { ...latest.current, ...part };
    unsaved.current = latest.current;
    setDraft(latest.current);
    if (other.current) return;
    setState('idle');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveNow(), typingPauseMs);
  }, [saveNow]);

  const remove = useCallback(() => {
    window.clearTimeout(timer.current);
    return inOrder(async () => {
      try {
        const { isDone, stored } = await saveFeedbackDraft(null, seen.current);
        // What another tab has written since is shown first, and not deleted unseen.
        show(stored, isDone ? 'deleted' : 'followed');
      } catch {
        setState('not-deleted');
      }
    });
  }, [show]);

  /** The text of this tab replaces what the other one has stored. */
  const keepOwn = useCallback(() => {
    if (!other.current) return;
    seen.current = other.current.stored;
    other.current = null;
    setState('idle');
    void saveNow();
  }, [saveNow]);

  const takeOther = useCallback(() => { if (other.current) show(other.current.stored, 'followed'); }, [show]);

  return { draft, state, change, remove, keepOwn, takeOther };
}
