import { formatBytes, plural } from '../storage/format';
import type { FileGroup } from './this-version';
import type { Blocker, OfflineProblem } from './offline-status';

export const texts = {
  title: 'Offline use',
  intro: 'Save the app in this browser, and everything works without a connection: adding books, reading, search, text recognition and the dictionary. You can go on reading while it is saved.',
  unsupported: 'This copy of the app cannot be saved for offline use. That needs a browser with service workers and the published version at a secure (HTTPS) address. Private windows often do not allow it.',

  whatTitle: 'What is saved',
  group: { app: 'The app', recognition: 'English text recognition', dictionary: 'English dictionary', pictures: 'Pictures' } satisfies Record<FileGroup, string>,
  total: 'Together',
  bytes: formatBytes,
  free: (free: number) => `The browser has about ${formatBytes(free)} free for this site.`,

  save: 'Save for offline use',
  resume: 'Continue saving',
  saving: 'Saving…',
  pause: 'Pause',
  pausing: 'Pausing…',
  check: 'Check and repair',
  checkingButton: 'Checking…',
  repair: 'Repair saved files',
  retry: 'Try again',
  progressLabel: 'Offline download',
  checkLabel: 'Offline check',
  progress: (done: number, total: number) => `${formatBytes(done)} of ${formatBytes(total)}`,

  statusChecking: 'Checking the files saved for offline use…',
  statusSaving: 'Saving files for offline use…',
  statusRepairing: 'Checking every saved file…',
  statusPaused: (done: number, total: number) => `Paused. ${formatBytes(done)} of ${formatBytes(total)} are saved and stay saved.`,
  statusReady: 'Ready to use offline.',
  statusChecked: 'Ready to use offline. Every file was checked and none is damaged.',
  statusReplaced: (count: number) => `Ready to use offline. ${count === 1 ? 'One damaged file was' : `${count} damaged files were`} replaced.`,
  damaged: 'Some files saved for offline use are missing or damaged. Connect to the internet and repair them.',
  problem: {
    connection: 'The connection was lost. What is saved stays saved. The app goes on by itself when you are online again.',
    server: 'Not all files could be saved. The ones already saved are kept. Check your connection and try again.',
    space: 'There is not enough space in this browser. Free some space on the device or delete books, then try again.',
  } satisfies Record<OfflineProblem, string>,

  updateTitle: 'Updates',
  updateNone: 'The app looks for a new version when you are online, and saves it beside this one.',
  updateFound: 'A new version is being saved. This one goes on working.',
  updateProgressLabel: 'Update download',
  updateReady: 'Update ready. Restart the app when it suits you. Your books and notes stay as they are.',
  updateReadyDamaged: 'This version has missing or damaged files, but a new version is saved. Restart the app to use it.',
  updateFailed: {
    connection: 'A new version could not be saved completely. The app tries again later, and this version goes on working.',
    server: 'A new version could not be saved completely. The app tries again later, and this version goes on working.',
    space: 'There is a new version, but not enough space to save it. This version goes on working. Free some space to get the new one.',
  } satisfies Record<OfflineProblem, string>,
  lookNow: 'Look for an update',
  looking: 'Looking…',
  newest: 'This is the newest version.',
  lookFailed: 'The app could not look for an update. Check your connection.',
  restart: 'Restart and update',
  restarting: 'Restarting…',
  restartAnyway: 'Restart anyway',
  tabs: (count: number) => (count > 1 ? `The app is open in ${plural(count, 'tab')}. All of them restart.` : ''),
  blocked: (blockers: readonly Blocker[]) => blockers.map((blocker) => blockerTexts[blocker]).join(' '),
  restartFailed: 'The new version did not start. Close all tabs of this app and open it again.',

  installTitle: 'Install as an app',
  installWhy: 'Installed, the app has its own window and icon, and browsers are less likely to remove its data.',
  install: 'Install',
  isInstalled: 'The app is installed on this device.',
  installIos: 'In Safari, tap the Share button, then “Add to Home Screen”. The installed app has its own library, so save a backup first if you already have books here.',
  installMac: 'In Safari, open the File menu and choose “Add to Dock”. The installed app has its own library, so save a backup first if you already have books here.',
  installOther: 'Look for “Install” or “Add to home screen” in the menu of your browser. Not every browser offers it.',

  chip: {
    checking: 'Checking offline files',
    needed: 'Save for offline use',
    paused: 'Offline setup paused',
    saving: (percent: number) => `Saving for offline, ${percent}%`,
    ready: 'Works offline',
    damaged: 'Repair offline files',
    update: 'Update ready',
  },
};

const blockerTexts: Record<Blocker, string> = {
  import: 'A PDF is being added. Wait until it is finished.',
  backup: 'A backup or a restore is running. Wait until it is finished.',
  text: 'The text of a book is being prepared. It goes on after the restart.',
  writing: 'A text field has words in it that may not be saved yet.',
  temporary: 'The open book is not stored on this device. A restart closes it, and its notes are lost.',
};
