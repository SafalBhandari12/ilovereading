import { describe, expect, it } from 'vitest';
import { excerptsOf } from './excerpt.ts';
import { parseQuery } from './query.ts';
import { buildWordIndex, findMatches } from './word-index.ts';
import { wordKey, wordsOf } from './words.ts';

const find = (passages: string[], input: string, limit = 100) => {
  const query = parseQuery(input);
  const { total, matches } = findMatches(buildWordIndex(passages), query, limit);
  return { total, found: matches.map((match) => {
    const passage = passages[match.passage]!;
    const [excerpt] = excerptsOf(passage, query, [match]);
    return passage.slice(excerpt!.start, excerpt!.end);
  }) };
};
const found = (passages: string[], input: string) => find(passages, input).found;

describe('words', () => {
  it('gives all spellings of a word one key', () => {
    for (const word of ['Café', 'CAFE\u0301', 'cafe', 'ca\u00adfé', '\ufeffcafé']) expect(wordKey(word)).toBe('cafe');
    expect(wordKey('ﬁre')).toBe('fire');
    expect(wordKey('Straße')).toBe('strasse');
    expect(wordKey('Œuvre')).toBe('oeuvre');
    expect(wordKey('ΟΔΟΣ')).toBe(wordKey('οδός'));
    expect(wordKey('İstanbul')).toBe('istanbul');
    expect(wordKey('ﬂoat')).toBe('float');
    expect(wordKey('ſon')).toBe('son');
  });

  it('keeps marks that are letters, and drops vowel points', () => {
    expect(wordKey('किताब')).not.toBe(wordKey('कताब'));
    expect(wordKey('شَمْس')).toBe(wordKey('شمس'));
    expect(wordKey('שָׁלוֹם')).toBe(wordKey('שלום'));
  });

  it('reads half-width Japanese letters and stretched Arabic words like the usual ones', () => {
    const keys = (text: string) => wordsOf(text).map(({ key }) => key);
    expect(keys('ｶﾞﾗｽﾉﾊﾟﾝ')).toEqual(keys('ガラスノパン'));
    expect(keys('ｶﾞﾗｽﾉﾊﾟﾝ')).toHaveLength(6);
    expect(found(['黒いｶﾞﾗｽの棚'], 'ガラス')).toEqual(['ｶﾞﾗｽ']);
    expect(found(['黒いガラスの棚'], 'ｶﾞﾗｽ')).toEqual(['ガラス']);
    expect(wordKey('كـتـــاب')).toBe('كتاب');
    expect(found(['هذا كـتـــاب طويل'], 'كتاب')).toHaveLength(1);
    expect(found(['هذا كتاب طويل'], 'كـتـــاب')).toHaveLength(1);
  });

  it('points at the text as it is', () => {
    const text = '“Don’t,” said the of\u00adﬁcer — 1,000 times.';
    expect(wordsOf(text).map(({ start, end }) => text.slice(start, end))).toEqual(['Don', 't', 'said', 'the', 'of\u00adﬁcer', '1', '000', 'times']);
  });
});

describe('queries', () => {
  it('reads words and phrases with any quotes', () => {
    expect(parseQuery('red  “old House” x')).toEqual([
      { spellings: [['red']], isOpen: true },
      { spellings: [['old', 'house']], isOpen: false },
      { spellings: [['x']], isOpen: false },
    ]);
    expect(parseQuery('"old hou')).toEqual([{ spellings: [['old', 'hou']], isOpen: true }]);
  });

  it('has nothing to look for in signs', () => {
    for (const input of ['', '  ', '?!', '""', '“ ”', '—', '😀']) expect(parseQuery(input)).toEqual([]);
  });
});

