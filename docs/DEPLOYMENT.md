# Production deployment and validation

**State on 2026-12-27: nothing is deployed, and no account exists.** The first part is the release by hand, written for the owner. The build, the asset check and the smoke test against a local server were run. The steps in the Cloudflare dashboard come from its documentation, read on that day, and were not tried. The second part is the policy that was agreed before.

## Release on Cloudflare Pages

### 1. Decide first

- **The final address.** Books live in the browser under one address. After a change of address every reader starts with an empty library and has to move with a backup file. Do not invite anybody to `*.pages.dev` when a domain of your own is planned. Step 4 connects the domain. Choose one name, for example with or without `www`. A second name would be a second library.
- **The address in the preview card.** `og:image` in `apps/web/landing.html` is `/social-card.png`. Most services want a complete address, so put the final one in front of it, and add `<link rel="canonical">`.
- **Pages or Workers.** Cloudflare recommends Workers with static assets for new sites. Pages is still supported, and everything below was written for it. A move later is possible, but the address must stay the same.
- **Git or upload.** With Git every push to `main` goes live. With an upload only you decide. A project that began with uploads cannot be connected to Git later. The steps below use Git.
- **The open points** in `docs/agents/hardening.md`. Never remove `404.html`: without it Pages answers every missing file with the landing page and status 200, and browsers keep that for a year in place of a script.

### 2. Check the version on your machine

Node and pnpm as pinned in `.node-version` and `package.json`. Make a new clone for it. A folder that was cloned on Windows before `.gitattributes` asked for the same line endings everywhere can still have the old ones, and its build gets another id than the one on the host. `git ls-files --eol` shows them as `w/crlf`. From the commit to release:

```sh
pnpm install --frozen-lockfile
pnpm lint && pnpm typecheck && pnpm test
pnpm build
pnpm check:assets
pnpm audit
pnpm exec playwright install chromium firefox webkit
pnpm test:e2e
```

`check-assets` must end without a problem. It knows the limits of the host and every file that may be shipped. Read the notes of the release for a higher `libraryVersion` in `apps/web/src/storage/library-db.ts`, see "Go back".

### 3. Create the project

Dashboard → Workers & Pages → Create → Pages → connect the repository. Give Cloudflare access to this one repository only.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Build command | `pnpm install --frozen-lockfile && pnpm build && pnpm check:assets` |
| Build output directory | `apps/web/dist` |
| Root directory | empty |
| Variable `SKIP_DEPENDENCY_INSTALL` | `1` |
| Variable `PNPM_VERSION` | `11.25.0` |

Node comes from `.node-version`. A failed asset check fails the build, and a failed build is not published. The app needs no secret and no other variable.

### 4. Connect the domain

The project already answers at `<project>.pages.dev`. Without this step it stays the only address. If that is the final address on purpose, only point 5 and, in step 5, Web Analytics concern you. All other settings here and in step 5 belong to a domain of your own.

1. **Bring the domain to Cloudflare.** Add it as a site in the same account, and enter the name servers that Cloudflare names at the company where the domain was bought. For `example.org` itself this is a must. A name such as `read.example.org` would also work with a `CNAME` record at another provider, but then the requests do not pass through the settings of step 5 and of point 3.
2. **Give it to the project.** Workers & Pages → the project → Custom domains → Set up a custom domain → enter the name → Continue, and confirm the DNS record. Do it here and not only with a DNS record made by hand, because that ends in error 522. If the domain has CAA records, they must allow the authorities that Cloudflare uses. Wait until the domain is listed as active and `https://` opens the landing page.
3. **Lead `http://` to `https://`.** In the settings of the domain: SSL/TLS → Overview, the encryption mode must not be "Off", or the next switch is hidden. Then SSL/TLS → Edge Certificates → Always Use HTTPS: on. `Strict-Transport-Security` cannot do this on a first visit, because browsers only listen to it over `https://`. Without `https://` browsers switch off the private file storage and the offline use that the app needs.
4. **Close the old address, before anybody is invited.** `<project>.pages.dev` goes on showing the whole app. A library that is started there stays there, and nothing connects it with the one at the domain. Forward it: Bulk Redirects → create a list with source `<project>.pages.dev`, target `https://` and the domain, status 301, and the options Preserve query string, Subpath matching and Preserve path suffix. Then create the rule that uses the list, because the list alone does nothing. Leave "Include subdomains" off, or the previews of step 7 are forwarded as well. A `www` name is forwarded in the same way and needs a proxied DNS record.
5. **Previews** (`<branch>.<project>.pages.dev`) are public too, and each has a library of its own. The project → Settings → General → Enable access policy asks for a sign-in there. `check-assets --site` cannot pass that sign-in, so switch it on after the test of a preview, or leave it off and share no such address.

If somebody already has a library at `*.pages.dev`, they need to save a backup there **before** the address is forwarded, and restore it at the domain. Afterwards the page that could save it does not open any more. A browser that saved the app for offline use goes on opening it at the old address, without updates.

