# Engineering status

## M0 foundation

The pnpm workspace, strict TypeScript, lint, Vitest, Vite build and Playwright production smoke are in place. The lab at `/app` checks a dedicated worker round trip and write/read with cleanup in IndexedDB and OPFS. Secure context, Canvas 2D, WebAssembly and the service worker API are also checked. See [ADR 0001](adr/0001-browser-workspace.md) and the [fixture manifest](../fixtures/README.md).

### Evidence

Cloud Linux, Node 24.22.3, pnpm 11.25.0, Chromium 156.0.8078.79.

| Command | Observed result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Frozen workspace install passed |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 1 passed |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 1 passed against built output on loopback, with keyboard activation and a 360 px viewport |

GitHub Actions repeats the quality checks. Remote runner results and other browser/device results are pending.

## M2 persistence and import

Books, prepared text, highlights and the reading place stay on the device. See [ADR 0010](adr/0010-stored-books-and-resumable-text.md), [Storage](agents/storage.md) and [Reader](agents/reflow.md).

| Requirement | State |
| --- | --- |
| P01, P21 | A PDF is stored first and then read by byte ranges. Original pages show at once, the text is prepared page by page and goes on after an interruption |
| P22 | Quota, damage, repair, deletion and lasting storage are handled and explained. Without storage a PDF of up to 32 MB can still be read once |
| P10, P15 in part | Highlights and place survive a reload and a new version of the text. Notes, bookmarks and statistics are M5 |
| Password | Asked at each opening and kept in memory only |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-27: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 679 passed. All 156 browser tests passed, but not in one run: on a computer at full load 4 stopped at a time limit and 29 did not start, and those 33 passed when run again.

Not proven: Firefox and WebKit with these changes, Safari, phones, power loss, a really full disk. The 250 MB file peaks at 695 MiB of resident memory, because the reader and the preparation each have it open. That may be too much for a phone. Opening a prepared 1,000-page book takes 6 to 10 seconds.

## M1 feasibility, accepted

Read the [feasibility report](M1_FEASIBILITY_REPORT.md) first. It has the verdict, measurements, known limits and the decisions the owner needs to make. The owner merged M1 on 2026-12-26.

| Area | State | Handoff | Decision |
| --- | --- | --- | --- |
| PDF source view | Works, 600-dpi scans included | [Fixtures](agents/pdf-fixtures.md) | [0002](adr/0002-local-pdf-inspection.md) |
| Text recognition | Works on synthetic scans. Real old scans have many errors | [OCR quality](agents/ocr-quality.md) | [0003](adr/0003-local-english-ocr.md), [0006](adr/0006-ocr-coordinates-and-thresholds.md) |
| Reconstruction | Mostly reliable for modern prose. Not for mathematics, poetry and old scans | [Reconstruction](agents/reconstruction.md) | [0005](adr/0005-hybrid-reconstruction.md) |
| Reader | Works in desktop browsers | [Reflow](agents/reflow.md) | [0007](adr/0007-pagination-and-page-turn.md) |
| Storage | Works in Chromium and Firefox | [Storage](agents/storage.md) | [0008](adr/0008-staged-local-storage.md) |
| Dictionary | Works offline | [Dictionary](agents/dictionary.md) | [0009](adr/0009-english-dictionary-pack.md) |
| Offline use and updates | Works in Chromium | [Storage](agents/storage.md) | [0004](adr/0004-offline-lab-cache.md) |

### Evidence

Windows 10, Node 24.22.1 (the pinned version is 24.22.3), pnpm 11.25.0, 2026-12-25.

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 662 passed |
| `pnpm test:e2e`, Chromium 161 | 136 passed |
| Same suite in Firefox 162 and Playwright WebKit 27.2 | Run before the last two rounds of fixes, on `3d427d6`: 215 passed, 37 failed, 2 skipped. The causes checked were test tools: no OPFS in Playwright WebKit on Windows, Chromium-only quota control, an offline switch that does not reach the Firefox service worker. One is real: WebKit downloads files again after an interrupted update |
| `pnpm audit --audit-level high` | No known vulnerabilities |

The Quality workflow is switched off in the repository, so GitHub has not repeated these checks. Independent QA and UI reviews are recorded in [M1 review](agents/m1-review.md).

## Requirement traceability

This table tracks full acceptance separately from the M1 evidence. All release acceptance scenarios remain pending.

| PRD IDs | Acceptance scenarios | Milestones | Evidence so far |
| --- | --- | --- | --- |
| P01, P11, P21 | T01, T07 | M1, M2, M5 | Staged import, duplicates, cancel, recovery, 250 MB and 1,000 pages |
| P02, P06, P07 | T02, T03 | M1, M3, M4 | Selective OCR, hybrid reflow, original view, coverage ledger |
| P05, P19, P23 | T02, T12, T15 | M1, M6, M7 | Offline restart, repair and a version change. No onboarding |
| P08, P10 | T04, T06 | M1, M2, M5 | Stored highlights and position, anchored to the original page and the quoted words. No notes or correction |
| P09, P12, P18 | T05, T15 | M1, M4 | One page, two pages, scroll, page turn, text settings |
| P13 | T09 | M6 | Pending |
| P14 | T08 | M1, M6 | Offline English dictionary. No search |
| P15 | T10 | M5 | Pending |
| P16, P22 | T11, T13 | M2, M7 | Quota, damage and fallback handling. No backup |
| P03, P25 | T14 | M1, M8 | No outside requests observed in browser tests |
| P04 | T13 | M0, M1, M8 | Three desktop browser engines. No real Safari or phone |
| P17, P26 | T07, T15 | M5, M6 | Pending |
| P20, P24, P28 | T16 | M0, M1, M8 | Workspace, quality checks, first benchmarks, strict content policy tried |
| P27 | T17 | M1, M8 | Pending |

## Next work

1. The owner answers the open decisions of the [feasibility report](M1_FEASIBILITY_REPORT.md).
2. Try one real iPhone and one real Android phone.
3. Continue with M3, reconstruction.
4. Continue reconstruction with the open findings V5 to V10 and T10 to T12 in the [M1 review](agents/m1-review.md).
