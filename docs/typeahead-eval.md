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
pnpm eval:typeahead --cities nyc,dal,dc   # only queries whose answer is in these cities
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
- `TYPEAHEAD_INDEX_URL` points the index somewhere else. For files not yet published, run the
  dev-only proxy (`tests/typeahead/indexProxy.ts`): it serves a local build's files where they
  exist, everything else from data.subsola.com through the same disk cache (keyed by the live
  URL, so nothing cached is fetched again), and the live manifest with the local `streets` added.

  ```sh
  pnpm exec tsx tests/typeahead/indexProxy.ts --local <build>/data/addresses/v1 --port 8799
  TYPEAHEAD_INDEX_URL=http://localhost:8799 pnpm eval:typeahead --offline
  ```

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

|                      | n   | hit@1 | hit@5 | Enter lands right | median keystrokes to correct | median share typed |
| -------------------- | --- | ----- | ----- | ----------------- | ---------------------------- | ------------------ |
| **All**              | 166 | 60%   | 66%   | 70%               | 6.0                          | 38%                |
| New York             | 101 | 54%   | 62%   | 76%               | 6.0                          | 40%                |
| Other covered cities | 54  | 67%   | 69%   | 61%               | 7.0                          | 35%                |
| Uncovered places     | 11  | 82%   | 82%   | 64%               | n/a                          | n/a                |

**By category**

|                    | n   | hit@1 | hit@5 | Enter lands right | median keystrokes to correct | median share typed |
| ------------------ | --- | ----- | ----- | ----------------- | ---------------------------- | ------------------ |
| full_address       | 29  | 83%   | 90%   | 79%               | 6.0                          | 39%                |
| address_with_place | 26  | 69%   | 73%   | 81%               | 7.0                          | 23%                |
| bare_street        | 8   | 88%   | 100%  | 100%              | 3.0                          | 27%                |
| partial_street     | 9   | 56%   | 78%   | 33%               | 5.0                          | 50%                |
| wrong_order        | 6   | 67%   | 83%   | 67%               | 10.0                         | 59%                |
| ordinal            | 10  | 40%   | 40%   | 100%              | 6.5                          | 37%                |
| abbreviation       | 10  | 60%   | 60%   | 60%               | 4.0                          | 39%                |
| typo               | 11  | 0%    | 0%    | 18%               | 5.5                          | 32%                |
| landmark           | 13  | 31%   | 38%   | 69%               | 5.5                          | 50%                |
| corner             | 15  | 87%   | 93%   | 87%               | 14.5                         | 71%                |
| apartment          | 6   | 0%    | 0%    | 100%              | 6.5                          | 32%                |
| ambiguous          | 12  | 50%   | 50%   | 42%               | 5.0                          | 49%                |
| uncovered          | 11  | 82%   | 82%   | 64%               | n/a                          | n/a                |

Keystrokes to correct counts only queries that got there, so a category with few hits (typo)
shows the few that briefly matched mid-word, not a good result.

**Latency per keystroke** (replayed network latency, the closest to a browser this harness gets)

