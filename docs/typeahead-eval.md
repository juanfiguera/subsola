# Type-ahead evaluation

An offline harness that types a fixed set of realistic searches into the search box's type-ahead,
one character at a time, through the branch's own code, and scores what comes back. It runs
against whatever `suggestAddresses` (and `suggestInstant`, once a branch has it) the checkout has,
so the same command measures before and after a change.

## Running it

```sh
pnpm eval:typeahead                       # online: fetches what isn't cached yet
pnpm eval:typeahead --offline             # never touches the network; uncached calls answer empty
pnpm eval:typeahead --offline --replay-latency --no-enter   # cached answers wait as long as the network did
pnpm eval:typeahead --validate            # checks every expected address is in tonight's index
pnpm eval:typeahead --only typo           # one category, or one query id
```

- Queries: `tests/typeahead/queries.json` (166 queries). Runner: `tests/typeahead/eval.ts`.
  Scoring: `tests/typeahead/score.ts`, unit-tested in `score.test.ts` (part of `pnpm test`; the
  eval itself is not).
- Everything fetched is cached in `.typeahead-eval/cache/` (gitignored), and each run writes
  `.typeahead-eval/results/<time>.json` and `latest.json` with every query's top rows, Enter
  result and per-keystroke timings.
- Network policy: data.subsola.com at most 2 requests at once, every other host (the cities'
  lookups) 1 at a time; 429 and 5xx retry with backoff (Retry-After honored); only stable answers
  (2xx, 400, 404, 410) are cached. A second run makes zero requests.
- `TYPEAHEAD_INDEX_URL` points the index somewhere else (a local build).

## Method

**Typing.** Each query starts a fresh visit: a new address index with nothing in memory, the map
on 1 Times Square (the page's default street) unless the query sets `current` (the ambiguous
ones put the map in the city meant). Each keystroke is treated as a pause long enough for the
debounce to fire, so the runner calls the type-ahead exactly as `createSuggestionRequests` would:
text trimmed, nothing asked under `MIN_CHARS`, a trailing space asks nothing new. `MIN_CHARS`,
`DEBOUNCE_MS` and `SUGGESTION_LIMIT` are read from the code under test. If the branch exports
`suggestInstant`, it is called on every keystroke with `(text, current, limit, index, near)`
and its rows count from the moment they exist; adjust `InstantSuggest` in `eval.ts` if its shape
differs.

**Scoring.** A query names its city and, where it applies, house number, street (or a list of
acceptable streets), borough, both streets of a corner, or a point for a landmark. Streets are
compared after the harness's own normalizing (`canonicalStreet`, independent of the engine's so
a change to the engine can't move the yardstick): directions, suffixes, spelled ordinals,
ordinal endings and zero padding all fold to one spelling.

- **hit@1 / hit@5**: the answer is in the top 1 / top 5 rows when typing ends.
- **Keystrokes to correct**: characters typed when the answer first appeared in the top 5
  (median over queries that got there), and the same as a share of the query's length.
- **Enter lands right**: what `loadStreet` in main.ts does with free text today, replayed: a
  corner goes to `searchCorners`, anything else to `geocodeAnywhere`, then `outsideCoverage`.
  Right means the right city and borough and the right address, street, corner, or (for a
  landmark) a point within the query's radius.
- **Uncovered places** (Boston, Jersey City, Miami Beach...): right means no covered row passed
  off as an answer (nothing, or a row flagged `uncovered`), and Enter ends in the coverage miss.

**Gold labels.** `--validate` checks every expected house number and street against the live
index, so a query can't fail because the data lacks the address. Four first-choice landmarks
were not in the index and were swapped for ones that are: 20 W 34 St (Empire State), 121 N
LaSalle St (Chicago City Hall), 111 S Michigan Ave (Art Institute), 24 Willie Mays Plaza
(Oracle Park). That is a data finding in its own right: those addresses can't be found by
type-ahead today.

## Baseline (main at b36f870, 2026-12-20)

166 queries: 101 New York (61%), 54 in the other ten cities, 11 outside coverage.

| | n | hit@1 | hit@5 | Enter lands right | median keystrokes to correct | median share typed |
|---|---|---|---|---|---|---|
| **All** | 166 | 60% | 66% | 70% | 6.0 | 38% |
| New York | 101 | 54% | 62% | 76% | 6.0 | 40% |
| Other covered cities | 54 | 67% | 69% | 61% | 7.0 | 35% |
| Uncovered places | 11 | 82% | 82% | 64% | n/a | n/a |

**By category**

