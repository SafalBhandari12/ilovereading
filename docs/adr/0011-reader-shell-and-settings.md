# 0011. Give an open book the whole window and fold its pages

**Status** Proposed for M4. Replaces the page turn and the low window of [ADR 0007](0007-pagination-and-page-turn.md). Pagination and anchors stay as they are there.

**The window.** An open book covers the app with its own bars: a toolbar, the book, and a bar with the place in it. The rest of the app is hidden, not unmounted, so the way back is immediate. “Back to library” and the back button of the browser close the book. Behind any other view it waits in its place.

**One panel.** Contents, search, notes, appearance, scene and the text report are one panel at a time, and so are the note form, the definition and the correction. From 700 px it is a column beside the book. The book is laid out again for the room that is left, because a panel over the text would hide what it is about. Below 700 px it is a sheet at the bottom, above the tools, and nothing is laid out again. A tap on the book closes it, and so does following an entry. Escape closes the innermost thing first: a selection, a menu, the panel, then full screen.

**Bars that hide.** By default the bars stay, because a reader who cannot find the way out is worse off than one who sees it. The setting “Hide while reading”, full screen, and windows lower than 26rem lay the bars over the book instead. They leave after 3.5 seconds, and come back with a tap, a mouse move or keyboard focus. They stay while a panel or a menu is open, while words are selected, or while something in them has the focus. The page keeps its size, so nothing moves. A low window hides them whatever the setting says: a phone on its side would otherwise show four lines. This replaces the page that scrolled as a whole.

**The same over the original pages.** All rows of bars leave there too, and only a problem stays in sight. A page of a PDF has no margin of ours that the bars could lie on. So there is empty room before the first page and after the last one, as high as the bars. The pages rest without it, and whoever scrolls into it gets the first and the last lines out from under the bars. While a panel stands beside the pages, or the page previews are open, the bars stay anyway. Then the pages get the room between them.

**The place in both views.** “Original” leads to the page of the reading place, which is not always the first page on screen, because two pages of the book can hold four of the PDF. A turn that is under way counts as done as soon as the reader goes anywhere else: to another place, to the other view or out of the book. A page that is still held does not count.

**The turn.** The page is folded, not swung. The fold is the line in the middle between the corner and the place it was pulled to. Everything beyond it is the back of the leaf, mirrored on that line. A box that ends at the fold cuts the page and turns with it, and a second box inside turns the page back. So only `transform` and `opacity` change, and text is not painted again. Paper does not stretch, so the corner stays within reach of both ends of the spine. Three soft gradients give the bend, its shine and its shadow. A canvas or WebGL curl was not used: it needs a picture of the page, and the text in it could not be selected, zoomed or read aloud.

One hand moves the page. A finger may start anywhere, a mouse only in the outer part of the margin, because everywhere else it selects text. A selection, a link, an enlarged screen and a vertical movement always win. Escape or a second finger puts the page back. With reduced motion pages change at once, and the setting says why.

**Settings.** `storage/preferences.ts` keeps one record for all books (`reader`) and one for each book (`book:<id>`). Both hold only what was changed, so a better default still reaches everybody who never chose. A book either follows the settings for all books or has its own on top of them. Every field is checked alone when it is read, and a bad one falls back. Each change starts from the stored value and is written in the same transaction, so two tabs do not undo each other. Other tabs hear of it and show it. A device in dark mode gets dark paper until the reader chooses one.

**Paper and app.** The paper belongs to the reader, the theme to the app. Light and sepia paper leave the bars to the theme. Dark paper makes the bars dark as well, because a white bar beside a dark page glares at night. The reader's own two colours are never refused. Below a contrast of 4.5 to 1 the panel says so and offers readable ones. Shadows, edges, small print and the focus outline are worked out from the two.

**Fonts.** Only fonts of the device are used. The choice for dyslexia appears when one of the known fonts is found by measuring, and the panel names it.

**Sound.** The sound of paper is filtered noise that is made when it is first needed. It is off until somebody wants it.

**What was measured.** A turn at 1440 by 900 showed 60 frames a second on an Intel UHD 620 with the processor fully loaded by other work. Without a graphics card, as in the browser tests, it is about 15, because the two turning boxes are painted by the processor. A turn takes the same time in both cases. On an overloaded computer Chromium can stop giving animation frames for five to seven seconds while the page is visible, and a turn that waits for them is stuck as long. So a timer ends a turn 0.8 seconds after its planned end at the latest. Under the same load 15 of 20 runs had a stuck turn without the timer, and none of 20 with it.

Open: no test on a real phone or tablet, with a real screen reader, or with Safari's full screen. Opening a panel on a wide window changes where pages end while it is open. Some readers may prefer it over the margin.
