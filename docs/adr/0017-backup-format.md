# 0017. One ZIP file as the backup, checked whole and restored in one step

**Status** Accepted for M7. The format has the version 1.

A library lives in one browser on one device. The backup is the only way out of that, so it has to be a file that is complete, that can be checked, and that is still useful without this app.

## The file

An ordinary ZIP archive. Any ZIP program can open it, and the PDFs in it are the files that the reader added.

| Path | Content | Packed |
| --- | --- | --- |
| `originals/<sha256>.pdf` | Each PDF, byte for byte. The name is its fingerprint | no |
| `pages/<book id>.jsonl` | Prepared pages of a book, one per line, in order from page 0. Optional | yes |
| `assets/<asset id>` | Covers, and the reader's own pictures and sounds | no |
| `records/<kind>.jsonl` | One record per line | yes |
| `README.txt` | What this is and how to use it | no |
| `manifest.json` | The list of everything above. Always the last entry | yes |

The kinds, each with a file even when it is empty: `books`, `collections`, `tags`, `details`, `annotations`, `positions`, `sessions`, `coverage`, `corrections`, `preferences`, `assets`. The fields are those of the types in `storage/library-db.ts`, `storage/library-records.ts` and `storage/reading.ts`, with these differences.

- A book has no `fileId`, `store` and `damaged`, because they belong to one device. Its `text` is `{ extraction: 0, ocr: 0, nextPage: 0, savedPages: 0, failedPages: [] }` when its pages are not in the archive.
- A page line is `{ pageIndex, page, extraction, ocr, failed }`. The book is in the name of the file.
- An asset has `type` and `size` in the place of its content. Its kind is `cover` or `scene`.

`manifest.json`:

```json
{
  "format": "offline-reader-backup",
  "formatVersion": 1,
  "appVersion": "0.7.0",
  "createdAt": 1798300800000,
  "hasPages": true,
  "counts": { "books": 2, "annotations": 14, "…": 0 },
  "missingOriginals": ["<sha256 of a PDF that was missing or damaged on the device>"],
  "entries": [{ "path": "originals/….pdf", "size": 48123, "sha256": "…" }]
}
```

`entries` lists every file except the manifest itself, with its unpacked size. `appVersion` helps people with a problem and decides nothing.

**ZIP details.** UTF-8 names (all are ASCII), methods 0 (stored) and 8 (deflate), sizes after the content (flag bit 3), so the archive is written from front to back and never needs a step back. ZIP64 is used for an entry of 4 GB or more, whose size is known in advance, and for the directory when a place, a size or the number of entries needs it. There is no encryption, no comment and no extra field apart from ZIP64. Bytes that belong to no entry can lie between two entries: a PDF that turned out to be damaged while it was copied, or a book that was deleted meanwhile, is not listed.

**Not in it:** the search index, built texts and other caches, half-finished imports, the history of backups, unsent feedback, the names of files that wait to be added, and settings that belong to one device. Those are how far background work is, since when this library could have had a backup (`backup-since`), and the permission to ask the server for words. A file must never be able to give that permission. The choice of light or dark lives outside of the library and is not in it either.

**Version.** An app reads its own version and older ones. It refuses a newer one and says so. Raise the version when an older app could no longer read a new backup correctly. A new optional field does not need that: older apps leave it out.

## Saving

All records are read in one read-only transaction, so they belong to one moment, however long the PDFs take. A PDF never changes, so its file belongs to that moment too. The app stays usable. A book that is deleted while the backup runs is left out with everything about it.

Each PDF is hashed while it is copied. A wrong one is not listed, its fingerprint goes into `missingOriginals`, and the page says how many there are. Its notes are still in the backup.

Where the browser has a save dialog (Chrome and Edge on a computer), the archive is written straight into the chosen file. The browser puts the new content in place only at the end, so a cancelled backup leaves an older file as it was. Only here the page says "Backup saved".

Elsewhere the archive is collected as a list of parts for a download. Stored PDFs are referred to and not copied, so the memory holds the records and packed pages, at most. The page says "Download started", because no browser says how it ended. Two limits remain: the browser needs room for the whole file, and a book that is deleted while the download is still being written breaks it. The page names the first one.

## Restoring

Nothing is written before the whole file was read and checked:

1. The directory of the archive: one disk, no more than 200,000 entries, every entry inside the file and none sharing bytes with another, names in the directory and in front of the content equal, plain files only, no encryption.
2. Paths. Only the shapes in the table exist. Nothing is ever unpacked under a name from the file.
3. The manifest and the version, then every entry against size, CRC-32 and SHA-256. Unpacking stops at the size that was promised.
4. Every record, field by field. A new object is built from the fields that are known, so nothing else gets into the library. Ids must be UUIDs. A record that is not valid is left out and counted for the reader. A page that is not valid ends the usable pages of its book, and the app prepares the rest.
5. A PDF has to begin like one and match the fingerprint in its name. Type and size of pictures and sounds are read from their content, never from the record.

Limits: 64 MB for the directory and the manifest each, 256 MB for all records, 8 MB for a record, 32 MB for a page, 4 GB for the pages of a book, 64 MB for an asset. They are far above a real library.