describe('finding', () => {
  const passages = ['The reader was reading a red book.', 'A red-hot poker. The book fell.', 'Read it to-day, he said.', 'Nothing here.'];

  it('finds a word anywhere, and longer words that begin with it', () => {
    expect(found(passages, 'READ')).toEqual(['reader', 'reading', 'Read']);
    expect(found(passages, '"read"')).toEqual(['Read']);
    expect(found(passages, 'eader')).toEqual([]);
  });

  it('needs all words in one passage and shows the shortest stretch', () => {
    expect(found(passages, 'book red')).toEqual(['red book', 'red-hot poker. The book']);
    expect(found(passages, 'red nothing')).toEqual([]);
    expect(found(['red a b c book x red book'], 'red book')).toEqual(['red book']);
  });

  it('keeps the words of a phrase together', () => {
    expect(found(passages, '"red book"')).toEqual(['red book']);
    expect(found(passages, '“the book” fell')).toEqual(['The book fell']);
    expect(found(['one two', 'three four'], '"two three"')).toEqual([]);
  });

  it('does not mind how joined words are written', () => {
    expect(found(passages, 'today')).toEqual(['to-day']);
    expect(found(['We go today.'], 'to-day')).toEqual(['today']);
    expect(found(['an exam-ple here', 'an exam- ple here', 'an exam\u00ad\nple here', 'an exam\u00adple here'], 'example'))
      .toEqual(['exam-ple', 'exam- ple', 'exam\u00ad\nple', 'exam\u00adple']);
    expect(found(['a well-known man'], '"well known man"')).toEqual(['well-known man']);
    expect(found(['a well-known man'], '"wellknown man"')).toEqual(['well-known man']);
    expect(found(['a well-known man'], 'known')).toEqual(['known']);
    expect(found(['I don’t know', "I don't know"], 'don\'t')).toEqual(['don’t', 'don\'t']);
    expect(found(['l’homme'], 'homme')).toEqual(['homme']);
    expect(found(['1,000 men and 3.14'], '1000')).toEqual(['1,000']);
    expect(found(['1,000 men and 3.14'], '3.14')).toEqual(['3.14']);
  });

  it('counts a place once, also when two spellings lead to it', () => {
    expect(find(['to-day'], 'to').total).toBe(1);
    expect(find(['re-read'], 're-read').total).toBe(1);
  });

  it('finds text without spaces', () => {
    expect(found(['吾輩は猫である。名前はまだ無い。'], '名前')).toEqual(['名前']);
    expect(found(['吾輩は猫である。名前はまだ無い。'], '前名')).toEqual([]);
    expect(found(['ฉันอ่านหนังสือ'], 'อ่าน')).toEqual(['อ่าน']);
  });

  it('counts all matches when it returns only some', () => {
    const { total, found: some } = find(Array.from({ length: 50 }, () => 'a word and a word'), 'word', 3);
    expect(total).toBe(100);
    expect(some).toHaveLength(3);
  });

  it('agrees with a plain search in random text', () => {
    let seed = 7;
    const random = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % below; };
    const vocabulary = ['ab', 'abc', 'b', 'ba', 'cab', 'c', 'abab'];
    const texts = Array.from({ length: 300 }, () => Array.from({ length: random(30) }, () => vocabulary[random(7)]!));
    const index = buildWordIndex(texts.map((words) => words.join(' ')));
    for (const word of vocabulary) {
      const expected = texts.flatMap((words) => words.filter((each) => (word.length > 1 ? each.startsWith(word) : each === word))).length;
      expect(findMatches(index, parseQuery(word), 0).total).toBe(expected);
      for (const next of vocabulary) {
        const pairs = texts.flatMap((words) => words.filter((each, at) => each === word && words[at + 1] === next)).length;
        expect(findMatches(index, parseQuery(`"${word} ${next}"`), 0).total).toBe(pairs);
      }
    }
  });
});

describe('excerpts', () => {
  const show = (passage: string, input: string) => {
    const query = parseQuery(input);
    const { matches } = findMatches(buildWordIndex([passage]), query, 10);
    return excerptsOf(passage, query, matches).map(({ parts }) => parts.map(({ text, isMatch }) => (isMatch ? `[${text}]` : text)).join(''));
  };

  it('marks every word that was looked for', () => {
    expect(show('A red fox and a red hen.', 'fox red')).toEqual(['A [red] [fox] and a [red] hen.']);
  });

  it('cuts long text between words', () => {
    const [excerpt = ''] = show(`${'lorem ipsum '.repeat(40)}needle ${'dolor sit '.repeat(40)}`, 'needle');
    expect(excerpt).toMatch(/^…(lorem|ipsum) .*\[needle\] dolor .*(sit|dolor)…$/);
    expect(excerpt.length).toBeLessThan(200);
  });

  it('never cuts a character in half', () => {
    const [excerpt = ''] = show(`${'😀'.repeat(200)} needle ${'😀'.repeat(200)}`, 'needle');
    expect(excerpt).not.toMatch(/^…[\udc00-\udfff]|[\ud800-\udbff]…$/);
    expect(excerpt).toContain('[needle]');
  });
});
