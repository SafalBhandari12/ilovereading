import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useKeepFocus } from '../keep-focus';
import { useLiveField } from '../live-field';
import { addGroup, deleteGroup, renameGroup, setInGroup } from '../storage/collections';
import type { Group, GroupKind } from '../storage/collections';
import { explainUnsaved, toStorageError } from '../storage/errors';
import { Dialog } from './dialog';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

const words = {
  collection: { title: texts.chooseCollections, heading: texts.collections, create: texts.newCollection, none: texts.noCollections },
  tag: { title: texts.chooseTags, heading: texts.tags, create: texts.newTag, none: texts.noTags },
};

const idsOf = (book: ShelfBook, kind: GroupKind) => (kind === 'collection' ? book.collectionIds : book.tagIds);

/** Runs one change after another and shows what went wrong. */
function useChange() {
  const [problem, setProblem] = useState<string | null>(null);
  async function run(change: () => Promise<unknown>) {
    try {
      await change();
      setProblem(null);
      return true;
    } catch (error) {
      setProblem(explainUnsaved(toStorageError(error).code, ''));
      return false;
    }
  }
  return { problem, run };
}

function CreateForm({ kind, onCreate }: { kind: GroupKind; onCreate: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await onCreate(name)) setName('');
  }
  return (
    <form className="library-create" data-unsaved={name.trim() !== ''} onSubmit={(event) => void submit(event)}>
      <input
        type="text" aria-label={words[kind].create} placeholder={words[kind].create} maxLength={60} value={name}
        onChange={(event) => setName(event.currentTarget.value)}
      />
      <button type="submit">{texts.create}</button>
    </form>
  );
}

/** Puts one or many books into collections or gives them tags. Every tick is saved at once. */
export function GroupPicker({ kind, books, groups, onClose }: {
  kind: GroupKind;
  books: readonly ShelfBook[];
  groups: readonly Group[];
  onClose: () => void;
}) {
  const { problem, run } = useChange();
  const bookIds = books.map(({ id }) => id);
  const put = (id: string, isIn: boolean) => run(() => setInGroup(kind, id, bookIds, isIn));
  return (
    <Dialog title={words[kind].title} onClose={onClose}>
      {books.length > 1 && <p className="library-muted">{texts.selected(books.length)}</p>}
      {groups.length === 0 && <p className="library-muted">{words[kind].none}</p>}
      <ul className="library-groups">
        {groups.map(({ id, name }) => {
          const count = books.filter((book) => idsOf(book, kind).includes(id)).length;
          return (
            <li key={id}>
              <label>
                <input
                  type="checkbox" checked={count === books.length}
                  ref={(element) => { if (element) element.indeterminate = count > 0 && count < books.length; }}
                  onChange={() => void put(id, count < books.length)}
                />
                <span dir="auto">{name}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <CreateForm
        kind={kind}
        onCreate={(name) => run(async () => {
          const { id } = await addGroup(kind, name);
          await setInGroup(kind, id, bookIds, true);
        })}
      />
      {problem && <p role="alert">{problem}</p>}
      <div className="library-dialog-end"><button type="button" className="primary" onClick={onClose}>{texts.done}</button></div>
    </Dialog>
  );
}

function GroupRow({ kind, group, count, run }: {
  kind: GroupKind;
  group: Group;
  count: number;
  run: (change: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<'show' | 'rename' | 'delete'>('show');
  const name = useLiveField<string>(group.name);
  async function rename(event: FormEvent) {
    event.preventDefault();
    // Without a change here, the newest name from another tab stays.
    if (!name.isChanged) setMode('show');
    else if (await run(() => renameGroup(kind, group.id, name.value))) setMode('show');
  }
  if (mode === 'rename') {
    return (
      <li>
        <form className="library-create" data-unsaved={name.isChanged} onSubmit={(event) => void rename(event)}>
          <input type="text" autoFocus aria-label={texts.name} maxLength={60} value={name.value} onChange={(event) => name.set(event.currentTarget.value)} />
          <button type="submit" className="primary">{texts.save}</button>
          <button type="button" onClick={() => setMode('show')}>{texts.cancel}</button>
          {name.isOther && <p role="status">{texts.renamedElsewhere(group.name)}</p>}
        </form>
      </li>
    );
  }
  if (mode === 'delete') {
    return (
      <li>
        <p>{texts.removeAsk(group.name, count)}</p>
        <div className="controls">
          <button type="button" autoFocus onClick={() => setMode('show')}>{texts.cancel}</button>
          <button type="button" className="primary danger" onClick={() => void run(() => deleteGroup(kind, group.id))}>{texts.remove}</button>
        </div>
      </li>
    );
  }
  return (
    <li className="library-group-row">
      <div>
        <h3 tabIndex={-1} dir="auto">{group.name}</h3>
        <p className="library-muted">{texts.count(count)}</p>
      </div>
      <button type="button" aria-label={texts.renameOf(group.name)} onClick={() => { name.begin(group.name); setMode('rename'); }}>{texts.rename}</button>
      <button type="button" className="danger" aria-label={texts.removeOf(group.name)} onClick={() => setMode('delete')}>{texts.remove}</button>
    </li>
  );
}

/** All collections and tags, to create, rename and delete them. */
export function OrganiseDialog({ books, collections, tags, onClose }: {
  books: readonly ShelfBook[];
  collections: readonly Group[];
  tags: readonly Group[];
  onClose: () => void;
}) {
  const { problem, run } = useChange();
  const content = useRef<HTMLDivElement>(null);
  useKeepFocus(content);
  return (
    <Dialog title={texts.organise} onClose={onClose}>
      <div ref={content}>
        {([['collection', collections], ['tag', tags]] as const).map(([kind, groups]) => (
          <section key={kind} aria-labelledby={`library-${kind}`}>
            <h2 id={`library-${kind}`} tabIndex={-1}>{words[kind].heading}</h2>
            {groups.length === 0 && <p className="library-muted">{words[kind].none}</p>}
            <ul className="library-groups">
              {groups.map((group) => (
                <GroupRow
                  key={group.id} kind={kind} group={group} run={run}
                  count={books.filter((book) => idsOf(book, kind).includes(group.id)).length}
                />
              ))}
            </ul>
            <CreateForm kind={kind} onCreate={(name) => run(() => addGroup(kind, name))} />
          </section>
        ))}
        {problem && <p role="alert">{problem}</p>}
      </div>
      <div className="library-dialog-end"><button type="button" onClick={onClose}>{texts.close}</button></div>
    </Dialog>
  );
}
