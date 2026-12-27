import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useLiveField } from '../live-field';
import { statusOf } from '../progress/progress';
import { FileProblem } from '../scenes/file-kinds';
import type { Group, GroupKind } from '../storage/collections';
import { changeDetails, cleanLine, forgetOwnCover, maxTextLength, setOwnCover, titleOf } from '../storage/details';
import type { ReadingStatus } from '../storage/library-records';
import { ownCover } from './cover-image';
import { FileButton } from './file-button';
import { GroupPicker } from './group-dialogs';
import { say, sayFailure, sayProblem } from './notice';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

export function CoverEditor({ book: { id, title, details, book } }: { book: ShelfBook }) {
  async function change(work: () => Promise<void>, done: string) {
    try {
      await work();
      say(done);
    } catch (error) {
      if (error instanceof FileProblem) sayProblem(error.message);
      else sayFailure(error, title);
    }
  }
  const isPlain = !details?.coverId;
  const isPageCover = !isPlain && !details.isOwnCover;
  return (
    <div className="library-cover-edit">
      <FileButton
        accept="image/jpeg,image/png,image/webp,image/avif" label={texts.choosePicture}
        onFiles={([file]) => { if (file) void change(async () => setOwnCover(id, await ownCover(file)), texts.coverSaved); }}
      >
        {texts.choosePicture}
      </FileButton>
      {!isPageCover && book.problem === null && (details?.isOwnCover ?? false) && (
        <button type="button" onClick={() => void change(() => forgetOwnCover(id), texts.pageCoverSoon)}>{texts.usePage}</button>
      )}
      {!isPlain && <button type="button" onClick={() => void change(() => setOwnCover(id, null), texts.coverSaved)}>{texts.plainCover}</button>}
      <p className="library-muted">{texts.coverHint}</p>
    </div>
  );
}

const shortLine = (text: string) => cleanLine(text) ?? '';

function ChangedElsewhere({ other, onTake }: { other: string; onTake: (text: string) => void }) {
  return (
    <div className="library-changed">
      <p role="status">{texts.changedElsewhere}</p>
      <button type="button" onClick={() => onTake(other)}>{texts.takeOther}</button>
    </div>
  );
}

export function DetailsForm({ book: { id, book, details, title: shown } }: { book: ShelfBook }) {
  const name = useId();
  const title = useLiveField(details?.title ?? '', shortLine);
  const author = useLiveField(details?.author ?? '', shortLine);
  const [isSaving, setIsSaving] = useState(false);
  const isChanged = title.isChanged || author.isChanged;

  async function save(event: FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    try {
      await changeDetails(id, { ...(title.isChanged && { title: title.value }), ...(author.isChanged && { author: author.value }) });
      say(texts.saved);
    } catch (error) {
      sayFailure(error, shown);
    }
    setIsSaving(false);
  }

  return (
    <section aria-labelledby={`${name}-heading`}>
      <h3 id={`${name}-heading`}>{texts.about}</h3>
      <form className="library-form" data-unsaved={isChanged} onSubmit={(event) => void save(event)}>
        <label>
          {texts.bookTitle}
          <input
            type="text" dir="auto" maxLength={maxTextLength} value={title.value} placeholder={titleOf(book, details && { ...details, title: null })}
            aria-describedby={`${name}-hint`} onChange={(event) => title.set(event.currentTarget.value)}
          />
        </label>
        {title.isOther && <ChangedElsewhere other={details?.title ?? ''} onTake={title.begin} />}
        <label>
          {texts.bookAuthor}
          <input
            type="text" dir="auto" maxLength={maxTextLength} value={author.value} placeholder={details?.foundAuthor ?? texts.unknownAuthor}
            aria-describedby={`${name}-hint`} onChange={(event) => author.set(event.currentTarget.value)}
          />
        </label>
        {author.isOther && <ChangedElsewhere other={details?.author ?? ''} onTake={author.begin} />}
        <p id={`${name}-hint`} className="library-muted">{texts.foundHint}</p>
        <button type="submit" className={isChanged ? 'primary' : undefined} disabled={!isChanged || isSaving}>{isSaving ? texts.saving : texts.save}</button>
      </form>
    </section>
  );
}

const statuses: readonly ReadingStatus[] = ['unread', 'reading', 'finished'];

export function StatusChoice({ book: { id, title, details, progress } }: { book: ShelfBook }) {
  const name = useId();
  const automatic = statusOf(null, progress.pageCount > 0 ? { pages: [[0, progress.pagesRead]], pageCount: progress.pageCount } : null);
  return (
    <section aria-labelledby={name}>
      <h3 id={name}>{texts.readingStatus}</h3>
      <select
        aria-labelledby={name} aria-describedby={`${name}-hint`} value={details?.status ?? ''}
        onChange={(event) => {
          changeDetails(id, { status: (event.currentTarget.value || null) as ReadingStatus | null }).catch((error: unknown) => sayFailure(error, title));
        }}
      >
        <option value="">{texts.statusAuto(texts.status[automatic])}</option>
        {statuses.map((status) => <option key={status} value={status}>{texts.status[status]}</option>)}
      </select>
      <p id={`${name}-hint`} className="library-muted">{texts.statusHint}</p>
    </section>
  );
}

const groupWords = {
  collection: { heading: texts.collections, none: texts.notInCollection, change: texts.changeCollections },
  tag: { heading: texts.tags, none: texts.noTagsHere, change: texts.changeTags },
};

export function GroupChips({ kind, book, groups }: { kind: GroupKind; book: ShelfBook; groups: readonly Group[] }) {
  const name = useId();
  const [isOpen, setIsOpen] = useState(false);
  const ids = kind === 'collection' ? book.collectionIds : book.tagIds;
  const own = groups.filter(({ id }) => ids.includes(id));
  const { heading, none, change } = groupWords[kind];
  return (
    <section aria-labelledby={name}>
      <h3 id={name}>{heading}</h3>
      <div className="library-own-groups">
        {own.length === 0 && <span className="library-muted">{none}</span>}
        {own.length > 0 && <ul>{own.map((group) => <li key={group.id} dir="auto">{group.name}</li>)}</ul>}
        <button type="button" aria-label={change} onClick={() => setIsOpen(true)}>{texts.change}</button>
      </div>
      {isOpen && <GroupPicker kind={kind} books={[book]} groups={groups} onClose={() => setIsOpen(false)} />}
    </section>
  );
}
