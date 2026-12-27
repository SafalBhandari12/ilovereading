import { useCallback, useEffect, useRef, useState } from 'react';
import { explainUnsaved, toStorageError } from '../storage/errors';
import { bookPreference } from '../storage/library-records';
import { readPreference, savePreference } from '../storage/preferences';
import type { OriginalSettings } from '../original/types';
import { isColour } from './paper-colours';
import {
  alignments, controlModes, defaultSettings, families, layouts, leadings, marginSizes, pageWidths, paragraphStyles, sizes, tones,
  trackings, turnSpeeds, turnStyles,
} from './settings';
import type { ReaderSettings } from './settings';

export const settingsPreference = 'reader';

/** Only what was changed is stored, so a better default still reaches everybody who never chose. */
export type SettingsChange = Partial<ReaderSettings>;
type Stored = { version: 1; settings: SettingsChange };
/** One record for each book. `settings` is null when the book follows the settings for all books. */
type StoredForBook = { version: 1; settings: SettingsChange | null; original?: OriginalSettings };

const fieldsOf = (value: unknown) => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : {});
const oneOf = (values: readonly unknown[]) => (value: unknown) => values.includes(value);
const isFlag = (value: unknown) => typeof value === 'boolean';

const checks: { [Name in keyof ReaderSettings]: (value: unknown) => boolean } = {
  size: oneOf(sizes), family: oneOf(families), leading: oneOf(leadings), tracking: oneOf(trackings), paragraphs: oneOf(paragraphStyles),
  align: oneOf(alignments), margins: oneOf(marginSizes), pageWidth: oneOf(pageWidths), tone: oneOf(tones),
  customPaper: isColour, customInk: isColour, texture: isFlag, layout: oneOf(layouts), turn: oneOf(turnStyles),
  turnSpeed: oneOf(turnSpeeds), turnSound: isFlag, controls: oneOf(controlModes),
};

/** Keeps every value that is known and drops the rest, so one bad value costs only itself. */
export function repairChange(value: unknown): SettingsChange {
  const fields = fieldsOf(value);
  return Object.fromEntries(Object.entries(checks).filter(([name, isValid]) => isValid(fields[name])).map(([name]) => [name, fields[name]]));
}

/** How the original pages are shown before the reader chooses anything. */
const firstOriginal: OriginalSettings = { layout: 'scroll', zoom: 'auto', turns: 0 };

function repairOriginal(value: unknown): OriginalSettings | undefined {
  const { layout, zoom, turns } = fieldsOf(value);
  const isZoom = zoom === 'auto' || zoom === 'width' || zoom === 'page' || (typeof zoom === 'number' && zoom >= 0.1 && zoom <= 10);
  if (!oneOf(['scroll', 'single', 'double'])(layout) || !isZoom || !oneOf([0, 1, 2, 3])(turns)) return undefined;
  return { layout, zoom, turns } as OriginalSettings;
}

export function repairForBook(value: unknown): StoredForBook {
  const { settings, original } = fieldsOf(value);
  const shown = repairOriginal(original);
  return { version: 1, settings: settings == null ? null : repairChange(settings), ...(shown && { original: shown }) };
}

/** Writes go one after the other and start from what is stored, so another tab's choices are not undone. */
let writing: Promise<unknown> = Promise.resolve();
function update(id: string, change: (stored: unknown) => unknown): Promise<void> {
  const write = writing.then(async () => savePreference(id, change(await readPreference(id))));
  writing = write.catch(() => undefined);
  return write;
}

const updateAll = (change: (settings: SettingsChange) => SettingsChange) => update(settingsPreference, (stored) => (
  { version: 1, settings: change(repairChange(fieldsOf(stored).settings)) } satisfies Stored
));
const updateBook = (bookId: string, change: (stored: StoredForBook) => StoredForBook) => update(bookPreference(bookId), (stored) => (
  // Fields of other parts of the app stay as they are.
  { ...fieldsOf(stored), ...change(repairForBook(stored)) }
));

