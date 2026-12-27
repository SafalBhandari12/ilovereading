import { useRef, useState } from 'react';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Annotation, HighlightColor } from '../storage/reading';
import type { DraftPlace } from '../storage/reading-notes';
import { focusWhenThere } from './focus-when-there';
import { NoteForm } from './note-form';
import { colorOf, kindOf, wordsOf } from './note-items';
import type { NoteItem } from './note-items';
import { NoteRow } from './note-row';
import { texts } from './texts';
import type { Undo } from './use-undo';

const pageSize = 100;

export type NoteActions = {
  onGoTo: (annotation: Annotation) => void;
  onChange: (id: string, change: { color?: HighlightColor; note?: string }) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  /** Puts a deleted entry back. Without it there is no undo. */
  onRestore?: ((annotation: Annotation) => Promise<void>) | undefined;
  chapterOf?: ((annotation: Annotation) => string | null) | undefined;
  /** Where unfinished notes are kept, for a book that is not stored. */
  drafts?: DraftPlace | undefined;
  /** Runs when a form is closed around text that is not saved. */
  onLeft?: ((isKept: boolean) => void) | undefined;
};

const reason = (error: unknown) => explainUnsaved(toStorageError(error).code, texts.thisBook);

export function NotesList({ items, label, undo, onGoTo, onChange, onRemove, onRestore, chapterOf, drafts, onLeft }: NoteActions & {
  items: readonly NoteItem[]; label: string; undo: Undo;
}) {
  const [editing, setEditing] = useState<NoteItem | null>(null);
  const [limit, setLimit] = useState(pageSize);
  const list = useRef<HTMLUListElement>(null);
  // Deleted in another tab, or outside the filter by now. The text in the form must not vanish with it.
  const isOut = editing !== null && !items.some(({ annotation }) => annotation.id === editing.annotation.id);
  const shown = isOut ? [editing, ...items] : items;

  /** The element around all lists. It stays when a list goes with its last entry. */
  const root = () => list.current?.closest('.notes');
  const editButton = (id: string) => `[data-id="${id}"] .notes-edit`;
  const remove = async (item: NoteItem, index: number, isKeyboard: boolean) => {
    const { annotation } = item;
    const neighbour = shown[index + 1] ?? shown[index - 1];
    const view = root();
    try {
      await onRemove(annotation.id);
    } catch (error) {
      undo.show(texts.notDeleted(reason(error)));
      return;
    }
    const restore = onRestore && (async () => {
      try {
        await onRestore(annotation);
        undo.show(texts.restored);
        focusWhenThere(view, [editButton(annotation.id), '.notes-focus']);
      } catch (error) {
        undo.show(texts.notRestored(reason(error)), restore);
      }
    });
    undo.show(texts.deleted[kindOf(annotation)], restore ?? null);
    // A keyboard is sent to Undo, which waits for it. A pointer goes on in the list.
    focusWhenThere(view, [isKeyboard && restore ? '.notes-undo-button' : neighbour ? editButton(neighbour.annotation.id) : '.notes-focus', '.notes-focus']);
  };

  return (
    <>
      <ul ref={list} className="notes-list" aria-label={label}>
        {shown.slice(0, limit).map((item, index) => {
          const { annotation } = item;
          const { id, bookId, locator, note } = annotation;
          const close = () => {
            setEditing(null);
            focusWhenThere(root(), [editButton(id), '.notes-focus']);
          };
          return (
            <NoteRow
              key={id} item={item} chapter={chapterOf?.(annotation) ?? null}
              onGoTo={() => onGoTo(annotation)} onEdit={() => setEditing(item)} onDelete={(isKeyboard) => void remove(item, index, isKeyboard)}
              form={editing?.annotation.id === id && (
                <NoteForm
                  quote={locator.quote.exact} words={wordsOf(annotation)} note={note} color={colorOf(annotation)}
                  draft={{ place: drafts ?? bookId, annotationId: id }} onLeft={onLeft}
                  onSave={async (_value, change) => {
                    if (change) await onChange(id, change);
                    close();
                  }}
                  onCancel={close}
                />
              ) || null}
            />
          );
        })}
      </ul>
      {shown.length > limit && <button type="button" onClick={() => setLimit(limit + pageSize)}>{texts.showMore}</button>}
    </>
  );
}
