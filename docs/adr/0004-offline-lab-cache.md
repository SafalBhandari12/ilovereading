# 0004. Save the whole app as one checked version, and update beside it

**Status** Accepted for M1, extended in M7: guided setup, pause, updates on request, install.

The app is saved by an explicit action of the reader. The build makes a list of all its files with size and SHA-256, and puts it into the service worker. The worker downloads them one by one from the same origin, checks each against its hash, and keeps every good one.

**What is on the list.** Every file of the build folder: page parts that load later, workers, PDF.js with its fonts and maps, text recognition with its model, the dictionary, the pictures of the scenes, sample PDFs, icons, the web app manifest, licences, the landing page and the help pages. Nothing is named by hand, so a new file cannot be forgotten. Left out are only the worker itself and what is meant for the host or for search engines: `_headers`, `_redirects`, `robots.txt`, `sitemap.xml` and `social-*`. In December 2026 these are about 545 files with 26 MB. Both WebAssembly builds of the recognition are saved, 3 MB each, because the browser decides later which one it needs.

**Addresses.** With a `landing.html` the root of the site is that page and the app lives at `/app`. Without one, the app is at both. Every address below `/app` without a file ending gives the app page, other pages have their short address without `.html`, and everything else is a 404. The worker, `scripts/serve.mjs` and the host follow the same rules. The list names pages by their short address, because hosts redirect the long one, and the worker accepts no redirects.

## Is it really saved?

The status rests on content, not presence. The worker hashes every file when the app starts and again after saving. Only then the page says "Ready to use offline." A full check at every start was chosen after measuring it. For 274 files with 22.5 MB, in Chromium on an Intel Core i7-8665U:

| CPU | Hashing every file |
| --- | --- |
| Full speed | 0.16 to 0.22 s |
| Slowed 4 times | 0.9 to 1.1 s |
| Slowed 6 times | 1.5 to 2.0 s |

Looking only for presence took 5 to 22 ms. The check runs in the worker, so the page stays usable. A quick answer that is sometimes wrong was not worth one or two seconds on a slow device.

The worker also verifies each file before it serves it. A damaged one is replaced from the network. Without a connection the request fails, so that part of the app reports a problem instead of using wrong bytes. The damaged copy stays until there is a good one. Its hash keeps it from being used, and the dictionary can still see that its files belong to the saved app.

A mark in the cache, `/__saved`, holds the list of a version that was complete once. A second one, `/__started`, says since when it answers for new pages, and `/__older` names the versions before it. They are no files of the app. The first decides only who answers a request: the saved version, or the network as long as nothing complete is saved. So a setup that was stopped halfway never mixes its files with a newer server.

**The marks begin with this version.** A cache without `/__saved` is not a saved version for the worker, even if all files are in it. It is not used, and it is deleted like any cache that nobody needs. Builds from before M7 wrote no marks. None of them was ever published, so nobody has saved one, and there is no code for them. It follows that every published version must write these marks under the same names. A change to them needs code that still reads the old ones, or readers lose their saved app at the update without a word.

## Saving

Browsers stop a worker after some minutes of one task. Saving therefore runs in slices of a minute, and the page asks for the next one. Progress counts bytes that arrived. Pause stops the downloads that run, a lost connection pauses, and both go on from the files that are there, also after a restart. When the browser reports a connection again, saving goes on by itself. The worker looks at the size of the free space first.

The first download stays a decision of the reader. Somebody who saved nothing gets a new version from the network like on any other site, and their update downloads nothing.

## Updates

Every build has its own worker and its own cache, both named by a hash of the list and the worker's code. The app looks for a new worker when it starts, when the connection comes back, and after an hour when the tab is shown again.

1. The new worker installs without downloading anything. Then an open page asks it to fill its own cache beside the old one, in the same slices as the first setup. Files whose hash did not change are copied. The rest is downloaded, and everything is hashed again. The page shows how far it is. If this stops, what arrived is kept, and it goes on a minute later or at the next start. One tab does it, the others show it.
2. A complete version waits. The page says "Update ready" and offers "Restart and update". Nothing happens by itself. When all tabs were closed, the next start uses it. When a worker takes over before its version is complete, which browsers do once no tab is open, it answers with the older version until its own is complete.
3. The restart waits for an import, a backup or a restore in any tab, and says which. Prepared text goes on where it stopped, and something that was typed and not saved could be lost, so there the reader may restart anyway. That is a note or a correction, and also a half typed title, name or password. The same goes for a book that is read once without storing it, because the book and its notes are only in the tab. What runs is read from the Web Locks that this work holds anyway. They end with their tab, so nothing can be left behind.
4. All tabs reload into the new version. One with something unsaved keeps the old version until it is saved or given up, and one with a book that is not stored until that book is closed.

Each page holds the shared lock `reader-version-<build>`. The worker reads from it which version a request belongs to, so a page of the old version gets its later parts from the old cache, even if the server lost them. An old cache is deleted when no page holds its lock and the new version is complete. While both are there they need up to twice the space for files that changed.

A new version that is taken back on the server is not offered any more: the browser finds the old worker again and drops the waiting one.

**Why the download is no part of the installation.** That was the first design, and it is the usual one. When such an installation fails in WebKit, everything that the worker saved is gone, so each try began from nothing. It also ran into the time limit of one task. What a worker saves after it was installed stays.

**When a browser loses a cache.** Playwright's WebKit on Windows lost all files of a finished cache in about one of ten runs, between leaving the page and opening it again, and then accepted new ones without keeping them. The reason was not found, and whether Safari does it is not known. The worker therefore looks for each file after saving it. When it is not there, it deletes the cache and begins once more. The page shows the setup as needed until then, because the check finds nothing.

## Install

`install-app.ts` keeps the offer of the browser (`beforeinstallprompt`) and shows a button for it. Safari has no such offer, so the page describes the way there.

## Limits

- The worker handles only GET requests to addresses it knows. Books, notes and recognition results never go through it and are not in these caches.
- The model of the recognition has the ending `.bin`, because servers treat `.gz` as an encoding and the hash would not match.
- The host must not change HTML on the way, for example by adding scripts. The hash would not match, and saving would fail.
- Storage can be removed by the browser. The setup asks to keep it, and the check at the start notices when it is gone.