|                                                                      | p50                                   | p90                    |
| -------------------------------------------------------------------- | ------------------------------------- | ---------------------- |
| First rows after the third character (manifest + file, then filter)  | 222 ms + 220 ms debounce = **442 ms** | 428 + 220 = **648 ms** |
| Any keystroke that fetched something (index file or a city's lookup) | 150 + 220 = 370 ms                    | 242 + 220 = 462 ms     |
| Keystroke answered from memory                                       | 3 + 220 = 223 ms                      | 6 + 220 = 226 ms       |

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
- **Enter.** With nothing highlighted, Enter is replayed as the branch does it: the row its own
  `enterPick` takes (loaded with `geocodeIn`, as a pick), else the typed text through
  `geocodeAnywhere`. Main has no `enterPick`, so its Enter is always the text.

## After, step 1: the new type-ahead (feat/type-ahead at ebaaa5a, 2026-12-21)

The new engine adds street lists answered from memory (`suggestInstant`, no debounce), word and
typo matching, places, and an Enter that takes a confident top row. Street lists are not on
data.subsola.com yet; local builds exist for New York, Dallas and DC only, so this was run
through the index proxy above. The local build's address files and key lists match the live
ones (checked on the manifest and four files), so only the street lists differ from production.

Two ways to read it:

- **(a) As is**: all 166 queries. Eight cities have no street list and fall back to today's path.
- **(b) Rollout**: the 114 queries whose answer is in New York, Dallas or DC, to show what the
  rest should look like once every city has its list.

Before-numbers here are main's engine run through the same harness and scorer as the after-run.
Fixing the scorer for the new row kinds folded one more PAD alias ("GD CONCOURSE" is Grand
Concourse), which moved main's hit@1 from 60% to 61%; nothing else changed for main.

|                                      | hit@1   | hit@5   | Enter lands right | median keystrokes to correct |
| ------------------------------------ | ------- | ------- | ----------------- | ---------------------------- |
| (a) All 166, before                  | 61%     | 66%     | 70%               | 6.0                          |
| (a) All 166, **after**               | **86%** | **90%** | **82%**           | 7.0                          |
| (b) NYC, Dallas, DC (114), before    | 57%     | 62%     | 75%               | 6.0                          |
| (b) NYC, Dallas, DC (114), **after** | **93%** | **95%** | **88%**           | 6.0                          |

The median keystroke count rose in (a) because harder queries (ordinals, apartments, typos) now
get there at all, near the end of what they type, and they join the median. In (b) it is level
while the hit rate went from 62% to 95%; rows now show from the first character instead of the
third.

**By category**, hit@5 (Enter in brackets):

|                    | (a) before  | (a) after   | (b) before  | (b) after   |
| ------------------ | ----------- | ----------- | ----------- | ----------- |
| full_address       | 90% (79%)   | 97% (90%)   | 84% (89%)   | 100% (95%)  |
| address_with_place | 73% (81%)   | 92% (92%)   | 73% (82%)   | 100% (100%) |
| bare_street        | 100% (100%) | 100% (100%) | 100% (100%) | 100% (100%) |
| partial_street     | 78% (33%)   | 100% (89%)  | 75% (38%)   | 100% (88%)  |
| wrong_order        | 83% (67%)   | 100% (100%) | 83% (67%)   | 100% (100%) |
| ordinal            | 40% (100%)  | 100% (100%) | 33% (100%)  | 100% (100%) |
| abbreviation       | 60% (60%)   | 100% (80%)  | 56% (56%)   | 100% (78%)  |
| typo               | 0% (18%)    | 91% (18%)   | 0% (10%)    | 90% (10%)   |
| landmark           | 38% (69%)   | 69% (100%)  | 45% (82%)   | 64% (100%)  |
| corner             | 93% (87%)   | 93% (87%)   | 91% (91%)   | 91% (91%)   |
| apartment          | 0% (100%)   | 100% (100%) | 0% (100%)   | 100% (100%) |
| ambiguous          | 50% (42%)   | 58% (50%)   | 83% (83%)   | 100% (100%) |
| uncovered          | 82% (64%)   | 73% (55%)   | n/a         | n/a         |

Worst three after (a), by hit@5: ambiguous 58%, landmark 69%, uncovered 73% (down from 82%).

**Latency per keystroke** (compute in Node from the cache, plus the debounce the UI adds)

|                                                    | before                                                                 | after                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------- |
| Rows shown, warm keystroke                         | 2.3 ms + 220 ms debounce = 222 ms (p90 224)                            | instant path, no debounce: **0.7 ms** (p90 1.8)      |
| First rows                                         | after the 3rd character, 442 ms p50 / 648 ms p90 with replayed network | from the 1st character, once street lists are loaded |
| Debounced (async) path, warm                       | 222 ms (p90 224)                                                       | 222 ms (p90 226), still 220 ms of debounce           |
| Debounced path, keystroke that fetched             | 220 ms + network (150 ms p50 replayed)                                 | 224 ms p50 from cache (p90 229) + network            |
| Loading the street lists (New York + city in view) | none                                                                   | 28 ms p50 / 33 ms p90, local files, no network       |

The street lists load on focus, before typing. Here they come from local disk, so the 28 ms is
gunzip, parse and preparing New York's 75 KB list, not the fetch. On data.subsola.com, small
index files took 169 ms p50 and 272 ms p90 when first fetched; the street lists are larger and
were never fetched over the network, so their real load time is unmeasured. A person who types
before the lists arrive gets the debounced path, as before.

**Network.** No requests reached data.subsola.com through the proxy: every file came from the
local build or the cache (every proxied read; 0 fetched). The after-runs made **212 requests to
the cities' lookups**, all once and now cached: 131 for type-ahead fallbacks the new engine asks
with different text than main did, and 81 for Enter's row picks (`geocodeIn` with the row's own
query). Five more went to data.subsola.com directly to check the local build against live. No
429s, no retries.

**What --offline changes.** Offline, an uncached city lookup answers empty. With main's cache
only, offline left 179 type-ahead fallbacks empty (24 queries; hit@5 84% instead of 86%) and 119
Enter row picks empty (Enter 27% instead of 82%, since a picked row that can't geocode is a
miss). After filling the cache once online, offline and online give identical results, which is
what the tables above are. A future engine that asks the cities different questions will need
one online run before offline numbers mean anything; the report lists offline misses by host and
query so that is visible.

