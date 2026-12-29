import { APP_NAME } from '../app-name';
import { formatBytes, plural } from '../storage/format';

export const texts = {
  title: 'Settings',
  sections: 'Sections',
  loading: 'Loading…',

  appearance: 'Appearance',
  theme: 'Theme of the app',
  themes: { system: 'Like the device', light: 'Light', dark: 'Dark' },
  themeHint: 'The paper of your books has its own colours, see “Reading”.',

  reading: 'Reading',
  readingHint: 'These apply to every book. A book can also have settings of its own, which you find under “Appearance” while you read it.',

  library: 'Library',
  libraryHint: 'Titles, covers, collections and tags are changed in the library itself.',
  toLibrary: 'Open the library',

  packs: 'Dictionary and text recognition',
  packsHint: 'Languages that work without a connection once they are saved.',

  storage: 'Storage',
  storageUsed: (used: number, quota: number) => `This app uses about ${formatBytes(used)} of the ${formatBytes(quota)} that the browser allows.`,
  storageUnknown: 'This browser does not say how much space the app uses.',
  storageParts: 'What takes the space',
  storageBooks: (count: number) => (count === 0 ? 'Your PDFs' : `Your PDFs (${plural(count, 'book')})`),
  storageRest: 'Everything else',
  storageRestHint: 'Files for offline use, prepared text, the search index, covers and notes.',
  keptYes: 'The browser keeps your books when the device runs low on space. Clearing the site data still removes them.',
  keptNo: 'The browser may remove your books when the device runs low on space. Keep your PDFs and make a backup.',
  askToKeep: 'Ask the browser to keep them',
  keptRefused: 'The browser did not agree. Some browsers only allow this for installed or often used sites.',
  index: 'Search index',
  indexHint: 'The word lists for the search can be built again at any time. Do this if a search misses something that is in a book.',
  rebuild: 'Build the search index again',
  rebuilding: 'Building the search index…',
  rebuilt: 'The search index is ready.',
  rebuildFailed: 'The search index could not be built for every book. Try again.',

  privacy: 'Privacy',
  privacyStays: 'What stays on this device',
  privacyStaysList: [
    'Your PDFs, their text, titles and covers',
    'Highlights, notes, bookmarks and corrections',
    'Your place in each book and your reading time',
    'What you search for, which is never saved at all',
  ],
  privacyAsks: 'What the app asks its server for',
  privacyAsksList: [
    'The files of the app itself. Once they are saved for offline use, only the check for a new version is left.',
    'Parts of the dictionary, only if you allow it below. A saved dictionary asks for nothing.',
  ],
  privacyHost: 'Like every website, the server that hosts the app can see the network address and the time of these requests. They never say which book you have open.',
  privacyNone: 'There is no account, no advertising and no analytics. Nobody is told how you use this app.',
  privacyShared: 'Your books are not encrypted by the app. Anybody who can use this browser can open them.',
  privacyPage: 'Read the full privacy page',

  accessibility: 'Accessibility',
  accessibilityText: 'The app follows what your device asks for. Text can be made larger under “Reading”, and with the zoom of the browser everywhere else.',
  motion: 'Less motion',
  contrast: 'More contrast',
  forced: 'Colours of the system',
  isAsked: 'Asked for by your device',
  isNotAsked: 'Not asked for',
  motionHint: 'Pages then change without turning, and scenes stand still.',
  accessibilityBook: 'As a book, the text of a PDF works with screen readers, and the arrow keys turn its pages. Pictures of pages that could not be read as text stay pictures.',

  help: 'Help',
  helpText: 'The tour shows in a few minutes what the app can do, with something to try at each step.',
  replay: 'Start the tour',
  resume: 'Go on with the tour',
  helpPage: 'Open the help page',

  diagnostics: 'Diagnostics',
  diagnosticsText: 'If something does not work, see first whether this browser has everything that the app needs.',
  checkDevice: 'Check this browser',

  about: 'About and licences',
  aboutText: `${APP_NAME} is a reader for your own PDFs that works on your device.`,
  version: (build: string) => `Version ${build}`,
  development: 'Development version',
  licencesText: 'The app is built with open-source software. These are its licences:',
  licences: {
    app: 'Libraries and fonts',
    ocr: 'Text recognition',
    dictionary: 'Dictionary',
    page: 'All credits on one page',
  },
};
