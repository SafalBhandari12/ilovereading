import { APP_NAME } from '../app-name';

/** An excerpt that was written for this tour. */
export const passage = [
  'The lantern on the quay was lit an hour before dark.',
  'Nobody had asked for it, and nobody ever said who carried the oil.',
  'When the ebb began, the boats turned on their ropes to face the town, as if they had been called.',
];

/** Entries of the Open English WordNet, word for word. The first meaning of each. */
export const definitions: Record<string, { kind: string; meaning: string }> = {
  lantern: { kind: 'noun', meaning: 'light in a transparent protective case' },
  quay: { kind: 'noun', meaning: 'wharf usually built parallel to the shoreline' },
  ebb: { kind: 'noun', meaning: 'a gradual decline (in size or strength or power or number)' },
};

export const texts = {
  inviteTitle: 'New here?',
  inviteText: 'A short tour shows what you can do with your PDFs. You can stop at any time and find it again in the settings.',
  start: 'Start the tour',
  notNow: 'Not now',

  title: `Tour of ${APP_NAME}`,
  step: (step: number, count: number) => `Step ${step} of ${count}`,
  close: 'Close the tour',
  back: 'Back',
  next: 'Next',
  finish: 'Finish',
  skip: 'Skip the tour',
  tryIt: 'Try it',

  welcome: {
    title: 'Your books stay with you',
    text: [
      'Open a PDF and read it as a real book, with text that fits your screen.',
      'Everything happens in this browser: your files, notes and searches are not sent anywhere. There is no account.',
    ],
    device: 'Your device',
    picture: 'A drawing: books, notes and searches inside the frame of your device. Nothing leads out of it.',
    parts: ['Books', 'Notes', 'Searches', 'Progress'],
  },
  offline: {
    title: 'Ready before you lose the connection',
    text: [
      'Save the app for offline use once, while you are connected. After that it opens on a plane or in the mountains.',
      'Wait until the settings say that everything is saved, before you rely on it.',
    ],
    connection: 'Connection',
    on: 'Connected',
    off: 'No connection',
    shown: 'Your book is open.',
    shownOff: 'Your book is still open.',
    link: 'Save the app for offline use',
  },
  add: {
    title: 'Add your first book',
    text: [
      'Choose a PDF from this device. The app makes its own copy and leaves your file as it is.',
      'No PDF at hand? Take one of the samples. You can delete it later.',
    ],
    choose: 'Choose PDFs',
    or: 'or a sample',
    adding: 'Adding to your library…',
    added: 'It is in your library now.',
    failed: 'That did not work. The library says why when you close the tour.',
    missing: 'The sample could not be loaded. Check the connection.',
  },
  views: {
    title: 'A book, and always the original',
    text: [
      'The book view sets the text anew: larger letters, one column, pages to turn.',
      'The original page is one tap away, for tables, formulas or when something looks wrong.',
    ],
    view: 'View',
    book: 'Book',
    original: 'Original page',
    size: 'Size of the text',
  },
  looks: {
    title: 'Make it pleasant to read',
    text: [
      'Choose paper, letters and spacing for all books or for one.',
      'A scene puts a quiet place around the page, with sound if you like.',
    ],
    paper: 'Paper',
    papers: { light: 'White', sepia: 'Warm', dark: 'Dark' },
    scene: 'Scene',
    noScene: 'None',
  },
  marks: {
    title: 'Mark what matters',
    text: [
      'Select words in a book to highlight them or to write a note.',
      'All of them wait in “Notes”, each with a way back to its place.',
    ],
    hint: 'Choose a sentence to highlight it.',
    note: 'Your note',
    notePlaceholder: 'Why did you mark it?',
    noteHint: 'This is only a try. Nothing here is saved.',
  },
  search: {
    title: 'Find it, look it up',
    text: [
      'Search in one book or in all of them, also by the first letters of a word.',
      'Select a word to read its meaning in the English dictionary. It asks before it uses the connection.',
    ],
    field: 'Search in this text',
    example: 'boats',
    found: (count: number) => (count === 1 ? '1 match' : `${count} matches`),
    lookUp: 'Look up',
    source: 'From the Open English WordNet',
  },
  progress: {
    title: 'Come back to your place',
    text: [
      'Each book opens where you stopped. Statistics show your reading time, and only you see them.',
      'Browsers can delete what a site has stored. A backup file keeps your books, notes and progress safe.',
    ],
    place: 'Place in the book',
    page: (page: number, count: number) => `Page ${page} of ${count}`,
    read: (share: number) => `${share}% read`,
    backup: 'Make a backup',
  },
};
