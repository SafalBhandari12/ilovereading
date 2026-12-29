export type StorageErrorCode =
  | 'empty'
  | 'not-pdf'
  | 'source-unreadable'
  | 'too-large'
  | 'quota'
  | 'cancelled'
  | 'missing'
  | 'damaged'
  | 'copy-mismatch'
  | 'password'
  | 'wrong-password'
  | 'unreadable-pdf'
  | 'busy'
  | 'replaced'
  | 'deleted'
  | 'note-gone'
  | 'blocked'
  | 'newer'
  | 'unavailable'
  | 'no-name'
  | 'name-taken'
  | 'group-gone'
  | 'io';

type Explanation = string | ((name: string) => string);

const explanations: Record<StorageErrorCode, Explanation> = {
  empty: (name) => `${name} is empty.`,
  'not-pdf': (name) => `${name} is not a PDF.`,
  'source-unreadable': (name) => `${name} could not be read. It may have been moved or changed. Choose it again.`,
  'too-large': (name) => `${name} is too large to open without storing it. The limit is 32 MB.`,
  quota: (name) => `${name} does not fit. There is not enough browser storage. Delete a stored book or free up disk space, then try again.`,
  cancelled: 'Cancelled.',
  missing: (name) => `The stored copy of ${name} is gone. Add the original PDF again to repair it, or delete it.`,
  damaged: (name) => `The stored copy of ${name} is damaged. Add the original PDF again to repair it, or delete it.`,
  'copy-mismatch': (name) => `The copy of ${name} did not match the original, so it was not kept. Try again.`,
  password: 'Asks for its password each time you open it.',
  'wrong-password': 'That is not the password of this PDF. Try again.',
  'unreadable-pdf': (name) => `${name} is damaged or not a real PDF. Add another copy, or delete it.`,
  busy: (name) => `Another tab is already working on ${name}.`,
  replaced: (name) => `The stored copy of ${name} was repaired, so this step stopped. Open the book again.`,
  deleted: (name) => `${name} was deleted from this device, so nothing more can be saved for it.`,
  'note-gone': 'It was deleted, perhaps in another tab. Copy your text from here if you still need it.',
  blocked: 'Another tab still uses an older version of this app. Close that tab to go on here.',
  newer: 'The stored books were saved by a newer version of this app. Reload this page to get it. Nothing was changed.',
  unavailable: 'This browser does not let the app store files here. Private browsing can cause this.',
  'no-name': 'Type a name first.',
  'name-taken': 'This name is already in use. Choose another one.',
  'group-gone': 'This was deleted in another tab, so nothing was changed.',
  io: 'The browser could not finish this step. Try again.',
};

/** `name` has to be safe to show, see displayName. */
export function explain(code: StorageErrorCode, name: string) {
  const explanation = explanations[code];
  return typeof explanation === 'string' ? explanation : explanation(name);
}

/** Why something about a stored book was not saved. The book itself is safe. */
export function explainUnsaved(code: StorageErrorCode, name: string) {
  if (code !== 'quota') return explain(code, name);
  return 'There is not enough browser storage. Delete a stored book or free up disk space, then try again.';
}

export class StorageError extends Error {
  override readonly name = 'StorageError';
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.code = code;
  }
}

const codesByName: Partial<Record<string, StorageErrorCode>> = {
  QuotaExceededError: 'quota',
  AbortError: 'cancelled',
  NotFoundError: 'missing',
  SecurityError: 'unavailable',
  PasswordException: 'password',
  InvalidPDFException: 'unreadable-pdf',
  VersionError: 'newer',
};

export function toStorageError(cause: unknown, fallback: StorageErrorCode = 'io'): StorageError {
  if (cause instanceof StorageError) return cause;
  // PDF.js errors and DOMExceptions do not share a base class, only a name.
  const name = typeof cause === 'object' && cause !== null && 'name' in cause ? String(cause.name) : '';
  // PDF.js uses the same error for a missing password (1) and a wrong one (2).
  if (name === 'PasswordException' && (cause as { code?: unknown }).code === 2) return new StorageError('wrong-password', { cause });
  return new StorageError(codesByName[name] ?? fallback, { cause });
}
