import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackupReminder } from '../backup/backup-reminder';
import { readOnce } from '../go-to';
import { detailsOf } from '../route';
import { ErrorBoundary } from '../shell/error-boundary';
import { Icon } from '../shell/icons';
import type { StorageErrorCode } from '../storage/errors';
import type { BookHealth } from '../storage/recover';
import { StorageUse } from '../storage/storage-use';
import { useStorageStart } from '../storage/use-storage-start';
import { useBackground } from './background-work';
import type { Background } from './background-work';
import { BookDetailsPage } from './book-details';
import { BookItem } from './book-item';
import { fileProblemOf, textStateOf } from './book-state';
import { ContinueShelf } from './continue-shelf';
import { DropZone } from './drop-zone';
import { EmptyLibrary } from './empty-library';
import { FileButton, pdfTypes } from './file-button';
import { booksToContinue, findBooks, isFiltered, noFilters } from './find-books';
import { GroupPicker, OrganiseDialog } from './group-dialogs';
import { addFiles, useImportQueue } from './import-queue';
import { ImportPanel } from './import-panel';
import { leaveList, returnToList, showDetails } from './list-place';
import { LowSpace } from './low-space';
import { MissedNotice } from './missed-notice';
import { PreparationSetting } from './preparation-setting';
import { RecoveryNotice } from './recovery-notice';
import { texts } from './texts';
import { Toolbar } from './toolbar';
import { refreshLibrary, useLibrary } from './use-library';
import type { Library, ShelfBook } from './use-library';
import { changeFilters, useViewSettings } from './view-settings';
import './library.css';

