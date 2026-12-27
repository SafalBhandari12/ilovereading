/** A line of text. Fewer broken characters than this are single signs. */
const maxStrayCharacters = 40;

/** Letters and digits, the only characters used to judge whether text is usable. */
export function countReadable(text: string): number {
  return text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}

/** Characters a broken font mapping leaves behind: replacement, private use, control and unassigned. */
function countBroken(text: string): number {
  return text.match(/\uFFFD|[\p{Co}\p{Cn}]|(?![\t\n\r])\p{Cc}|\(cid:\d+\)/gu)?.length ?? 0;
}

/**
 * Whether digital text that stays on a page after recognition makes the page unreadable. A few
 * signs without a name are noted where they stand, and no reason to give up the text around them.
 */
export function staysGarbled(texts: readonly string[]): boolean {
  const visible = (text: string) => text.match(/\S/gu)?.length ?? 0;
  const broken = texts.filter(isGarbled).reduce((sum, text) => sum + visible(text), 0);
  return broken > 0 && broken >= Math.min(maxStrayCharacters, texts.reduce((sum, text) => sum + visible(text), 0) * 0.1);
}

/** True when broken characters make up a fifth or more of the visible text. */
export function isGarbled(text: string): boolean {
  const visible = text.replace(/\(cid:\d+\)/g, '\uFFFD').match(/\S/gu)?.length ?? 0;
  return visible > 0 && countBroken(text) / visible >= 0.2;
}