### 5. Settings that would break the app

The offline setup compares every file with its SHA-256. A host that changes one letter of a page makes the setup fail for everybody. For the domain of step 4, in the dashboard:

- Email Address Obfuscation: off. It is on by default.
- Rocket Loader, Web Analytics and any "speed" option that rewrites HTML: off.
- Bot Fight Mode and JavaScript Detections: off. They add a script, which the policy of the app would also block.
- No Cache Rules, no Page Rules for caching, no Workers in front of the site.

`_headers` also sends `no-transform` with the pages, which stops the obfuscation and the script of JavaScript Detections. The settings are the first line, the header is the second.

### 6. Headers and limits

`apps/web/public/_headers` is copied into the build. It sets the content security policy, `nosniff`, no referrer, no camera, microphone or location, HTTPS for a year, one year of caching for `/assets/*` and none for the pages and the offline worker. Do not repeat headers in the dashboard. `Strict-Transport-Security` cannot be taken back quickly: browsers insist on HTTPS for a year after the last visit.

| Limit of the free plan | Allowed | This build |
| --- | --- | --- |
| Files | 20,000 | about 560 |
| Size of one file | 25 MiB | 3.7 MiB |
| Header rules | 100 | 8 |
| Letters in one header line | 2,000 | below 500 |
| Builds a month | 500, one at a time, 20 minutes each | |

A first visit loads the landing page only. The offline setup loads all files, about 26 MiB for each reader and again what changed after an update.

### 7. Smoke test

First on the preview address of a branch, then on the final one. `check-assets --site` needs the same build on your machine, made from the same commit.

```sh
node scripts/check-assets.mjs --site https://the-final-address.example
```

It asks for every file, compares it byte for byte, and checks the policy, the caching and the answer for missing files. What it says about files that differ has one of two causes:

- **Pages and `/reader-lab-sw.js` differ.** It is another build. The id of a build stands in every page and in the worker, so one file that is not the same changes them all. Compare `app-build` in the source of `/app` with the build on your machine. Then look for another commit, another version of Node or pnpm, or a folder with old line endings, see step 2.
- **Only pages differ.** The host changes them on the way: a setting of step 5 is on.

Then by hand, in a fresh browser profile:

1. `http://` leads to `https://`, and `<project>.pages.dev` leads to the domain. `/`, `/app`, `/help`, `/privacy` and `/licences` open directly.
2. Add a PDF, read, turn pages, mark a sentence, write a note. Reload: all of it is there.
3. Settings → Offline → "Save for offline use" ends with "Ready to use offline".
4. Switch the network off, close the tab, open `/app` again. Read, search and look up a word. Recognise the text of one scanned page.
5. Make a backup, open the site in another profile, restore it there.
6. The network panel of the browser shows no request to another address during all of this, and the console no message about the policy.
7. Repeat 2 to 4 on a real iPhone and a real Android phone. No test on this machine replaces that.
8. After the second release: a tab of the old version offers the update, and its library is still there afterwards.

Write down the commit, the date, the build id (`app-build` in the source of `/app`) and the results.

### 8. Go back

Workers & Pages → the project → Deployments → the last good production deployment → ⋯ → Rollback to this deployment. It takes effect at once. Then revert the commit on `main`, because the next push would publish the fault again.

- **Never go back across a higher `libraryVersion`** (now 3). An older app refuses a newer library. Nothing is lost, but nobody can open a book until the newer version is back. Repair forwards instead.
- Readers with saved offline files get the older version as an update, the next time they are online.
- Cloudflare keeps deployments for 30 days, plus the latest 100 and the current one. Keep the tag of each release in Git as well.
- After it, run the smoke test again.

### Sources, read on 2026-12-27

