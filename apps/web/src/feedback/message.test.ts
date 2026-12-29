import { describe, expect, it } from 'vitest';
import { addressAfterSignIn, composeMessage, issueAddress, kindFrom, longestAddress, publicForm } from './message';
import { PROJECT_PAGE } from './project';

describe('composeMessage', () => {
  it('leaves the facts out when they are not wanted or were emptied', () => {
    expect(composeMessage('idea', '  More fonts\n', null)).toBe('Kind: Idea\n\nMore fonts');
    expect(composeMessage('idea', 'More fonts', ' \n ')).toBe('Kind: Idea\n\nMore fonts');
  });

  it('keeps facts inside of their block, whatever was typed into them', () => {
    const message = composeMessage('problem', 'It stops', 'Browser: x\n```\n@somebody');
    expect(message).toContain('````text\nBrowser: x\n```\n@somebody\n````');
  });
});

describe('publicForm', () => {
  it('leads to the project only, and carries the whole message', () => {
    const { address, isFilled } = publicForm('problem', 'A & B? #1 “ß”\n+ 100%');
    const url = new URL(address);
    expect(isFilled).toBe(true);
    expect(address.startsWith(`${PROJECT_PAGE}/issues/new?`)).toBe(true);
    expect(url.searchParams.get('body')).toBe('A & B? #1 “ß”\n+ 100%');
    expect(url.searchParams.get('title')).toBe('Problem: ');
    expect(url.hash).toBe('');
  });

  it('never cuts a message that is too long for an address', () => {
    const room = longestAddress - addressAfterSignIn(issueAddress('other', '')).length;
    expect(publicForm('other', 'a'.repeat(room))).toMatchObject({ isFilled: true });
    const long = publicForm('other', 'a'.repeat(room + 1));
    expect(long).toEqual({ isFilled: false, address: issueAddress('other', null) });
    expect(new URL(long.address).searchParams.has('body')).toBe(false);
    // Letters that need several escaped bytes count as what they become.
    expect(publicForm('other', '語'.repeat(600)).isFilled).toBe(false);
  });

  it('stays below the limit of the server after a sign-in', () => {
    // Signs of three bytes, spaces, line breaks and plain words, each as long as it may be.
    for (const part of ['語', 'a ', '\n', 'word ', '    at x\n']) {
      let text = part;
      while (publicForm('other', `${text}${part}.`).isFilled) text += part;
      const { address, isFilled } = publicForm('other', `${text}.`);
      expect(isFilled).toBe(true);
      expect(`https://github.com/login?return_to=${encodeURIComponent(address)}`.length, JSON.stringify(part)).toBeLessThanOrEqual(8000);
    }
  });

  it('counts the spaces, which grow the most', () => {
    expect(publicForm('problem', 'a '.repeat(2300)).isFilled).toBe(false);
  });
});

it('reads a kind of another version as a problem', () => {
  expect([kindFrom('idea'), kindFrom('gone'), kindFrom(undefined)]).toEqual(['idea', 'problem', 'problem']);
});
