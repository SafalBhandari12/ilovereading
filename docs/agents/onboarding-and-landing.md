# Tour, settings and landing page

**Role** `search`
**Scope** P17 and P19 in M6: tour, settings page, landing page, static pages, icons.

## Tour

- `onboarding/tour-invite.tsx`, default export `TourInvite`: offers the tour in the library until it was started or declined. The tour never opens by itself. Place it where it stays mounted while a book is added.
- `onboarding/tour-button.tsx`: `TourButton({ start, resume?, className? })` opens the tour. The settings use it.
- The state is the preference `onboarding`: `{ version, status: 'new' | 'left' | 'done', step }`. An offer that is answered in one tab goes in all of them.
- Step 3 really adds a book. The other steps are for trying only and save nothing. The three definitions are copied word for word from the dictionary pack.

## Settings

`settings-view/settings-view.tsx` lists the sections. Their addresses are `#settings/<id>`: `appearance`, `reader`, `library`, `offline`, `packs`, `backup`, `storage`, `privacy`, `accessibility`, `help`, `feedback`, `diagnostics`, `about`. Other parts of the app link to them, so keep the ids. The sections for offline use, backup and reading come from the folders of their owners.

`diagnostics.ts` writes the text that a person can copy. It holds counts and versions only. A test looks for names of books in it.

## Pages outside of the app

| File | Address |
| --- | --- |
| `apps/web/landing.html`, `apps/web/landing/` | `/` |
| `apps/web/public/{help,privacy,licences}.html` | `/help`, `/privacy`, `/licences` |
| `apps/web/public/404.html` | Every address without a page. The host sends it with status 404, so it is not saved for offline use |
| `apps/web/public/site.css` | Style of all five. The colours are copied from `src/style.css` |
| `apps/web/public/manifest.webmanifest` | Starts at `/app` |

They have no script. `pnpm dev` does not serve the short addresses of the static pages, only `/help.html`. The finished build does.

`og:image` has no domain, because there is none yet. Most services need a full address, so add the domain to it after the launch.

## Pictures

```sh
node scripts/icons-render.mjs       # PNG icons from public/icons/icon.svg
pnpm build
node scripts/landing-pictures.mjs   # pictures of the landing page, from the running app
pnpm build                          # with the new pictures
```

Take the pictures again when the look of the app changes. The books in them are made by `scripts/pictures/books.mjs` from opening passages in the public domain. The passages were typed in and not compared with an edition.

## Tests

`tests/onboarding.spec.ts` covers the tour, the invitation (on its own test page), the settings and the static pages. The time to the largest picture is measured on loopback, so it says nothing about a real connection.
