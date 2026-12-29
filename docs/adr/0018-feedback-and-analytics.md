# 0018. Feedback that the reader passes on, and no analytics

**Status** Accepted for M8. Covers P03 and P25.

P25 asks for a way to give feedback, with facts about the device that the reader has seen, and for optional analytics that are off until somebody agrees. SECURITY.md allows a server for either only after the owner has approved its operator, how long it keeps data, and its cost. None of that is approved, so neither exists.

## Feedback

The app has a form with the kind of message, the text and, if wanted, facts about the app and the browser. It sends nothing. The reader can

1. copy the text,
2. save it as a file, or
3. open the form for a new public issue of the project, with the text filled in.

**The facts are a complete list**, in `feedback/facts.ts`: the version of the app, the name that the browser gives itself, the size of screen and window, and the seven checks of the device page. They are left out until they are asked for, they are shown in full, and every line can be changed. Nothing about the library is in them, not even how many books there are. The report under "Diagnostics" in the settings has such counts. It is another list, for somebody who helps in person.

**The public form comes after a warning.** Opening it already hands the text to GitHub, because the text is a part of the address, and the browser can keep that address in its history. The page says both before the link appears. The link has `noopener` and `noreferrer`. The address is made from one constant in `feedback/project.ts`.

**A long message is never cut.** What is pasted stays complete in the draft, the copy and the file. If a field would then have more than 100,000 characters, the app adds nothing and says why, because the browser would need seconds for it: 6 for 196,000 characters, more than 20 for a million. Typing has no limit. The public form takes less: GitHub refuses addresses of about 8,000 characters. Somebody who has to sign in first is sent there with the address packed into another one, where a space grows from one character to three, and any other escaped sign from three to five. The app measures that longer address. If it has more than 8,000 characters, the form opens empty, and the page asks to copy the text first.

**The draft** is one record in the store `drafts`. "Draft saved" is said after its transaction has ended. Backups leave drafts out.

All tabs share this one draft. Before a tab writes or deletes, it compares the stored draft with the one it has seen, in the same transaction. If they differ, it writes nothing. After each change it tells the other tabs that there is something new, without any content. A tab without unsaved text then shows the stored draft and says where it comes from. A tab with unsaved text keeps it, says that it is not saved, and lets the reader choose. That text also survives a change to another view of the app, but not a closed tab.

**Words.** The app can never know whether something arrived, so it never says "sent" or "thank you". It says that nothing was sent by the app.

## Analytics

There are none: no counter, no error report, no identifier, no cookie and no code that could switch them on. So there is no question about consent and no consent record. A switch for something that does not exist would mislead.

This is checked, and not only promised:

- `connect-src 'self'` and the rest of the content policy block every other host. `tests/security.spec.ts` reads the policy of each page and shows that a request to another host fails.
- `tests/privacy.spec.ts` puts a server between browser and app that writes down everything that arrives. It adds a book, reads, highlights, writes a note, searches, looks up words, exports and saves a backup. All requests have to be `GET` or `HEAD` for files of the build, without a body, cookie or referrer, and without any word, name, id or fingerprint of the book. With the offline files saved, only the browser's own check for a new version is left.

One request does say something. Until the dictionary is saved, a lookup asks for a file with about 660 entries around the word. The app asks for permission first and says so. See [0009](0009-english-dictionary-pack.md).

The host sees the network address and the time of each request, as every web server does. The privacy page says that. The owner must leave "Web Analytics" of Cloudflare off, because it would put a script into the pages. See [DEPLOYMENT.md](../DEPLOYMENT.md).

## What an opt-in would need later

1. The owner's decision on who receives the data, where, how long it is kept and what it costs.
2. A list of events in the code, each a coarse count for a whole day, for example "added a book: 1 to 5". No free text, no error text, no identifier, no exact time.
3. A record of consent with the version of the text that was agreed to. A new text asks again. Off is the default, and closing the question means no.
4. A place that shows exactly what will be sent, before it is sent.
5. Switching off stops at once and deletes what was not sent.
6. An endpoint on our own origin, so that `connect-src` stays `'self'`. It checks the shape and size of what it gets, limits how often, and stores no network address.
7. The tests above, run with consent given, refused and taken back.
8. A new text for the privacy page and the settings, which today say that nothing is collected.

The app must work the same without it.

## Rejected

- **A form service or an e-mail address in the app.** Somebody has to run it, and the owner has not named one. A `mailto:` link would also show the reader's address.
- **An automatic report after a crash.** Error texts can contain names of files and words from books.
- **Counting on the host only.** It needs no code in the app, but it is still collecting. It belongs to the same decision.