[Limits](https://developers.cloudflare.com/pages/platform/limits/) · [build image](https://developers.cloudflare.com/pages/configuration/build-image/) · [build settings](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [serving pages](https://developers.cloudflare.com/pages/configuration/serving-pages/) · [headers](https://developers.cloudflare.com/pages/configuration/headers/) · [rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/) · [direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) · [forwarding `*.pages.dev`](https://developers.cloudflare.com/pages/how-to/redirect-to-custom-domain/) · [options of a bulk redirect](https://developers.cloudflare.com/rules/url-forwarding/bulk-redirects/reference/parameters/) · [previews](https://developers.cloudflare.com/pages/configuration/preview-deployments/). Read the limits again before the release.

# Policy
## Hosting and environments
Confirmed: Cloudflare static hosting + GitHub repository (planned as private, public since then). Proposed: Cloudflare Pages static build (or equivalent Workers Static Assets if verified appropriate), production domain TBD. Preview/staging separate origin and test data; production origin chosen before friends/public import real libraries, because storage is origin-specific. Do not switch domains without explicit export/import migration guide. No server for book operations. No deployment, purchase or repository publication without owner authorization.
- Build reproducibly with pinned Node/pnpm versions, pnpm frozen lockfile, actual workspace commands; proposed root scripts lint, typecheck, test, test:e2e, build, preview, check:assets. Web app output directory from verified Vite config (e.g. apps/web/dist). Include static landing metadata (title/description, OG, favicon, canonical once domain confirmed), privacy/help pages and routes; test direct /app deep links and offline navigation; do not rewrite missing assets to HTML. Serve correct MIME for JS/WASM/worker/model data; HTTPS and audited CSP/security headers. 
- Serve essential assets via content-hashed names and versioned pack manifests; immutable caching for hashed files; update-aware index/manifest/SW caching. Separate old compatible assets until existing sessions can update safely. Cloudflare Pages documentation currently lists single asset max 25 MiB; recheck official limits before deployment and inventory actual pack/media sizes. Split large packs safely or use owner-approved controlled public static storage (e.g. R2) with explicit CORS/integrity, not for user PDFs. Avoid unplanned costs: monitor asset bandwidth/build limits and confirm approval for paid services. 
- CI GitHub Actions (or equivalent) on PR and main: lint/typecheck, tests, production build, asset manifest/license checks, security audit, E2E with offline network blockade; ensure pinned actions/minimal permissions/no credentials in client. Stage deploy preview; production gated by main/tag and explicit owner approval. Verify production build artifacts not dev server. Save release manifest, commit SHA, version, benchmark report and rollback notes. Run smoke: HTTPS, direct routes, installed offline, OCR, dictionary, source/reflow, backup, update and consent.
- Rollback: keep prior compatible artifacts, verify DB migrations are backward-compatible or block downgrade safely; no data reset. Communicate update/known issue; if risk of data loss pause release and prioritize repair. Staging distinct service worker scope/origin, test migration from older production build using fixtures.

## Optional online feedback and analytics
As built, see [ADR 0018](adr/0018-feedback-and-analytics.md): there is no collector and no analytics. Feedback is written in the app and passed on by the reader: copied, saved as a file or put on the public issue page. The rest of this section applies only if the owner decides for a collector.

No account, auth/database/content backend required. Proposed online-only minimal transport (Cloudflare Function/Worker or a privacy-respecting form endpoint) for user-reviewed feedback and consented aggregated metrics. Owner must approve collector/destination, retention, budget and policy before enabling sends; never let an agent silently add an analytics SDK. Build in-app form/draft and diagnostics preview, explicit submit, accurate success/failure, offline export/copy fallback. If no endpoint yet, show copy/export and approved support link rather than claim remote submission; for launch, owner selects delivery destination and verifies successful feedback path. Analytics off by default; opt-in, revoke, aggregate only, schema and abuse safeguards per SECURITY.md. If collector unapproved leave analytics disabled (consent UI must accurately state behavior); opt-in metrics rollout only with owner approval. Web hosting may log request metadata; disclose applicable practices. No external content requests for any core feature.
## Pilot and public beta
1. Internal acceptance and fixture validation (M8): verify TESTING.md release gates, accessibility, low-end devices, recovery.
2. Owner and ~10–20 invited friends (suggested, not a fixed requirement): include novel readers/students, Android/iOS/desktop, users with scans and complex textbooks. Ask them to import their own local books; do not collect PDFs unless user explicitly provides a separate licensed debugging sample. Use real feedback on onboarding, reconstruction, page flip, performance, notes and repeat reading. Collect only voluntary diagnostics.
3. Fix critical issues, repeat regression and benchmarks, publish beta only with owner approval. Clear messaging: offline setup, browser storage limitations, fallback for complex PDFs, backup guidance, no guaranteed universal reconstruction. Provide privacy notice and support contact; name/domain not final until owner decides.
4. Track qualitative satisfaction, successful import/read starts, reflow usage vs original, voluntary aggregate repeat days/session duration, errors and feature requests. No target adoption percentage agreed; propose launch cohort and evaluation window (e.g. 2–4 weeks) to owner. Gather sufficient evidence of repeat use and positive feedback, weigh blockers. Native expansion requires owner decision and evidence; Windows/macOS then mobile distribution considered, not promised. Monetization later.
## Operational runbook
Report errors without source contents, collect opt-in metrics and human feedback, triage severity (P0 data loss/security/offline failure -> stop release/fix; P1 core reliability -> prioritize; P2 polish), track release issues/versions, test fixes against fixture corpus. Monitor deployed static availability, asset integrity and build/hosting usage. Maintain security updates, dependency license register, migration and rollback docs. Document support matrix and known limitations on help page. 
## Technical references (verify current versions during implementation)
- Cloudflare Pages limits: https://developers.cloudflare.com/pages/platform/limits/
- Cloudflare static assets redirects: https://developers.cloudflare.com/workers/static-assets/redirects/
- PDF.js official project/API: https://github.com/mozilla/pdf.js and https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html
- Tesseract.js local dependencies: https://github.com/naptha/tesseract.js/blob/master/docs/local-installation.md
- Service Workers: https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
- OPFS: https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system
- Browser storage quotas: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- Future Tauri frontend: https://v2.tauri.app/start/frontend/vite/
