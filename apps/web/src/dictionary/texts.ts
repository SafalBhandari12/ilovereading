import { formatBytes, formatCount } from '../storage/format';
import type { LookupResult } from './lookup';
import type { Pack, PackState } from './packs';

const count = (number: number, one: string, many: string) => `${formatCount(number)} ${number === 1 ? one : many}`;

export const texts = {
  title: 'Dictionary',
  word: 'Word',
  lookUp: 'Look up',
  lookingUp: 'Looking up…',
  tryAgain: 'Try again',
  licence: 'Read the full licence',
  hint: 'Any form of a word works. Try',
  hintWords: ['ran', 'children', 'better'],
  unsupported: 'This browser could not check the dictionary files. Open the app over HTTPS in an up-to-date browser.',
  entriesOnPage: 'Entries on this page',
  entries: (number: number) => count(number, 'entry', 'entries'),
  synonyms: 'Synonyms:',
  showAll: (number: number) => `Show all ${number}`,
  showFewer: 'Show fewer',
  senses: (partOfSpeech: string, headword: string) => ` ${partOfSpeech} senses of ${headword}`,
  closestSpelling: (word: string) => `Closest spelling to “${word}”`,
  baseForm: (word: string) => `Base form of “${word}”`,
  otherUses: 'This dictionary does not explain grammar words. These entries are other uses of the same spelling.',

  define: (word: string) => `Definition of “${word}”`,
  close: 'Close',
  inDictionary: 'Open in the dictionary',
  noEntry: (word: string) => `No entry for “${word}”`,
  noEntryHint: 'The dictionary is working, but this word is not in it. Check the spelling or try a simpler form.',
  grammarWord: (word: string) => `“${word}” is a grammar word`,
  grammarWordHint: 'This dictionary covers nouns, verbs, adjectives and adverbs, so it has no entry for it.',
  noWord: 'There is no word to look up',
  noWordHint: 'Type a word with letters, such as “river”.',
  tooLong: 'Select one word',
  tooLongHint: 'The dictionary explains single words and short expressions.',
  notAvailable: 'The dictionary is not available here',
  unreachable: 'Its files are not saved in this browser and could not be downloaded. Connect to the network and try again.',
  notFound: 'Its files are missing from this copy of the app, so no word can be looked up.',
  damaged: 'The dictionary files are damaged',
  damagedHint: 'A file did not pass its integrity check, so nothing from it is shown. Connect to the internet and try again to download a new copy.',

  notHere: 'The dictionary is not on this device yet',
  askHint: (size: string) => `Save it once (${size}) and every word is looked up on this device, also without a connection.`,
  askPrivacy: 'Without it, the app asks its server for a small part of the dictionary, about 660 entries around your word. That hints at what you are reading.',
  saveAgainHint: (size: string) => `A saved file did not pass its check, so nothing from it is shown. Save the dictionary again (${size}) to repair it.`,
  saveAgainPrivacy: 'All of it is downloaded, because asking for the damaged part alone would hint at your word. Looking words up online does so each time.',
  saveAgain: (size: string) => `Save the dictionary again (${size})`,
  save: (size: string) => `Save the dictionary (${size})`,
  lookUpOnline: 'Look up online from now on',
  onlineHint: 'You can change this in the settings.',
  cannotSave: 'This browser cannot save the dictionary at this address. That needs the published version of the app at a secure (HTTPS) address.',
  saving: (done: number, total: number) => `Saving the dictionary: ${formatBytes(done)} of ${formatBytes(total)}`,
  savingShort: 'Saving the dictionary',
  stop: 'Stop',
  notSaved: (reason: string) => (
    reason === 'quota' ? 'There is not enough browser storage for the dictionary. Delete something you no longer need and try again.'
      : reason === 'unreachable' ? 'The download did not finish. What arrived is kept. Check your connection and try again.'
        : 'The dictionary could not be saved. Try again.'
  ),

  packs: {
    kind: { dictionary: 'English dictionary', recognition: 'English text recognition' } satisfies Record<Pack['kind'], string>,
    purpose: {
      dictionary: 'Explains words without a connection.',
      recognition: 'Reads the text of scanned pages.',
    } satisfies Record<Pack['kind'], string>,
    facts: ({ title, version, bytes }: Pack) => `${title}, version ${version}, ${formatBytes(bytes)}`,
    licence: 'Licence',
    onlyEnglish: 'English is the only language there is today. Others will appear here when they are ready.',
    save: 'Save on this device',
    goOn: 'Finish saving',
    check: 'Check and repair',
    remove: 'Remove',
    inOffline: 'It came with the files for offline use.',
    withOffline: 'Saved together with the whole app. See “Offline use”.',
    checking: 'Checking the saved files…',
    status: (state: PackState): string => {
      switch (state.state) {
        case 'checking': return 'Looking…';
        case 'unsupported': return 'Cannot be saved in this browser';
        case 'absent': return 'Not on this device';
        case 'partly': return 'Only partly saved';
        case 'saving': return state.isCheck ? 'Checking…' : 'Saving…';
        case 'saved': return 'On this device';
        case 'failed': return 'Could not be saved';
      }
    },
    checked: (replaced: number) => (replaced === 0 ? 'Every file was checked and none is damaged.' : `${count(replaced, 'damaged file was', 'damaged files were')} replaced.`),
    removed: 'The dictionary was removed from this device.',
  },
  online: 'Look up words online while the dictionary is not saved',
  onlineSettingHint: 'Off: the app asks before the first lookup. A saved dictionary never needs the internet.',
  settingNotSaved: 'This choice could not be saved. It holds until you close the app.',
};

/** What a screen reader hears when a lookup has ended. */
export function announcement(result: LookupResult) {
  switch (result.status) {
    case 'found': {
      const senses = result.entries.flatMap(({ groups }) => groups.flatMap((group) => group.senses));
      return `${count(senses.length, 'sense', 'senses')} under ${result.entries.map(({ headword }) => headword).join(', ')}.`;
    }
    case 'no-entry': return `${texts.noEntry(result.word)}.`;
    case 'no-word': return `${texts.noWord}.`;
    case 'pack-missing': return result.reason === 'not-saved' ? `${texts.notHere}.`
      : result.reason === 'damaged-copy' ? `${texts.damaged}.` : `${texts.notAvailable}.`;
    case 'pack-damaged': return `${texts.damaged}.`;
  }
}