Then the reader sees what is in it, what is new, what differs and how much space it needs.

**Add** (merge). A book is the same when its fingerprint is the same. The id on this device stays. An id that means something else here gets a new one.

| Record | When both sides have it |
| --- | --- |
| Notes, highlights, bookmarks | The same id, or the same words at the same place of the same page. A different colour is a conflict, and so is a different note under one id, each with its own time. Two notes that were written separately about the same words are both kept |
| Title, author, favourite, status, own cover | Each field alone. A conflict when both sides chose something. Titles, authors and covers that the app found are no choice: those here stay, and those of the backup fill a gap |
| When a book was opened last | The later time |
| Collections and tags | The same id or the same name. A book is in the collections of both sides. Another name under the same id is a conflict |
| Reading place | A conflict. Advice that was answered on either side stays answered (`adviceSeen`) |
| Corrections | A conflict when the wording or the place differs |
| Reading times | The longer record of the same session |
| Coverage | Both together |
| Settings | Field by field. A field that one side lacks was not chosen there, so the other one is used. A conflict when both have it. A scene that was never chosen gives way to a chosen one |
| Own scenes, pictures and sounds | Those of both sides, as far as there is room. The preview says how many are left out |
| Notes and corrections that were typed and not saved | Those of both sides, one for each passage |
| How far the tour is, notes without a place | What the app noted here stays |

A conflict is decided for all at once: the newest, mine, or the one from the backup. The preview counts them by kind.

**Only what the reader did counts as a change.** `updatedAt` of a book's details also moves when the app finds a title or a book is opened, so it does not say when the reader chose something. `changedAt` does, for each field, and only the functions behind the reader's own controls write it. Annotations have the same for colour and note, and tags have `updatedAt` since their last rename. All three are optional fields, so neither the database nor the format has a new version.

1. A field is chosen when it is set, or when it has a time. A field with a time and no value was emptied on purpose.
2. What nobody chose never takes the place of what somebody chose, whatever the reader wants for conflicts. That is no conflict and is not counted.
3. Both chosen: the reader's answer decides. "The newest" compares the times of this field.

Libraries and backups from before have no times. There a field that is set counts as chosen, and an empty one as never chosen, so a value can come back that was emptied long ago, but none is lost. When both are set, `updatedAt` is only the latest moment at which the choice can have been made. The backup wins as "the newest" only when its own time is known and later than that. Otherwise nobody knows the order, and what is here stays. The reader can still take the ones from the backup.

A merge deletes no book, note or other entry. A single field can become empty, when that is the newer choice of the reader or the one that they asked for. Something that was deleted here and is in the backup comes back, and the preview counts it as new. For the same reason a book's own settings that were switched off here come back from the backup, because switching off leaves no time.

**Replace.** Needs a second step as soon as the library holds anything of the reader: books, notes, corrections, collections, tags, own pictures and sounds, or settings. The dialog says how much of each goes and offers to save a backup first. It counts when it opens and not when the file was chosen. PDFs that both sides have are used again after a check of their fingerprint.

**What was confirmed is what happens.** The reader decides about the library they see, and copying takes minutes. So the choice carries what they saw, and the last transaction compares it with what is there. Nothing else can write until it ends.

- A replacement carries a mark of everything the reader owns (`holdingsOf`). Any difference stops it: a new book, a changed note, a renamed collection. What the app does by itself is left out of the mark, and so are the reading place and reading time, or an open book in another tab would stop every restore.
- An addition carries the names of the conflicts that were shown, with the value here. It stops only when it would overwrite something that is not among them. A new book or note in the meantime simply stays.

A restore that stops has written nothing. The page says why, shows the new counts, and the reader can go on without choosing the file again.

**The reminder.** Books keep the date on which they were added, so after a restore they can be old on a device that is new. `backup-since` is written in the same transaction, and the reminder counts from there. When books without a backup were here before, their date still counts.

**One step.** New PDFs are copied into the private file system first, read back and compared with their fingerprint. No record points at them, so nobody sees them, and a lock tells the recovery that they are in use. Then one transaction over all stores plans the merge again with what is there at that moment and writes everything. If the tab, the browser or the device stops before its end, the old library is whole, and the next start removes the copies. A mark in the settings says that a restore was running, so the page can tell what happened. The same transaction removes it.

Prepared pages come after that step, in groups. A transaction with all of them could be gigabytes. They are derived data, and [ADR 0010](0010-stored-books-and-resumable-text.md) already lets a book exist without them: an interruption costs time, not content. The restore holds the lock for the preparation of these books until their pages are there.

## Considered

- **A ZIP library.** The small ones hold the archive in memory or do not check what a hostile file needs checked. Our reader and writer together have about 400 lines and are tested against Python's `zipfile`.
- **Staged records in a second database,** swapped at the end. IndexedDB cannot rename a database, so the swap would have been a second copy with a gap in the middle.
- **Encryption.** Not in this version. The page says that anybody with the file can read it. A password that is forgotten would make the backup worthless, so this needs its own design.
- **Compressing PDFs.** They are compressed inside. It would cost minutes and save almost nothing.
