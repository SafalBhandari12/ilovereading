import type { BackupProblem } from '../storage/backup-error';
import type { ReminderDays } from '../storage/backup-history';
import type { Holdings } from '../storage/backup-library';
import { formatBytes, formatCount, plural } from '../storage/format';

const dateText = (at: number) => new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
const books = (count: number) => plural(count, 'book');
const notes = (count: number) => plural(count, 'note or highlight', 'notes and highlights');

/** What a library holds, as a part of a sentence. */
function everything({ books: bookCount, notes: noteCount, corrections, collections, tags, files, hasSettings }: Holdings) {
  const parts = [
    bookCount > 0 && books(bookCount), noteCount > 0 && notes(noteCount), corrections > 0 && plural(corrections, 'corrected passage'),
    collections > 0 && plural(collections, 'collection'), tags > 0 && plural(tags, 'tag'),
    files > 0 && plural(files, 'picture or sound of your own', 'pictures and sounds of your own'), hasSettings && 'your settings',
  ].filter((words) => words !== false);
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

export const texts = {
  title: 'Backup',
  intro: 'A backup is one file with your books, notes, collections, reading places and settings. Keep it on another device or drive. If this browser loses its data, or you move to a new device, you get everything back from it.',
  notPrivate: 'The file is not encrypted. Anybody who has it can open your books and notes.',

  neverSaved: 'You have no backup yet.',
  lastSaved: (at: number, size: number | null) => `Last backup: ${dateText(at)}${size === null ? '' : `, ${formatBytes(size)}`}.`,
  lastStarted: (at: number, size: number | null) => `Last backup: download started on ${dateText(at)}${size === null ? '' : `, ${formatBytes(size)}`}.`,

  save: 'Save a backup',
  saving: 'Saving…',
  smaller: 'Make a smaller file',
  smallerHelp: 'Leaves out the text that was prepared for reading. After a restore the app prepares it again, which can take a while for scanned books.',
  choosing: 'Choose where to save the file.',
  bookOf: (done: number, total: number) => (total === 0 ? 'Saving your settings…' : `Saving book ${formatCount(Math.min(done + 1, total))} of ${formatCount(total)}…`),
  cancel: 'Cancel',
  stopping: 'Stopping…',
  saved: (count: number, size: number) => `Backup saved with ${books(count)}, ${formatBytes(size)}.`,
  downloadStarted: (count: number, size: number) => `Download started with ${books(count)}, ${formatBytes(size)}. Check that it finishes before you rely on it. This browser does not tell the app.`,
  largeDownload: 'This browser collects the backup before it downloads it. That can fail for a very large library. Chrome and Edge on a computer write the file directly.',
  missing: (count: number) => (count === 1
    ? 'One PDF is missing or damaged on this device, so it is not in the backup. Its notes are.'
    : `${formatCount(count)} PDFs are missing or damaged on this device, so they are not in the backup. Their notes are.`),
  notRemembered: 'The backup is complete, but its date could not be saved here.',

  restoreTitle: 'Restore a backup',
  restoreIntro: 'Choose a backup file. It is checked first, and nothing changes until you confirm.',
  choose: 'Choose a backup file',
  checking: 'Checking the backup…',
  checkDone: 'The backup is complete and undamaged.',
  madeOn: 'Made on',
  made: dateText,
  booksLabel: 'Books',
  notesLabel: 'Notes and highlights',
  newValue: (total: number, added: number) => {
    if (total === 0) return 'None';
    if (total === 1) return added === 1 ? '1, new here' : '1, here already';
    if (added === total) return `${formatCount(total)}, all new here`;
    return `${formatCount(total)}, ${added === 0 ? 'all here already' : `${formatCount(added)} new here`}`;
  },
  sessionsLabel: 'Reading times',
  correctionsLabel: 'Corrected passages',
  collectionsLabel: 'Collections',
  spaceLabel: 'Space needed',
  spaceValue: (needed: number, free: number | null) => (free === null ? `About ${formatBytes(needed)}` : `About ${formatBytes(needed)} of ${formatBytes(free)} free`),
  noSpace: 'This does not fit. Free some space on the device or delete books here, then choose the file again.',
  missingHere: (count: number) => (count === 1
    ? 'The PDF of one book is not in this backup. Its notes come back, and you can add the PDF again.'
    : `The PDFs of ${formatCount(count)} books are not in this backup. Their notes come back, and you can add the PDFs again.`),
  unreadable: (count: number) => (count === 1 ? 'One entry could not be understood and is left out.' : `${formatCount(count)} entries could not be understood and are left out.`),
  leftOut: (count: number) => `${plural(count, 'scene, picture or sound', 'scenes, pictures or sounds')} of your own from the backup ${count === 1 ? 'does' : 'do'} not fit in here and will be left out. Delete some here first to keep all.`,
  noPages: 'This is a smaller backup without prepared text. The app prepares the new books after the restore.',
  showBooks: 'Show the books',
  isHere: 'Already here',
  isNew: 'New',
  noOriginal: 'PDF missing',

  modeTitle: 'What should happen?',
  merge: 'Add to this library',
  mergeHelp: 'Books and notes that are missing are added. What is here stays, and where both sides differ, you choose. The same book is never added twice.',
  replace: 'Replace this library',
  replaceHelp: 'Everything here goes, and the library becomes what it was when the backup was made.',
  conflictTitle: 'When both sides differ',
  conflictList: (kinds: string[]) => `Different here and in the backup: ${kinds.join(', ')}.`,
  conflictNotes: (count: number) => plural(count, 'note'),
  conflictDetails: (count: number) => plural(count, 'title or book detail', 'titles or book details'),
  conflictPositions: (count: number) => plural(count, 'reading place'),
  conflictCorrections: (count: number) => plural(count, 'corrected passage'),
  conflictGroups: (count: number) => plural(count, 'name of a collection or tag', 'names of collections or tags'),
  conflictSettings: 'some settings',
  newest: 'Use the newest',
  mine: 'Keep mine',
  theirs: 'Take the ones from the backup',
  restore: 'Restore',
  replaceNow: 'Replace…',
  hasChanged: 'Your library changed after this was shown, so nothing was restored. Look at it once more, then decide.',
  notNow: 'Cancel',

  confirmTitle: 'Replace this library?',
  confirmText: (here: Holdings) => `This removes ${everything(here)} from this device. Only what is in the backup stays. You cannot undo this.`,
  confirmAdvice: 'Save a backup of this library first if you may need it again.',
  confirmHow: 'I want to replace everything on this device',
  confirm: 'Replace library',
  saveFirst: 'Save a backup first',

  copying: 'Copying the books. Your library has not changed yet.',
  publishing: 'Saving your library…',
  addingText: 'Your library is restored. Adding the prepared text…',
  skipText: 'Skip',
  doneMerge: (bookCount: number, noteCount: number) => (bookCount + noteCount === 0
    ? 'Done. Everything in the backup was here already.' : `Done. Added ${books(bookCount)} and ${notes(noteCount)}.`),
  doneReplace: (bookCount: number) => `Done. Your library now has ${books(bookCount)} from the backup.`,
  textLeft: 'Some text is still prepared in the background. You can read already.',
  reloadAdvice: 'Reload the app to use the restored settings.',
  reload: 'Reload',
  interrupted: 'The last restore was cut off before it finished. Your library is as it was before.',
  keepOpen: 'Keep this tab open until it is finished.',

  reminderTitle: 'Reminder',
  reminderLabel: 'Remind me in the library when my last backup is older than',
  reminderNote: 'The reminder only shows while the app is open.',
  reminderFailed: 'This setting could not be saved. Try again.',
  reminderChoice: (days: ReminderDays) => (days === 0 ? 'Never remind me' : `${days} days`),
  due: (days: number, hasBackup: boolean) => (hasBackup ? `Your last backup is ${plural(days, 'day')} old.` : 'Your library has no backup yet.'),
  dueWhy: 'Browsers can lose data. A backup keeps your books and notes safe.',
  dueLink: 'Go to backup',
  later: 'Not now',

  historyTitle: 'Earlier backups',
  historyFull: 'Whole library',
  historyNotes: 'Notes only',
  historySaved: 'Saved',
  historyStarted: 'Download started',
  progressLabel: 'Backup progress',
  checkProgressLabel: 'Check progress',
  restoreProgressLabel: 'Restore progress',
};

const lead = { backup: 'The backup was not saved.', check: 'This backup cannot be used.', restore: 'The restore did not work. Your library is as it was before.' };
export type Step = keyof typeof lead;

const reasons: Record<BackupProblem, string | Record<Step, string>> = {
  'not-a-backup': 'This file is no backup of this app.',
  damaged: 'The file is damaged or incomplete. Try another copy of it, or download it again.',
  unsafe: 'It has content that this app never puts into a backup, so it was not opened.',
  newer: 'It was made by a newer version of this app. Update the app, then try again.',
  'too-large': {
    backup: 'There are more notes and settings than a backup can hold.', check: 'It is larger than any backup of this app can be.', restore: 'It is larger than any backup of this app can be.',
  },
  space: {
    backup: 'There is not enough space at that place. Free some space or choose another place, then try again.',
    check: 'There is not enough space on this device.',
    restore: 'There is not enough space on this device. Free some space or delete books, then try again.',
  },
  cancelled: 'Cancelled.',
  file: {
    backup: 'The browser could not write the file. Choose another place and try again.',
    check: 'The file could not be read. It may have been moved or changed. Choose it again.',
    restore: 'The file could not be read. It may have been moved or changed. Choose it again.',
  },
  busy: 'Another backup or restore is running, perhaps in another tab. Wait until it is finished.',
  changed: 'Your library changed after you confirmed, perhaps in another tab. Choose the file again and look at what would happen.',
  unavailable: 'This browser does not let the app store files here. Private browsing can cause this.',
  failed: 'Something went wrong in the browser. Try again.',
};

/** What went wrong and what to do about it. */
export function explainProblem(problem: BackupProblem, step: Step) {
  const reason = reasons[problem];
  return `${lead[step]} ${typeof reason === 'string' ? reason : reason[step]}`;
}

export const cancelledText: Record<Step, string> = {
  backup: 'Cancelled. No backup was saved.', check: 'Cancelled.', restore: 'Cancelled. Your library is as it was before.',
};