function useDetailsId() {
  const [id, setId] = useState(() => detailsOf(window.location.hash));
  useEffect(() => {
    const onHashChange = () => setId(detailsOf(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return id;
}

const LibrarySearch = lazy(() => import('../search/library-search'));
const TourInvite = lazy(() => import('../onboarding/tour-invite'));

let isRecoveryRead = false;

export default function LibraryView() {
  const storage = useStorageStart();
  const library = useLibrary(storage.state === 'ready');
  const detailsId = useDetailsId();
  const [isRead, setIsRead] = useState(isRecoveryRead);
  const heading = useRef<HTMLHeadingElement>(null);
  /** A notice goes with the button that was pressed in it. */
  const keepFocus = () => heading.current?.focus();

  // The list was scrolled somewhere else.
  useEffect(() => {
    if (!detailsId) return;
    showDetails(detailsId);
    window.scrollTo(0, 0);
  }, [detailsId]);

  if (storage.state === 'failed') return <NoStorage code={storage.code} />;
  if (detailsId && library.state === 'ready') return <BookDetailsPage key={detailsId} id={detailsId} library={library} />;
  return (
    <div className="library">
      <DropZone />
      <header className="library-head">
        <h2 ref={heading} tabIndex={-1}>{texts.title}</h2>
        {library.state === 'ready' && library.books.length > 0 && (
          <>
            <p className="library-muted">{texts.count(library.books.length)}</p>
            <FileButton accept={pdfTypes} multiple className="primary" label={texts.add} onFiles={addFiles}><Icon name="add" />{texts.add}</FileButton>
          </>
        )}
      </header>
      {storage.state === 'ready' && !isRead && (
        <RecoveryNotice recovery={storage.recovery} onDismiss={() => { isRecoveryRead = true; setIsRead(true); keepFocus(); }} />
      )}
      {storage.state === 'ready' && <MissedNotice recovery={storage.recovery} onDone={keepFocus} />}
      {library.state === 'ready' && library.books.length > 0 && <BackupReminder />}
      {/* Outside of what changes with the first book, because an open tour is part of it. */}
      <Suspense fallback={null}><TourInvite /></Suspense>
      <ImportPanel />
      {library.state === 'loading' && <p role="status" className="library-muted">{texts.loading}</p>}
      {library.state === 'failed' && (
        <div className="library-empty" role="alert">
          <p>{texts.loadFailed}</p>
          <button type="button" className="primary" onClick={() => void refreshLibrary()}>{texts.tryAgain}</button>
        </div>
      )}
      {library.state === 'ready' && <Shelves library={library} onNoPlace={keepFocus} />}
    </div>
  );
}

function NoStorage({ code }: { code: StorageErrorCode }) {
  return (
    <div className="library">
      <header className="library-head"><h2 tabIndex={-1}>{texts.title}</h2></header>
      <div className="library-empty">
        <Icon name="warning" />
        <p role="alert">{texts.noStorage(code)}</p>
        <p>{texts.noStorageHint}</p>
        <FileButton accept={pdfTypes} className="primary" label={texts.readOnce} onFiles={([file]) => { if (file) readOnce(file); }}>{texts.readOnce}</FileButton>
      </div>
    </div>
  );
}

type ReadyLibrary = Extract<Library, { state: 'ready' }>;

/** What a card says about its file or its text. A book that is ready needs no words. */
function noteOf({ book, title }: ShelfBook, health: BookHealth | undefined, background: Background) {
  const problem = fileProblemOf(book, health);
  if (problem) return { note: problem, isProblem: true };
  const { kind, words } = textStateOf(book, title, background);
  if (kind === 'locked') return { note: texts.lockedShort, isProblem: false };
  if (kind === 'working') return { note: words, isProblem: false };
  if (kind === 'failed') return { note: texts.text.failedShort, isProblem: true };
  return { note: kind === 'waiting' ? texts.text.waitingShort : null, isProblem: false };
}

/** `onNoPlace` takes the focus when the way back leads to a book that is not in the list. */
function Shelves({ library, onNoPlace }: { library: ReadyLibrary; onNoPlace: () => void }) {
  const { books, collections, tags, health } = library;
  const { items } = useImportQueue();
  const settings = useViewSettings();
  const background = useBackground();
  const [selection, setSelection] = useState<ReadonlySet<string> | null>(null);
  const [dialog, setDialog] = useState<'organise' | 'collection' | 'tag' | null>(null);
  // Typing stays quick while a long list is drawn again.
  const filters = useDeferredValue(settings?.filters ?? noFilters);
  const order = settings?.order ?? 'recent';
  const found = useMemo(() => findBooks(books, filters, order), [books, filters, order]);
  const toContinue = useMemo(() => booksToContinue(books, 3), [books]);
  const selectButton = useRef<HTMLButtonElement>(null);
  const [toggle] = useState(() => (id: string) => setSelection((selected) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    return next;
  }));

  // A group that was deleted, perhaps in another tab, can no longer be a filter.
  const { collectionId, tagId } = settings?.filters ?? noFilters;
  useEffect(() => {
    if (collectionId && !collections.some(({ id }) => id === collectionId)) changeFilters({ collectionId: null });
    if (tagId && !tags.some(({ id }) => id === tagId)) changeFilters({ tagId: null });
  }, [collectionId, tagId, collections, tags]);

  const shown = useRef(found);
  shown.current = found;
  useLayoutEffect(() => () => leaveList(shown.current.map(({ id }) => id)), []);
  const isShown = settings !== null;
  useEffect(() => { if (isShown) returnToList(onNoPlace); }, [isShown]);

  if (!settings) return null;
  if (books.length === 0) return <>{!items.some(({ state }) => state.step === 'waiting' || state.step === 'working') && <EmptyLibrary />}<LibraryFoot count={0} /></>;
  const isNarrowed = isFiltered(filters);
  const isSearchingInside = filters.query.trim().length > 1 && !selection;
  const selected = books.filter(({ id }) => selection?.has(id));
  return (
    <>
      <LowSpace bookCount={books.length} />
      {!isNarrowed && !selection && toContinue.length > 0 && <ContinueShelf books={toContinue} />}
      <section className="library-all" aria-labelledby="library-all">
        <h2 id="library-all" className={toContinue.length > 0 && !isNarrowed ? undefined : 'visually-hidden'}>{texts.allBooks}</h2>
        <Toolbar settings={settings} collections={collections} tags={tags} onOrganise={() => setDialog('organise')} onSelect={() => setSelection(new Set())} selectButton={selectButton} />
        <p role="status" className={isNarrowed ? 'library-muted' : 'visually-hidden'}>{isNarrowed && texts.found(found.length, books.length)}</p>
        {found.length === 0 && isSearchingInside && (
          <p className="library-none">{texts.nothingFoundOutside} <button type="button" onClick={() => changeFilters(noFilters)}>{texts.showAll}</button></p>
        )}
        {found.length === 0 && !isSearchingInside && (
          <div className="library-empty">
            <h3>{texts.nothingFound}</h3>
            <p>{texts.nothingFoundText}</p>
            <button type="button" onClick={() => changeFilters(noFilters)}>{texts.showAll}</button>
          </div>
        )}
        <ul className="library-books" data-view={settings.view} aria-label={texts.allBooks}>
          {found.map((book) => (
            <BookItem
              key={book.id} book={book} view={settings.view} {...noteOf(book, health.get(book.id), background)}
              isSelected={selection && selection.has(book.id)} onSelect={toggle}
            />
          ))}
        </ul>
      </section>
      {isSearchingInside && (
        <section className="library-inside" aria-labelledby="library-inside">
          <h2 id="library-inside">{texts.insideBooks}</h2>
          <ErrorBoundary>
            <Suspense fallback={<p className="library-muted">{texts.searchingInside}</p>}><LibrarySearch query={filters.query} /></Suspense>
          </ErrorBoundary>
        </section>
      )}
      <LibraryFoot count={books.length} />
      {selection && (
        <div className="library-selection" role="group" aria-label={texts.select}>
          <p role="status">{texts.selected(selected.length)}</p>
          <button type="button" onClick={() => setSelection(new Set(found.map(({ id }) => id)))}>{texts.selectAll}</button>
          <button type="button" disabled={selected.length === 0} onClick={() => setDialog('collection')}><Icon name="folder" />{texts.addTo}</button>
          <button type="button" disabled={selected.length === 0} onClick={() => setDialog('tag')}><Icon name="tag" />{texts.addTag}</button>
          <button
            type="button" className="primary"
            onClick={() => {
              setSelection(null);
              // This bar goes. The list stays where it was scrolled to.
              selectButton.current?.focus({ preventScroll: true });
            }}
          >
            {texts.done}
          </button>
        </div>
      )}
      {dialog === 'organise' && <OrganiseDialog books={books} collections={collections} tags={tags} onClose={() => setDialog(null)} />}
      {(dialog === 'collection' || dialog === 'tag') && (
        <GroupPicker kind={dialog} books={selected} groups={dialog === 'collection' ? collections : tags} onClose={() => setDialog(null)} />
      )}
    </>
  );
}

function LibraryFoot({ count }: { count: number }) {
  return (
    <footer className="library-foot">
      <StorageUse revision={count} />
      <PreparationSetting />
    </footer>
  );
}
