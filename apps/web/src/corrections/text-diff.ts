/** Part of two texts: [from, to) of the old one became [newFrom, newTo) of the new one. */
export type Piece = { from: number; to: number; newFrom: number; newTo: number; isSame: boolean };

const tokensOf = (text: string) => text.match(/\s+|[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu) ?? [];

/** Comparing two texts costs one cell for each pair of words. Above this, the middle counts as rewritten. */
const maxCells = 4_000_000;

/** For each pair of ends, how many tokens the rest of both has in common. */
function commonLengths(a: readonly string[], b: readonly string[]) {
  const width = b.length + 1;
  const lengths = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i * width + j] = a[i] === b[j]
        ? lengths[(i + 1) * width + j + 1]! + 1
        : Math.max(lengths[(i + 1) * width + j]!, lengths[i * width + j + 1]!);
    }
  }
  return (i: number, j: number) => lengths[i * width + j]!;
}

/** Joins neighbours of the same kind and leaves out empty ones. */
export function joinPieces(pieces: readonly Piece[]): Piece[] {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    if (piece.from === piece.to && piece.newFrom === piece.newTo) continue;
    const last = joined.at(-1);
    if (last && last.isSame === piece.isSame) joined[joined.length - 1] = { ...last, to: piece.to, newTo: piece.newTo };
    else joined.push(piece);
  }
  return joined;
}

/** What changed between two texts, word by word. The pieces cover both texts without a gap. */
export function diffWords(before: string, after: string): Piece[] {
  const [a, b] = [tokensOf(before), tokensOf(after)];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail += 1;

  const pieces: Piece[] = [];
  let [at, newAt] = [0, 0];
  const add = (oldLength: number, newLength: number, isSame: boolean) => {
    pieces.push({ from: at, to: at + oldLength, newFrom: newAt, newTo: newAt + newLength, isSame });
    at += oldLength;
    newAt += newLength;
  };
  const keep = (tokens: readonly string[]) => { for (const { length } of tokens) add(length, length, true); };

  keep(a.slice(0, head));
  const [oldMiddle, newMiddle] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
  if (oldMiddle.length * newMiddle.length > maxCells) {
    add(oldMiddle.join('').length, newMiddle.join('').length, false);
  } else {
    const common = commonLengths(oldMiddle, newMiddle);
    let [i, j] = [0, 0];
    while (i < oldMiddle.length || j < newMiddle.length) {
      const [old, next] = [oldMiddle[i], newMiddle[j]];
      if (old !== undefined && old === next) {
        add(old.length, next.length, true);
        i += 1;
        j += 1;
      } else if (next === undefined || (old !== undefined && common(i + 1, j) >= common(i, j + 1))) {
        add(old!.length, 0, false);
        i += 1;
      } else {
        add(0, next.length, false);
        j += 1;
      }
    }
  }
  keep(a.slice(a.length - tail));
  return joinPieces(pieces);
}

/** For the eye: words that changed one after the other are one change, and the spaces between them no pause in it. */
export function joinChanges(pieces: readonly Piece[], before: string): Piece[] {
  return joinPieces(pieces.map((piece, index) => {
    const isBetween = pieces[index - 1]?.isSame === false && pieces[index + 1]?.isSame === false;
    return piece.isSame && isBetween && !before.slice(piece.from, piece.to).trim() ? { ...piece, isSame: false } : piece;
  }));
}

/** A character that belongs to the one before it. */
const goesOn = (text: string, at: number) => /^[\p{M}\p{Emoji_Modifier}\u200d\udc00-\udfff]/u.test(text.slice(at, at + 2));

/** Narrows each changed word to the letters that really changed. */
export function diffLetters(before: string, after: string): Piece[] {
  return joinPieces(diffWords(before, after).flatMap((piece): Piece[] => {
    if (piece.isSame) return [piece];
    const { from, to, newFrom, newTo } = piece;
    const shorter = Math.min(to - from, newTo - newFrom);
    let head = 0;
    while (head < shorter && before[from + head] === after[newFrom + head]) head += 1;
    while (head > 0 && (goesOn(before, from + head) || goesOn(after, newFrom + head))) head -= 1;
    let tail = 0;
    while (tail < shorter - head && before[to - 1 - tail] === after[newTo - 1 - tail]) tail += 1;
    while (tail > 0 && (goesOn(before, to - tail) || goesOn(after, newTo - tail))) tail -= 1;
    return [
      { from, to: from + head, newFrom, newTo: newFrom + head, isSame: true },
      { from: from + head, to: to - tail, newFrom: newFrom + head, newTo: newTo - tail, isSame: false },
      { from: to - tail, to, newFrom: newTo - tail, newTo, isSame: true },
    ];
  }));
}
