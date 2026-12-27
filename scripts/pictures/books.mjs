// Books for the pictures of the landing page. The texts are in the public domain, the covers are made here.

const pride = [
  'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
  'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered as the rightful property of some one or other of their daughters.',
  '“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”',
  'Mr. Bennet replied that he had not.',
  '“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”',
  'Mr. Bennet made no answer.',
  '“Do not you want to know who has taken it?” cried his wife impatiently.',
  '“You want to tell me, and I have no objection to hearing it.”',
  'This was invitation enough.',
  '“Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week.”',
  '“What is his name?”',
  '“Bingley.”',
  '“Is he married or single?”',
  '“Oh! single, my dear, to be sure! A single man of large fortune; four or five thousand a year. What a fine thing for our girls!”',
  '“How so? how can it affect them?”',
  '“My dear Mr. Bennet,” replied his wife, “how can you be so tiresome! You must know that I am thinking of his marrying one of them.”',
  '“Is that his design in settling here?”',
  '“Design! nonsense, how can you talk so! But it is very likely that he may fall in love with one of them, and therefore you must visit him as soon as he comes.”',
  '“I see no occasion for that. You and the girls may go, or you may send them by themselves, which perhaps will be still better, for as you are as handsome as any of them, Mr. Bingley might like you the best of the party.”',
  '“My dear, you flatter me. I certainly have had my share of beauty, but I do not pretend to be anything extraordinary now. When a woman has five grown-up daughters, she ought to give over thinking of her own beauty.”',
  '“In such cases, a woman has not often much beauty to think of.”',
  '“But, my dear, you must indeed go and see Mr. Bingley when he comes into the neighbourhood.”',
  '“It is more than I engage for, I assure you.”',
  '“But consider your daughters. Only think what an establishment it would be for one of them. Sir William and Lady Lucas are determined to go, merely on that account, for in general, you know, they visit no newcomers. Indeed you must go, for it will be impossible for us to visit him if you do not.”',
];

const alice = [
  'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”',
  'So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.',
];
const moby = ['Call me Ishmael. Some years ago—never mind how long precisely—having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world.'];
const carol = ['Marley was dead: to begin with. There is no doubt whatever about that. The register of his burial was signed by the clergyman, the clerk, the undertaker, and the chief mourner.'];
const cities = ['It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief, it was the epoch of incredulity, it was the season of Light, it was the season of Darkness, it was the spring of hope, it was the winter of despair.'];

export const books = [
  { title: 'Pride and Prejudice', author: 'Jane Austen', chapter: 'Chapter 1', text: pride, cover: ['#f1e6d2', '#7a2f35', 'frame'] },
  { title: 'Moby-Dick', author: 'Herman Melville', chapter: 'Chapter 1. Loomings', text: moby, cover: ['#1f3b52', '#e9dfc8', 'waves'] },
  { title: 'Alice’s Adventures in Wonderland', author: 'Lewis Carroll', chapter: 'Chapter I. Down the Rabbit-Hole', text: alice, cover: ['#c9d8c5', '#2d4a3a', 'rings'] },
  { title: 'A Christmas Carol', author: 'Charles Dickens', chapter: 'Stave One. Marley’s Ghost', text: carol, cover: ['#5d1f27', '#eed9ae', 'frame'] },
  { title: 'A Tale of Two Cities', author: 'Charles Dickens', chapter: 'Chapter I. The Period', text: cities, cover: ['#e3ddd0', '#33424f', 'halves'] },
];

const ornaments = {
  frame: (ink) => `<rect x="26" y="26" width="368" height="543" fill="none" stroke="${ink}" stroke-width="2"/><rect x="34" y="34" width="352" height="527" fill="none" stroke="${ink}"/>`,
  waves: (ink) => Array.from({ length: 9 }, (_, row) => `<path d="M0 ${400 + row * 22}q35 -${22 - row} 70 0t70 0t70 0t70 0t70 0t70 0" fill="none" stroke="${ink}" stroke-width="2" opacity="${0.25 + row * 0.07}"/>`).join(''),
  rings: (ink) => Array.from({ length: 9 }, (_, ring) => `<circle cx="210" cy="440" r="${12 + ring * ring * 2.6}" fill="none" stroke="${ink}" stroke-width="2"/>`).join(''),
  halves: (ink) => `<rect y="380" width="210" height="215" fill="${ink}"/><rect x="210" y="380" width="210" height="215" fill="none" stroke="${ink}" stroke-width="2"/>`,
};

export function pageOf({ title, author, chapter, text, cover: [paper, ink, ornament] }) {
  return `<!doctype html><html lang="en"><head><title>${title}</title><meta name="author" content="${author}"><style>
    @page { size: 420px 595px; margin: 0 }
    body { margin: 0; font: 13px/1.5 Georgia, serif }
    .cover { position: relative; box-sizing: border-box; height: 595px; padding: 110px 50px; background: ${paper}; color: ${ink}; text-align: center; break-after: page; overflow: hidden }
    .cover svg { position: absolute; inset: 0 }
    .cover h1 { margin: 0 0 18px; font: 34px/1.15 Georgia, serif } .cover p { margin: 0; font-size: 16px; letter-spacing: .06em }
    .text { padding: 60px 50px } h2 { margin: 0 0 24px; font: 20px Georgia, serif; text-align: center } .text p { margin: 0; text-indent: 1.4em; text-align: justify }
  </style></head><body><div class="cover"><svg viewBox="0 0 420 595">${ornaments[ornament](ink)}</svg><h1>${title}</h1><p>${author}</p></div>
  <div class="text"><h2>${chapter}</h2>${text.map((paragraph) => `<p>${paragraph}</p>`).join('')}</div></body></html>`;
}
