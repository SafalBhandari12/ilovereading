# 0012. Show original pages in one view with bounded canvases and an own text layer

**Status** Accepted for M4. Not proven on phones, in Safari or with a screen reader.

The original pages have to stay readable for 1,000 pages and 250 MB, at every zoom, with words that can be selected and marked. The viewer that comes with PDF.js was not used. It brings its own page, styles and state, and the reader needs its own selection menu, locators, scans and focus rules. We use the parts of PDF.js that draw a page and place its text.

**One anchor instead of a scroll offset.** The view keeps a point of a page and its place in the window. Every change of the layout, such as a zoom, a new window size, or a page above that turns out to be larger, puts that point back where it was. Pages are measured only when they come near. Until then the most common size stands in.

**A page never costs more than two canvases.** One holds the whole page with at most 5 million pixels, or 3 million on touch devices and on devices with 4 GB or less. When that is not sharp enough, a second canvas with the same limit lies over the visible part. This replaces a grid of tiles, which needs more bookkeeping and shows seams. The cost is that a page is a little soft for a moment after moving at a high zoom. Pages that leave the neighbourhood give their canvases back by setting width and height to 0. One drawing runs at a time, the nearest page first, and drawings that nobody needs are cancelled.

**The text is laid over the picture by PDF.js, then corrected.** The browser's stand-in font spaces its letters otherwise than the font in the file, so words drifted from their picture by up to a few letters. When the pointer comes near a page, the real place of each letter is read from the drawing instructions, with the code that text extraction already uses, and words that are off are placed one by one. Scans get the recognized words of the stored page instead.

**Boxes come from the letters, not from the DOM.** A selection becomes a locator with the page, boxes on the unrotated page, the words and their context. With the text of the book at hand it also gets the block ids. Zoom, rotation and cropping only change how a box is shown. The book knows only the place of whole lines and shares them out by the number of letters. A highlight made there is therefore fitted to its words on the original page when it is shown. The stored record is not changed.

**Drags that start on empty paper are handled by us.** Browsers select nothing, or everything above. The selection starts at the first word that the pointer reaches.

**Links never open by themselves.** Only `http`, `https` and `mailto` are offered. A click shows the address first, and a second click opens it in a new tab with `rel="noopener noreferrer"`. Links to scripts, attachments and programs are not offered, and nothing in the view runs them.

## Consequences

- Several pages are mounted at once. Tests and code must name the page they mean.
- PDF.js still keeps every range of the file it has read, see [ADR 0008](0008-staged-local-storage.md). The canvases are bounded, the memory of a long session is not.
- A selection over more than 12 pages has no locator, because the pages between must stay mounted.

The [handoff](../agents/original-view.md) has the interfaces, measurements and open points.