| | n | hit@1 | hit@5 | Enter lands right | median keystrokes to correct | median share typed |
|---|---|---|---|---|---|---|
| full_address | 29 | 83% | 90% | 79% | 6.0 | 39% |
| address_with_place | 26 | 69% | 73% | 81% | 7.0 | 23% |
| bare_street | 8 | 88% | 100% | 100% | 3.0 | 27% |
| partial_street | 9 | 56% | 78% | 33% | 5.0 | 50% |
| wrong_order | 6 | 67% | 83% | 67% | 10.0 | 59% |
| ordinal | 10 | 40% | 40% | 100% | 6.5 | 37% |
| abbreviation | 10 | 60% | 60% | 60% | 4.0 | 39% |
| typo | 11 | 0% | 0% | 18% | 5.5 | 32% |
| landmark | 13 | 31% | 38% | 69% | 5.5 | 50% |
| corner | 15 | 87% | 93% | 87% | 14.5 | 71% |
| apartment | 6 | 0% | 0% | 100% | 6.5 | 32% |
| ambiguous | 12 | 50% | 50% | 42% | 5.0 | 49% |
| uncovered | 11 | 82% | 82% | 64% | n/a | n/a |

Keystrokes to correct counts only queries that got there, so a category with few hits (typo)
shows the few that briefly matched mid-word, not a good result.

**Latency per keystroke** (replayed network latency, the closest to a browser this harness gets)

| | p50 | p90 |
|---|---|---|
| First rows after the third character (manifest + file, then filter) | 222 ms + 220 ms debounce = **442 ms** | 428 + 220 = **648 ms** |
| Any keystroke that fetched something (index file or a city's lookup) | 150 + 220 = 370 ms | 242 + 220 = 462 ms |
| Keystroke answered from memory | 3 + 220 = 223 ms | 6 + 220 = 226 ms |

Compute alone, from the cache at disk speed: 2.2 ms p50, 4.3 ms p90 per warm keystroke. Nearly
all of a warm keystroke's wait is the debounce.

**Network.** The cold run (empty cache, 166 queries with Enter) made **1,518 requests** in 5 min
24 s: 607 to data.subsola.com and 911 to the cities' services, with no 429s, no retries and no
failures. Times observed when first fetched: data.subsola.com p50 169 ms, p90 272 ms; city
services p50 143 ms, p90 328 ms. Every run after that made zero requests and gave identical rows.

## What the misses say

- **Typos get nothing** (0 of 11): prefix matching only. "brodway", "233 brodway", "mdison ave".
- **Apartment and suite suffixes get nothing** (0 of 6), although Enter lands right on all six.
- **A whole word typed in full breaks the match**: "200 Central Park West" and "10 Richmond
  Terrace" find nothing, because only words before the last are shortened and the index says W
  and TER. "350 fifth avenue", "5th ave" and "2nd ave" miss the same way.
- **The city after a space instead of a comma** ("1 Centre St New York NY", "1000 4th ave
  seattle wa", "601 biscayne blvd miami fl") is read as part of the street and finds nothing.
- **San Francisco pads its ordinals** ("03RD ST"), so "151 3rd St, San Francisco" never matches.
- **Landmarks** (5 of 13 at hit@5): no index rows; New York's GeoSearch rows rarely name the place.
- **Bias by city**: from a fresh visit, "market st", "sunset blvd", "colfax ave" and "commerce
  st" with the map in their city still lead with New York rows, and "boston" offers 987 Boston
  Road. Enter on "476 5th Ave" lands in Brooklyn, not at the library.

## What this harness can't capture

- **Real typing rhythm.** Every keystroke is a pause, so the debounce always fires; a fast typist
  sees fewer intermediate lists. Requests aborted by the next keystroke are not modeled.
- **Browser cost.** Rendering, main-thread contention, phone CPUs and the browser's own HTTP cache
  and connection reuse. Compute times are from Node on a laptop.
- **Live network.** Replayed latency is what each request took once, from one place; Cloudflare
  edge caching, mobile networks and concurrent requests sharing a connection will differ. The
  cold run itself is slowed by the harness's own 2-and-1 request caps.
- **Live data.** The cache freezes the index and the cities' answers on the day it was filled.
  Delete `.typeahead-eval/cache/` to measure against tonight's data (about 1,500 requests).
- **What people actually type.** The query mix is hand-written to match traffic shares (155 of
  169 street loads were New York) and the categories in the type-ahead research, not drawn from
  logs, which keep no search text by design.
- **Which row people pick.** hit@k says the answer was offered, not that it was recognizable;
  a PAD alias like "233 B'WAY" counts as Broadway.
- **Enter in a new UI.** Enter is replayed as today's main.ts does it. If Enter starts taking the
  top row, `pressEnter` in `eval.ts` should follow.
