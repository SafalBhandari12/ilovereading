/** Addresses look like #dictionary, and #reader/<id> for an open book. The id says nothing about the book. */
export const viewOf = (hash: string) => hash.slice(1).split('/')[0] ?? '';

export function bookOf(hash: string): string | null {
  const [view, id] = hash.slice(1).split('/');
  return view === 'reader' && id ? id : null;
}

export const bookHash = (id: string | null) => (id ? `#reader/${id}` : '#reader');