### Remaining misses in New York, Dallas and DC

Type-ahead misses (not in the top 5):

- `grand concorse`, `grand concourse at 161st`: New York files the street as GRAND CONC, so a
  typo in "concourse" has nothing to match, and the corner search doesn't expand CONC either.
- `empire state building`, `rockefeller center`, `yankee stadium`, `barclays center`: not in
  the places list (src/sources/places.ts). Enter on the text lands right through GeoSearch.

Not the top row:

- `1 Cent`: 1 CENTRAL PARK W ranks above 1 CENTRE ST; both start with what was typed.
- `1515 Young St` (Dallas): the bare street YOUNG ST in Staten Island, the city in view, ranks
  above the confirmed 1515 YOUNG ST in Dallas.

Enter lands wrong:

- Eight typos (`brodway`, `mdison ave`, `233 brodway`, `350 fith ave`, `lexinton ave`,
  `620 atlantc ave`, `canall st`, `209 joralmon st`): the right row is on top but marked as a
  forgiven typo, so not confident, and Enter searches the typed text instead, which misses or
  lands elsewhere (233 Broadway in San Francisco, 620 Atlantic St SE in DC).
- `1 police plz`, `4 penn plz`: Enter takes the right row, but GeoSearch can't find the index's
  spelling ("1 POLICE PLZ, Manhattan"), so the load fails.
- `1 Cent`, `1515 Young St`: Enter takes the wrong top row above (1 Central Park W; 10 Young St,
  Staten Island).

### Worse than before

Eight queries got worse on at least one measure, mostly where one city's street list meets
another city's address:

- **A bare street in the city in view outranks a confirmed address elsewhere**, and Enter takes
  it: `100 Larkin St` (SF) loads 52 Larkin St, Staten Island; `400 Broad St` with the map on
  Seattle loads 112A Broad St, Staten Island; `1515 Young St` above. The typed house number
  isn't on that street, yet the row is confident.
- **Loose typo matches above an exact address**: `78 E Washington St` (Chicago) loads 1444 E
  Street SE in DC; `333 Post St` (SF) shows PONTIAC ST first (Enter still lands right).
- **Uncovered places**: `atlanta` now offers ATLANTIC AVE, and `280 grove st, jersey city, nj`
  loads 280 Grove St in Brooklyn: Enter takes the confident row as a pick, which skips the
  coverage check that caught it before. `boston` still offers BOSTON RD.
- `1 Cent`: Enter used to search the text and land on 1 Centre St.

### Caveats for these numbers

- Only three cities have street lists. (b) is what a full rollout looks like for those three,
  not a measurement of the other eight, whose spellings and sizes differ.
- The street lists and the merged manifest are a local build, not what the nightly will publish;
  if the published files differ, rerun against data.subsola.com.
- The "instant" latency is compute on a laptop in Node. Phones are slower, and rendering isn't
  counted; still, at under 2 ms p90 there is a lot of room under the 50 ms goal.
- Every keystroke is a pause. In the browser, instant rows render on every keystroke and the
  debounced path fires only when typing stops, so the user sees the instant rows almost always.
- The 2.0 median keystrokes for bare streets and landmarks counts instant rows from the first
  character, which main never showed; it measures the new behavior, not a like-for-like speedup.
- New rows are scored by what picking them loads: a street row by its street, a place row by the
  address in its query ("Empire State Building" would count if it loaded 350 5th Ave). Enter
  replays the branch's `enterPick`; a highlighted row, recent searches and the miss state are
  not exercised.

## After, step 2: fixes from the evaluation (feat/type-ahead-fixes, 2026-12-21)

The misses and regressions listed under step 1, fixed in the engine and the Enter rule, then the
same 166 queries run again through the same proxy, scorer and cache. Online and offline gave the
same numbers; the online run made 11 new requests, all to New York's GeoSearch for the new
landmark and Plaza rows, now cached, and none to data.subsola.com.

What changed:

- **A typed house number decides.** With a number typed, a row that confirms it comes before any
  bare street, whichever city is in view, and a bare street is never confident while some row
  has the number. More streets are checked for the number (24, not the 6 shown), so one in
  another city isn't cut first. `100 Larkin St`, `400 Broad St`, `1515 Young St`.
