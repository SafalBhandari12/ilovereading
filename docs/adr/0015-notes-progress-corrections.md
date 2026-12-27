# 0015. Notes, reading time and corrections as records beside the text

**Status** Accepted for M5. Builds on [ADR 0010](0010-stored-books-and-resumable-text.md). Covers P08, P10 and P15.

The PDF and the extracted pages never change. Everything the reader adds is a record of its own that names a place on the original pages.

## Notes

**One record type.** A note is a highlight with text, so adding text to a highlight changes its kind in the lists but not its record. A bookmark is a record without a colour. A change writes only the fields that the reader changed, so a new colour in one tab does not undo a new note in another. This holds for the list, the notes page and the form in the reader, which are one form with one rule (`live-field.ts`): a field that was not touched follows the stored note, and a field that was touched stays and warns when it was changed elsewhere. A note on words that are highlighted already goes to that highlight.

**Places that are not found.** The app never moves a note to other words. The open book knows which places it did not find. It stores their ids, so that the list of all books can mark them without rebuilding every book. That mark is as old as the last time the notes of the book were shown in the reader.

**Deleting.** A deletion is saved at once, and Undo writes the same record again. A delayed deletion was rejected, because the list would then show something as deleted that is still stored. Undo is gone when the page is closed. "Remove highlight" and the bookmark button in the reader offer the same, and say that a note went as well. Only a single bookmark without a note has no Undo, because the same button sets it again.

**Unfinished text.** A moment after the last key (0.15 seconds), and when the form or the page goes, the text of an open form is stored as a preference of the book, with the note as it was when the writing began. It is offered again when the form is opened, and forgotten when the note is saved or discarded. The form calls it an unfinished copy, not saved. An open form warns when another tab changed the same note, and the reader decides which text stays. Two tabs that write about the same words share one copy. When one of them is done with it, the other one stores its text again. In a book that is not stored the copy is in memory, as long as the book is open.

**Export.** Markdown for people and JSON for programs, format `reader-notes` version 1. It names the PDF by its SHA-256, so another program can find the same book. The page says that the download started, because nobody can tell from inside a page whether the file was saved.

## Reading time

**Two clocks.** `performance.now()` says how long something took. `Date.now()` only says when, because it can be moved. A clock that is set back therefore changes no duration. It begins a new session.

**What counts.** Every 5 seconds the time since the last look is added, while the page is visible, the book is shown and something was touched in the last 5 minutes. The limit can be changed on the statistics page. If more than 15 seconds passed, the page was frozen or the device slept. Then nothing is counted for that gap, and counting waits for the next touch. This loses a few seconds and never adds hours.

**One tab.** The tab that was touched last takes a Web Lock from the others. A tab that lost it drops the time since its last look. Two visible windows therefore share the time and do not both count it. Without Web Locks, only the window with the focus counts.

**Sessions.** Time is stored every 30 seconds and when the page is hidden. The storage joins it to the last session of the book if the pause was at most 10 minutes and the day and time zone are the same. It is cut at midnight. Days are found by asking the calendar of the time zone, so days of 23 and 25 hours and days without a midnight are right.

**Deleting the history** also reaches a tab that is reading. It forgets the time and the pages that it has not stored yet, and counts from that moment.

**Pages read.** A page of the PDF counts after 8 seconds on screen. Two pages side by side share the time. Merged intervals are stored, so jumping to the end adds one page. A book counts as finished with nine tenths of its pages, because title pages and an index are rarely read. A status chosen by the reader wins. In the text view, a page counts as a whole even if only a part of it was on screen. The number is an estimate, and the page says how it is made.

## Corrections

**What is stored.** The locator of the whole passage as it was extracted, the reader's wording, and earlier wordings for undo (at most 50). Restoring deletes the record.

**Where it applies.** `applyCorrections` looks the passage up in the extracted text. It needs the same words at the same boxes of the same page, inside one block. Hyphens count, unlike for highlights: a better extraction may have fixed exactly that. If the words differ, the correction is reported and not applied. The reader sees the old words, their wording and the new text, and chooses.

**Unfinished wordings** are kept in the same way (`unfinished-text.ts`), whichever way the form is left: its X, another tool, a tap on the page, Escape, another view, a reload or a closed tab. Only Cancel asks and discards. A question at every way out was rejected, because a page that is closed or reloaded cannot ask in its own words, and a question after each stray tap is a nuisance. A copy that nobody finds is as good as lost, so it is offered at the same passage and listed under "About this text", and the tool for that carries a number. At most 20 are kept for a book. Escape still asks when no copy could be stored.

**What stays.** The block keeps its id, type and page. A comparison of both texts moves the source boxes, styles, footnote marks, line starts and small pictures. Unchanged words keep exactly their boxes, so highlights beside a correction are found with the normal rules. A highlight whose words were rewritten is not found and is marked. It comes back when the wording is restored.

**Considered and not chosen.** Changing the stored pages, because a better extraction would then overwrite the reader's work or never arrive. Storing a comparison instead of the full wording, because it cannot be shown when it no longer fits.

## Limits

- An exact split of time between two windows depends on the browser telling a tab that it lost the lock. This takes some milliseconds.
- A tab that is killed loses up to 30 seconds of reading time and what was typed in the last moment. So does a tab that is reloaded or closed right after a key, because a write that begins then may not end.
- A person who reads without touching anything for longer than the limit is not counted for the rest.
- A correction covers one block. Joining or splitting paragraphs is not possible.
