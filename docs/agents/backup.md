# Backup agent

**Role** `backup`
**Scope** P22 in M7: export the library as one file, restore it, remind the reader. Decision and exact format in [ADR 0017](../adr/0017-backup-format.md).

## Files

| Path | Content |
| --- | --- |
| `storage/backup-zip-format.ts`, `-zip-write.ts`, `-zip-read.ts` | ZIP writer and strict reader, both streaming, with ZIP64 |
| `storage/backup-format.ts` | Version, paths, limits, manifest |
| `storage/backup-records.ts` | What each record has to look like |
| `storage/backup-library.ts` | Reads the library in one moment. Says what never leaves the device and what the reader would lose |
| `storage/backup-export.ts`, `-target.ts` | Writes the archive into a chosen file or collects it for a download |
| `storage/backup-check.ts` | Reads a file from the first to the last byte and trusts none of it |
| `storage/backup-merge.ts` | Pure plan of a merge or a replacement, with the names of its conflicts |
| `storage/backup-restore.ts` | Preview, staged copies, the one transaction, prepared pages |
| `storage/backup-worker.ts`, `-jobs.ts` | All of the above runs in a worker. The page calls `writeBackup` and `openBackup` |
| `storage/backup-history.ts` | History, reminder, notice of an interrupted restore |
| `backup/backup-work.ts` | State of the running work. It outlives the page that shows it |
| `backup/backup-section.tsx` | Everything for the settings page, default export |
| `backup/backup-reminder.tsx` | `BackupReminder` for the library page |
| `backup/demo/` | A page with only this part, for tests and by hand |

## Rules

- **A new field or store.** `backup-records.ts` lists every field of every record type. When a type gets a field, the typecheck fails there until the backup knows it. Give it a limit, and make it optional if older backups lack it. A new store needs an entry in `recordKinds` and `recordStores`, a merge rule, a line in the round trip test and in the ADR.
- **A new thing that the reader can change** needs a time that only their change writes, or a value that says that nobody chose it. `updatedAt` is not enough when the app writes the record too. Details use `changedAt`, see `chosenNow` in `details.ts`. Then `compare` in `backup-merge.ts` does the rest. Name every conflict with `differ`, or the restore cannot tell that the reader has not seen it.
- **A new kind of thing that a replacement removes** goes into `holdingsOf` in `backup-library.ts`, with its count for the dialog. What the app notes by itself goes into `isOwnFinding`.
- **A setting that must not travel** goes into `isOfDevice` in `backup-library.ts`. Permissions belong there: a file must not be able to grant one.
- **A new version of the format** is only needed when an older app could no longer read a new backup correctly.
- Nothing of a backup is used before `checkBackup` has read all of it. Ids are checked, then mapped. Types of media come from the content.
- The last transaction compares the library with what the reader saw (`RestoreChoice.seen`) and throws `changed` when they did not decide about this.
- Nobody sees a restored book before the one transaction. What is added after it has to be derived data.
- "Backup saved" is only for a write that the browser confirmed.

`reader-backup` is the lock of a running backup or restore, in any tab. An update of the app waits for it.

## Try it

```sh
node apps/web/src/backup/demo/serve.ts 4237      # the page alone
pnpm exec vitest run apps/web/src/storage/backup
READER_OUT_DIR=dist-backup pnpm build
READER_OUT_DIR=dist-backup E2E_PORT=4237 npx playwright test tests/backup.spec.ts --workers=1
```

`tests/backup-page.ts` can unpack a backup, change it and pack it again with a manifest that fits, so a test of an attack contains only the fault it is about.

The round trip test compares every record and the hash of every file, read without any code of the app. It caught a page field that was added while this was written.

## Limits

- Without a save dialog (Firefox, Safari, phones) the browser collects the file and needs room for it once more. How large that may be is the browser's decision. A book deleted while the download is written breaks it.
- The records are held in memory, on both ways. The limit is 256 MB.
- The choice of light or dark, unsent feedback, the names of waiting files and the history of backups are not included.
- No encryption.
- Not measured with a library of many gigabytes, or on a phone.
