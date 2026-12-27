# 0014. Paint the scenes with code and make their sound on the device

**Status** Accepted for M6. The reader uses the module in the book view.

P13 asks for four environments with pictures, sound, light and files of the user. All of it must work offline and may not raise a licence question. Stock pictures and recordings would need a check for every file, and recordings are large. So both are our own code.

**Pictures.** `scripts/scenes-render.mjs` paints each scene in Chromium and writes WebP files. Rain, forest and midnight are layered canvas paintings. The library is a small ray tracer, because rows of books need real perspective and light. Each scene has a landscape and a portrait composition, since a phone would show only a third of a landscape picture. Live SVG was not used: blur and thousands of leaves would be painted again on every resize. The script lowers the WebP quality until both compositions and the preview of a scene stay below 150 kB.

**Motion.** Rain, steam, light, mist, dust and stars are HTML and SVG on top of the picture. They change only `transform` and `opacity`, so there is no layout and no script while they run. They are left out when the device asks for reduced motion, has 2 GB of memory or two threads or less, saves data, or runs on a battery at 20% or less. The user can also turn them off.

**Only behind the book.** The original pages are shown without picture and light. They are there to show the file as it looks, and a light would change its colours. The sound plays in both views. The panel says this in one line while the original pages are shown, and a choice made there counts for the book view.

**Sound.** Web Audio plays filtered white noise, short taps, chirps and notes that are computed in the page. Loops have different lengths, and levels wander at random, so the whole does not repeat in a way one would notice. Events are written 12 seconds ahead, so a busy page does not disturb them. No audio worklet is needed, and so no extra script source.

**When it plays.** Only `start`, called from a click, tap or key, makes an audio context. A stored choice or a chosen scene never starts sound alone. Muted, at volume 0 or in a hidden tab, the context is suspended. Leaving the reader closes it. When the device stops the sound, the panel says so, and the next tap or key brings it back.

**Files of the user.** Type and size are read from the first bytes, then the file is really decoded. Pictures are drawn again at 2560 pixels or less. That bounds memory and removes camera data such as the place. Sounds keep their bytes, because browsers cannot write sound files. They are decoded into memory and the end is faded into the beginning. A media element would need less memory but leaves a gap in many formats. The price is a limit of 5 minutes and about 54 MB in stereo.

**Settings.** One versioned object holds the current mix, presets and descriptions of files. The parts of a mix are independent. Reading stored settings repairs each field alone. The files themselves go through a port with `put`, `get` and `remove`.

**Several tabs.** All tabs share one stored object. A change is a function that runs on the stored object in one transaction, never a whole state from memory, so no tab undoes another one. The other tabs hear of it and show it. A file is removed only after the stored settings let go of it, and the clearing of files that nobody names reads the settings in the transaction that deletes.

Open: the defaults show no scene, which the owner may want to change. Paper style is part of the preset in the data model but belongs to the reader settings, so presets do not hold it yet. Sound on real phones was not heard or measured.
