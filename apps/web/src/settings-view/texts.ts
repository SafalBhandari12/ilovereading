import { APP_NAME } from '../app-name';
import { formatBytes, plural } from '../storage/format';

export const texts = {
  title: 'Settings',
  sections: 'Sections',

  appearance: 'Appearance',
  theme: 'Theme of the app',
  themes: { system: 'Like the device', light: 'Light', dark: 'Dark' },
  themeHint: 'The paper of your books has its own colours, which you change under “Appearance” while you read.',

  library: 'Library',
  libraryHint: 'Titles, covers, collections and tags are changed in the library itself.',
  toLibrary: 'Open the library',

  offline: 'Offline use',

  storage: 'Storage',
  storageUsed: (used: number, quota: number) => `This app uses about ${formatBytes(used)} of the ${formatBytes(quota)} that the browser allows.`,
  storageUnknown: 'This browser does not say how much space the app uses.',
  storageParts: 'What takes the space',
  storageBooks: (count: number) => (count === 0 ? 'Your PDFs' : `Your PDFs (${plural(count, 'book')})`),
  storageRest: 'Everything else',
  storageRestHint: 'Files for offline use, prepared text, covers and notes.',
  keptYes: 'The browser keeps your books when the device runs low on space. Clearing the site data still removes them.',
  keptNo: 'The browser may remove your books when the device runs low on space. Keep your PDFs.',
  askToKeep: 'Ask the browser to keep them',
  keptRefused: 'The browser did not agree. Some browsers only allow this for installed or often used sites.',

  diagnostics: 'Diagnostics',
  diagnosticsText: 'If something does not work, see first whether this browser has everything that the app needs.',
  checkDevice: 'Check this browser',

  about: 'About and licences',
  aboutText: `${APP_NAME} is a reader for your own PDFs that works on your device.`,
  licencesText: 'The app is built with open-source software. These are its licences:',
  licences: {
    app: 'Libraries and fonts',
    ocr: 'Text recognition',
    dictionary: 'Dictionary',
  },
};
