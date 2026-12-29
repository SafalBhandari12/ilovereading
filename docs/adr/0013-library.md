# 0013. The library, the app shell and work on closed books

**Status** Accepted for M5. Builds on [ADR 0008](0008-staged-local-storage.md) and [ADR 0010](0010-stored-books-and-resumable-text.md), and replaces the part of 0010 that rejected preparing closed books in the background.

## The shell

**Views and addresses.** The hash names the view. `#library` is the start, `#library/<id>` the details of a book, `#reader/<id>` an open book. `#reader` alone shows a file that is read once without being stored, and otherwise leads to the library. The ids are random, so an address says nothing about a book.

**No book in the title.** `document.title` is only the name of the view. Browsers keep titles in their history and some send them to an account, so the name of a book there would leave the device. The cost is that two open books look the same in the tab bar.

**An open book stays mounted** behind the other views, so it keeps its place without opening again. It is closed when the reader goes back to the library, which frees the PDF and the text. Every other view is unmounted when it is left, and its code is loaded when it is first used. Each view has its own error boundary.

**Theme.** The choice is in `localStorage`, not in IndexedDB, because it has to be known before the first paint. It is not part of the library, and a backup leaves it out.

**The menu** is a sidebar on wide screens, a narrow bar beside the page on tablets and a bar at the bottom on phones. Inspect and Device are tools. They keep their addresses and are not in the menu.

## The list

**No virtual list.** All books are in the document, and `content-visibility: auto` lets the browser skip what is out of sight. With 1,000 books this is quick enough, and the browser's own search, the keyboard and a screen reader find every book. A virtual list would break all three. Covers are read from the storage only when they come near the screen.

**One read.** The list reads the books, details, coverage, positions, collections and tags in one transaction, so it never shows half of a change. A book whose records did not change keeps its object and is not drawn again.

**Search** compares title, author, collections and tags after folding case and accents. Words inside the books belong to the search folder. The library passes its query on and shows the answer below its own.

**The way back.** The list remembers the book it was left for, and where that book stood in the window. Coming back from the details puts it at the same height with the focus on it. After a deletion the next book takes that place. After reading, the list only keeps its scroll position, because the book may stand elsewhere in it now. The book has the focus when it can be seen, and otherwise the view.

## Adding

Files are copied one after another, because two copies at once only compete for the disk. The queue lives outside of the view, so it goes on while somebody reads. A failed file stays in it with its reason. The queue is in memory. If the tab is closed, the copy in progress is cleaned up at the next start as in ADR 0008, and the waiting files have to be chosen again. A page cannot keep them.

## Work on closed books

ADR 0010 did not want this, for two reasons. Both are answered now: a book with a password is never opened, and the work gives way to the reader.

- **One tab** holds the lock `reader-background` and works for all. It tells the others how far it is, what failed and what was asked for, and a new tab asks it for that. A wish such as "Prepare now" goes to every tab, because any of them can take over the work when the first one is closed. Every tab reads the switch when it starts, and shows it only after that.
- **First** title, author and cover of each new book, which takes a moment. **Then** the text of one book after another, in the order they were added. A better text for a book that already has one comes last. A finished text gets its search index at once, so a book can be found without having been opened. When all texts are there, books without a current search index get one, under the same rules.
- **It gives way.** In every tab, texts wait while books are being added, while a reader prepares its open book, and until 10 seconds after the last touch in an open book. A tab that reads holds the shared lock `reader-reading`, one that adds files `reader-adding`. The working tab waits for the lock, so it goes on at once when it is free. The browser frees the locks of a tab that ends. A tab in the background, or with a book that nobody touches, holds none. A text in progress stops at the next page, and each finished page is stored, so this costs at most one page.
- **It does not end the app twice.** Before each piece of work a marker is stored, and removed afterwards. If a book ends the app three times at the same place, it is left alone, and its card and its details say so. A tab that is closed, reloaded or put in the background says nothing about the book, so it does not count. That is noted in `localStorage`, because a page that is closed has no time for the database. Asking for it by hand still works.
- **It can be switched off.** Titles and covers are still found then.

It runs only while the app is open. A browser gives a closed page no such time, so the words in the app say "while the app is open".

## What a PDF says about itself

Titles in PDFs are often what a program left there, such as "Microsoft Word - draft7.doc". `clean-metadata.ts` drops what looks like a file name, a program, a placeholder, an order number or broken text, and then the file name is used. A number like a year stays, because `1984` and `2666` are novels. A title that the reader typed always wins. What was found is stored beside it, so clearing the field brings it back.

**Covers** are drawn from page 1 at 420 pixels in width and stored as WebP. An empty page or a locked book gets a neutral cover with its title. A picture that the reader chooses is checked by its first bytes, limited in bytes and pixels, and drawn again. So no metadata of a photo is stored, and no file is ever shown that was not made here.

## Details, collections and tags

Each change is one transaction that reads the record first, so two tabs do not undo each other's changes. The form for title and author saves only the field that was changed, and says so when the same field was changed in another tab (`live-field.ts`, the same code as for notes). A change to 200 selected books is one transaction. Deleting a collection removes its id from every book in the same transaction and never touches a book. Names are compared without case and with one Unicode form, so there are no two collections that look the same.

**Status.** Automatic follows the pages read. A status that the reader sets wins until it is set back.

## Considered and not chosen

- **A framework for routes, state or lists.** The hash, `useSyncExternalStore` and the browser do what is needed here.
- **Several copies or several texts at once.** They would share one disk and one processor, and the open book would feel it.
- **Preparing a text only on a charger.** The Battery API is missing in Firefox and Safari. The switch is honest and works everywhere.