- **Places outside coverage** (src/sources/uncovered.ts): the largest uncovered US cities, the
  towns next to covered ones and the uncovered states. Named after a comma, typed alone, before
  a state at the end ("hoboken nj", "123 main st austin tx") or after a street type ("100 main
  st boston"), they put a row saying so first, nothing after it is confident, no city's lookup
  is asked, and Enter's coverage check (`outsideCoverage`) now ends in the uncovered message
  even when a geocoder answered. A place name followed by a street type is the street's name
  ("E Washington St", "Queens Blvd"), not a place.
- **A typo with one clear correction** is marked `clearTypo` and Enter takes it: the best row is
  the whole name, and no other street is as near (with a number typed, only streets that have
  that number count, so "350 fith ave" is 5th Ave, not a tie with Fish Ave, which has no 350).
  It is taken at once, not after the typed text misses: the geocoders rarely miss outright on a
  typo, they answer elsewhere ("233 brodway" was 233 Broadway in San Francisco), so a fallback
  after a miss would almost never run.
- **A started word that fits two streets** ("1 Cent": CENTRAL and CENTRE) leaves the top row
  not confident, so Enter searches the text, as main did. "Flatbu" stays confident: FLATBUSH
  AVE EXT is the same word read further.
- **Grand Concourse**: CONCOURSE and New York's CONC are one word in the engine, the corner
  search and normalizeAddress. File keys are the first three characters, so no key moves.
- **Landmarks**: Empire State Building, Rockefeller Center, Yankee Stadium and Barclays Center,
  each geocoded through GeoSearch and checked against the map.
- **Plaza**: GeoSearch finds "1 POLICE PLAZA" but nothing for the index's "1 POLICE PLZ", so
  `indexQuery` spells PLZ out for New York (checked live for Police, Penn and Rockefeller Plaza).

|                                       | hit@1   | hit@5    | Enter lands right | median keystrokes to correct |
| ------------------------------------- | ------- | -------- | ----------------- | ---------------------------- |
| (a) All 166, before                   | 61%     | 66%      | 70%               | 6.0                          |
| (a) All 166, step 1                   | 86%     | 90%      | 82%               | 7.0                          |
| (a) All 166, **step 2**               | **95%** | **96%**  | **95%**           | 6.0                          |
| (b) NYC, Dallas, DC (114), before     | 57%     | 62%      | 75%               | 6.0                          |
| (b) NYC, Dallas, DC (114), step 1     | 93%     | 95%      | 88%               | 6.0                          |
| (b) NYC, Dallas, DC (114), **step 2** | **99%** | **100%** | **100%**          | 5.0                          |

No query that was right before (main) or at step 1 is wrong now, on hit@1, hit@5 or Enter.

**By category**, hit@5 (Enter in brackets), step 2:

|                    | (a) before  | (a) step 2  | (b) before  | (b) step 2  |
| ------------------ | ----------- | ----------- | ----------- | ----------- |
| full_address       | 90% (79%)   | 100% (100%) | 84% (89%)   | 100% (100%) |
| address_with_place | 73% (81%)   | 92% (92%)   | 73% (82%)   | 100% (100%) |
| bare_street        | 100% (100%) | 100% (100%) | 100% (100%) | 100% (100%) |
| partial_street     | 78% (33%)   | 100% (100%) | 75% (38%)   | 100% (100%) |
| wrong_order        | 83% (67%)   | 100% (100%) | 83% (67%)   | 100% (100%) |
| ordinal            | 40% (100%)  | 100% (100%) | 33% (100%)  | 100% (100%) |
| abbreviation       | 60% (60%)   | 100% (100%) | 56% (56%)   | 100% (100%) |
| typo               | 0% (18%)    | 100% (100%) | 0% (10%)    | 100% (100%) |
| landmark           | 38% (69%)   | 100% (100%) | 45% (82%)   | 100% (100%) |
| corner             | 93% (87%)   | 100% (93%)  | 91% (91%)   | 100% (100%) |
| apartment          | 0% (100%)   | 100% (100%) | 0% (100%)   | 100% (100%) |
| ambiguous          | 50% (42%)   | 58% (58%)   | 83% (83%)   | 100% (100%) |
| uncovered          | 82% (64%)   | 100% (100%) | n/a         | n/a         |

Latency is unchanged: the instant path is 0.7 ms p50 and 1.8 ms p90 per keystroke, though it
now looks at 24 hits instead of 6.

### Remaining misses

All in cities with no street list yet:

- `mission st`, `market st`, `sunset blvd`, `colfax ave` with the map in their city, and
  `brickell ave`: those cities' streets aren't in memory, so New York's lead (Brickell gets a
  typo row, BRIELLE AVE). A street list for each city fixes them.
- `525 w santa clara st san jose ca 95113`, `601 biscayne blvd miami fl`: the city and state
  after the street with no comma; the address files are matched on the whole text, and those
  cities have no street list to read the place words off.
- `michigan ave and randolph` (Chicago): a corner, and Enter takes DC's Michigan Ave NE &
  Randolph St NE. Corners were outside this round.
- `1 Cent` is right on Enter again, but 1 Central Park W is still the top row while typing.
