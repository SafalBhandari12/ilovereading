import { PROJECT_PAGE } from './project';
import { texts } from './texts';

export const feedbackKinds = ['problem', 'idea', 'other'] as const;
export type FeedbackKind = (typeof feedbackKinds)[number];

export const kindFrom = (value: unknown): FeedbackKind => feedbackKinds.find((kind) => kind === value) ?? 'problem';

/**
 * GitHub refuses addresses of more than about 8,000 characters. Somebody who has to sign in first
 * is sent there with the address packed into another one. There a space grows from one character to
 * three and any other escaped one from three to five, so that longer address is the one that counts.
 */
export const longestAddress = 8000;

export const addressAfterSignIn = (address: string) => `${new URL(address).origin}/login?return_to=${encodeURIComponent(address)}`;

/** A browser needs seconds to put more than this into a field, and answers nothing meanwhile. */
export const longestPaste = 100_000;

/** A fence that the text inside cannot close. */
function fenced(text: string) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

/** Exactly what is copied, saved or put on the public page. `diagnostics` is null when they are left out. */
export function composeMessage(kind: FeedbackKind, text: string, diagnostics: string | null) {
  const facts = diagnostics?.trim();
  return [
    `${texts.messageKind}: ${texts.kinds[kind]}`,
    text.trim(),
    ...(facts ? [`${texts.messageFacts}:\n\n${fenced(facts)}`] : []),
  ].join('\n\n');
}

/** The form for a new public issue. Null in place of the message when it is too long for an address. */
export function issueAddress(kind: FeedbackKind, message: string | null) {
  const address = new URL(`${PROJECT_PAGE}/issues/new`);
  address.searchParams.set('title', `${texts.kinds[kind]}: `);
  if (message !== null) address.searchParams.set('body', message);
  return address.href;
}

/** The address of the public form, and whether the message fits into it. */
export function publicForm(kind: FeedbackKind, message: string) {
  const filled = issueAddress(kind, message);
  return addressAfterSignIn(filled).length <= longestAddress ? { address: filled, isFilled: true } : { address: issueAddress(kind, null), isFilled: false };
}
