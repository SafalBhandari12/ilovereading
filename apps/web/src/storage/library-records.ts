/** One settings object each. The part of the app that owns an id checks and repairs its value. */
export type Preference = { id: string; value: unknown; updatedAt: number };

/** Settings that belong to one book use this id. */
export const bookPreference = (bookId: string) => `book:${bookId}`;

/** Small files that the app keeps beside the books. */
export type Asset = {
  id: string;
  /** A `text` is the built text of a book, see built-texts.ts. It is safe to delete. */
  kind: 'text';
  /** Set for files that go when the book goes. */
  bookId?: string;
  blob: Blob;
  createdAt: number;
};

/** How an asset is stored, see assets.ts. */
export type StoredAsset = Omit<Asset, 'blob'> & { bytes: ArrayBuffer; type: string };