export type SettingsControl = {
  settings: ReaderSettings;
  /** This book has settings of its own. */
  isOwn: boolean;
  /** Null for a book that is not stored, which cannot keep any. */
  onOwn: ((isOwn: boolean) => void) | null;
  onChange: (change: SettingsChange) => void;
  onReset: () => void;
  original: OriginalSettings | undefined;
  onOriginal: (original: OriginalSettings) => void;
  problem: string | null;
};

type Loaded = { all: SettingsChange; book: StoredForBook };

/** A dark device gets dark paper until the reader chooses one. */
const deviceDefaults = (): ReaderSettings => ({
  ...defaultSettings, tone: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : defaultSettings.tone,
});

/** The settings for all books with those of one book on top. Null until they are loaded, so that no book is laid out twice. */
export function useReaderSettings(bookId: string | null): SettingsControl | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [defaults] = useState(deviceDefaults);
  const current = useRef<Loaded>(null);
  current.current = loaded;

  useEffect(() => {
    let isActive = true;
    void Promise.all([
      readPreference(settingsPreference).catch(() => undefined),
      bookId === null ? undefined : readPreference(bookPreference(bookId)).catch(() => undefined),
    ]).then(([all, book]) => {
      if (isActive) setLoaded({ all: repairChange(fieldsOf(all).settings), book: repairForBook(book) });
    });
    return () => { isActive = false; };
  }, [bookId]);

  const watch = useCallback((saving: Promise<void>) => {
    saving.then(() => setProblem(null), (error: unknown) => {
      setProblem(`This setting was not saved and lasts until you close the book. ${explainUnsaved(toStorageError(error).code, '')}`.trim());
    });
  }, []);

  const change = useCallback((made: SettingsChange) => {
    const now = current.current;
    if (!now) return;
    if (bookId !== null && now.book.settings) {
      setLoaded({ ...now, book: { ...now.book, settings: { ...now.book.settings, ...made } } });
      watch(updateBook(bookId, (stored) => ({ ...stored, settings: { ...stored.settings, ...made } })));
    } else {
      setLoaded({ ...now, all: { ...now.all, ...made } });
      watch(updateAll((settings) => ({ ...settings, ...made })));
    }
  }, [bookId, watch]);

  const own = useCallback((isOwn: boolean) => {
    const now = current.current;
    if (!now || bookId === null) return;
    const settings = isOwn ? {} : null;
    setLoaded({ ...now, book: { ...now.book, settings } });
    watch(updateBook(bookId, (stored) => ({ ...stored, settings })));
  }, [bookId, watch]);

  const reset = useCallback(() => {
    const now = current.current;
    if (!now) return;
    if (bookId !== null && now.book.settings) {
      own(true);
    } else {
      setLoaded({ ...now, all: {} });
      watch(updateAll(() => ({})));
    }
  }, [bookId, own, watch]);

  const showOriginal = useCallback((original: OriginalSettings) => {
    const now = current.current;
    if (!now) return;
    const before = now.book.original ?? firstOriginal;
    // Another tab can have turned the pages while this one makes them larger.
    const made = Object.fromEntries(Object.entries(original).filter(([name, value]) => value !== before[name as keyof OriginalSettings]));
    setLoaded({ ...now, book: { ...now.book, original } });
    if (bookId !== null) watch(updateBook(bookId, (stored) => ({ ...stored, original: { ...original, ...stored.original, ...made } })));
  }, [bookId, watch]);

  if (!loaded) return null;
  return {
    settings: { ...defaults, ...loaded.all, ...loaded.book.settings },
    isOwn: loaded.book.settings !== null,
    onOwn: bookId === null ? null : own,
    onChange: change,
    onReset: reset,
    original: loaded.book.original,
    onOriginal: showOriginal,
    problem,
  };
}
