/** Addresses look like #dictionary, and #reader/<id> for an open book. The id says nothing about the book. */
export const viewOf = (hash: string) => hash.slice(1).split('/')[0] ?? '';

export function bookOf(hash: string): string | null {
  const [view, id] = hash.slice(1).split('/');
  return view === 'reader' && id ? id : null;
}

/** The details of a book are part of the library: #library/<id>. */
export function detailsOf(hash: string): string | null {
  const [view, id] = hash.slice(1).split('/');
  return view === 'library' && id ? id : null;
}

export const detailsHash = (id: string) => `#library/${id}`;

export const bookHash = (id: string | null) => (id ? `#reader/${id}` : '#reader');
