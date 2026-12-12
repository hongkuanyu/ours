# OURS Invariants and Property Tests

This document records the invariants extracted from bugs that have been fixed in OURS. The goal is not to claim that a browser application can be fully formally verified. The goal is to make every testable rule explicit, test it against generated inputs, and use exhaustive enumeration where the domain is finite.

## Verification levels

- **Exhaustive**: every value in a finite domain is checked.
- **Property**: a seeded generator checks thousands of inputs.
- **Integration**: the real DOM, localStorage, IndexedDB, Service Worker, and router are exercised in a browser.
- **Model**: a small independent reference implementation is checked. This is not a mathematical proof of the production JavaScript.
- **Observed**: covered by a targeted regression flow but not yet reduced to a generator.

## Invariants

| ID | Invariant | Verification |
|---|---|---|
| R1 | Every known route and legacy alias resolves to one of `today`, `plans`, `memories`, `life`, `us`. Canonicalization is idempotent. | Exhaustive: 22 route tokens |
| R2 | A relationship record has a non-empty ID and title, a known type, and a real calendar date. | Property + browser integration |
| R3 | Relationship record IDs are unique even if a damaged backup contains duplicates. | Property + browser integration |
| R4 | Relationship records are ordered by date descending and then by update time descending. | Property + browser integration |
| R5 | A relationship record list is idempotent under normalization. | Property |
| D1 | The next annual occurrence of a real date is never in the past and is at most 366 days away. | Exhaustive: 146,463 dates from 2000–2400 |
| D2 | February 29 falls back to February 28 in non-leap years. | Exhaustive date domain |
| B1 | Exporting and importing a JSON backup preserves record values. | Property + browser integration |
| B2 | A relationship log survives backup round-trip without semantic change. | Browser integration |
| Q1 | The offline upload queue contains at most one pending mutation per record key and keeps the latest value. | Property |
| Q2 | A stale base version never overwrites a newer cloud record. | Property |
| Q3 | Replaying the same mutation ID is idempotent and does not increment the version twice. | Property |
| U1 | Only `http:` and `https:` URLs are accepted as external links. | Property |
| N1 | A push target route contains only `[a-z0-9_-]`, is non-empty, and is at most 30 characters. | Property |
| N2 | Notification title and body are bounded to 80 and 160 characters. | Property |
| I1 | ICS text escaping removes raw line breaks and escapes commas and semicolons. | Property |
| V1 | No horizontal document overflow occurs at generated widths from 320px to 1440px across all five main routes. | Browser integration: 120 combinations |
| V2 | The document contains no duplicate element IDs. | Browser integration |
| P1 | First paint does not render dishes, gift shelves, preference shelves, shared todos, or calendars until their route is visited. | Browser integration |
| S1 | The production Service Worker precaches both bundle files and all runtime assets with a content-derived cache name. | Build verification |

## Counterexamples found while adding the tests

### 1. Duplicate relationship IDs

The property generator produced a corrupted relationship array with the same ID twice. The previous normalizer preserved both, making edit/delete targeting ambiguous. Production now deduplicates deterministically by retaining the first normalized occurrence.

### 2. Non-calendar dates

The generator produced `date: "bad"`. The previous normalizer checked only that the field was non-empty. Production now validates the `YYYY-MM-DD` shape and verifies the date by round-tripping through a local calendar date.

Whitespace-only IDs and titles were also found to survive trimming and were fixed by filtering after normalization.

## Running the checks

```powershell
npm test
```

This runs the 169,985-case model/property suite, source verification, production bundle build, and build-artifact verification.

The browser property suite currently runs 240 generated integration cases and requires the local server plus Playwright CLI:

```powershell
npx --yes --package @playwright/cli playwright-cli -s=ours-properties open "http://127.0.0.1:4192/?browser-properties=1#/today" --browser msedge
npx --yes --package @playwright/cli playwright-cli -s=ours-properties --raw run-code --filename tests/property/browser-properties.js
```

## Limits

- CSS layout is sampled across generated widths, not proved for every possible font, zoom level, browser engine, or device safe area.
- Network timing, Supabase, Web Push, and platform notification delivery are integration/environment concerns and cannot be proved from static code.
- The reference models intentionally stay small and are cross-checked against browser integration tests, but they are not a machine-checked proof of the entire production bundle.
- “No regressions” is verified only over the checked invariants and existing regression flows. It is not a universal proof that no unspecified input can fail.