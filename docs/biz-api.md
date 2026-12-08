# Hosted services: the /api/biz contract and the block report

subsola.com runs a few additional hosted-only services: block PDFs by email and a waitlist for
new cities. Their code lives in a separate private Worker, `subsola-business`. This repo holds
only the two ends that touch it: the proxy that forwards to it and the forms that post to it,
plus the public block report the Worker reads its data from. A copy of Subsola without the
Worker loses nothing else.

## How the pieces connect

```
browser ── POST /api/biz/v1/... ──> Pages Function functions/api/biz/[[path]].ts
                                      │ env.BIZ present? forward the request unchanged
                                      │ absent?         503 {"error":"biz_unavailable"}
                                      v
                              subsola-business Worker (service binding BIZ)
                                      │ queue job
                                      v
                 GET https://subsola.com/api/report/v1/block?address=...
                 with X-Subsola-Report-Key: <REPORT_BYPASS_SECRET>
```

- **Binding.** `wrangler.toml` binds `BIZ` to the `subsola-business` service. No zone route:
  routes miss Pages previews and local dev, and their precedence over Pages is undocumented.
- **Proxy** (`server/biz/proxy.ts`). Forwards the request as it came, so the Worker sees the
  visitor's `Origin`, `CF-Connecting-IP`, `CF-IPCountry` and body. A 4xx passes through with
  its body (it carries words for the reader). A 5xx body is replaced with `{"error":"biz_error"}`
  (or `biz_unavailable` for a 503), and a thrown binding error becomes 503 `biz_unavailable`, so
  no internal detail reaches the browser.
- **Flag.** The forms show only in a build with `VITE_BIZ=1` (the repo variable `BIZ` in
  `.github/workflows/deploy.yml`, off by default). If a send comes back `biz_unavailable` (or 404,
  where no function exists at all), the page stops offering the forms for the rest of the visit.
- **Local dev.** Run the Worker with `wrangler dev` (its own README), then
  `BIZ_DEV_URL=http://localhost:8788 VITE_BIZ=1 pnpm dev` here. Vite proxies `/api/biz` to it,
  keeping the `http://localhost:5173` origin the Worker allows.

Deploy order: the block report endpoint, then the Worker, then the `BIZ` binding and proxy, then
the `BIZ` repo variable. Whether Pages accepts a deploy bound to a Worker that doesn't exist yet
is unverified, so the binding must not reach main before the Worker is live.

## /api/biz/v1

Versioned and add-only: a v1 field or code may be added, never renamed, retyped or removed. A
change that can't be made that way goes under `/api/biz/v2/`. Request shapes and roles are in
`src/leads.ts`; the Worker checks them again with its own copy.

Every error body is `{"error": "<code>", "message": "<words for the reader>"}`. The page shows
`message` for a 4xx.

| Code                     | Status | When                                                     |
| ------------------------ | ------ | -------------------------------------------------------- |
| `method_not_allowed`     | 405    | Wrong method                                             |
| `forbidden`              | 403    | `Origin` isn't subsola.com, a Pages preview or localhost |
| `unsupported_media_type` | 415    | Not `application/json`                                   |
| `too_large`              | 413    | Body over 8 KB                                           |
| `bad_json`               | 400    | Body isn't JSON                                          |
| `invalid`                | 400    | A field fails; `fields` lists which                      |
| `turnstile_failed`       | 403    | The Turnstile token didn't verify                        |
| `rate_limited`           | 429    | Too many from this IP or email; `Retry-After` in seconds |
| `biz_unavailable`        | 503    | From the proxy: no Worker bound, or it failed            |
| `biz_error`              | 502    | From the proxy: the Worker answered another 5xx          |

### POST /api/biz/v1/pdf-requests

Emails the reader a PDF of every lot on the New York City tax block around an address.

```json
{
  "email": "pat@acme-pipe.com",
  "role": "sue-survey",
  "company": "Acme Pipe",
  "place": "25-87 37 STREET, Astoria",
  "city": "nyc",
  "page": "/?q=25-87%2037%20STREET&cam=...",
  "turnstile": "<token>"
}
```

- `role`: `engineer`, `sue-survey`, `contractor`, `plumber`, `driller`, `utility`,
  `city-agency`, `resident`, `other`.
- `company` and `page` are optional. `city` is `nyc` only for now.
- Any email is accepted; the Worker records whether it is a free mail domain.
- `202 {"ok": true, "id": "<request id>"}`: stored and queued. The PDF follows by email.

### POST /api/biz/v1/waitlist

```json
{
  "email": "sam@example.org",
  "role": "plumber",
  "company": "",
  "place": "Boston, MA",
  "reason": "other-state",
  "turnstile": "<token>"
}
```

- `reason`: `not-found`, `other-state` or `unknown-place`, the kind of miss the search had.
- `202 {"ok": true}`.

### GET /api/biz/v1/health

`200 {"ok": true, "service": "subsola-business", "version": "<version>"}`.

## GET /api/report/v1/block

Public JSON: every lot on one New York City tax block, each with the lot report the MCP server's
`whats_under` answers, plus the lines along the block and the permits filed on it. Code:
`server/report/` (`block.ts` builds it, `blockSchema.ts` is the response schema,
`handler.ts` the HTTP side); `functions/api/report/v1/block.ts` wires it to Pages.

**Input.** The simplest the existing lookup supports: one street address on the block.

| Param     | Required | What                                                                                     |
| --------- | -------- | ---------------------------------------------------------------------------------------- |
| `address` | yes      | A New York City street address, 3 to 200 characters, as `whats_under` takes it           |
| `lots`    | no       | Up to 30 lot numbers (`12`) or 10-digit BBLs, comma-separated, to report only those lots |

The address is geocoded with the city's geocoder, which gives its BBL; the block is the BBL's
borough and block. The lots are those in DEP's lead service line inventory with that prefix,
within reach of the cells loaded around the address (260 m), so a vacant lot, a park or a lot DEP
doesn't list is left out. At most 30 lots are reported (`lotCap`); the address's own lot always
comes first, and `lotsOnBlock` says how many there were. Ask again with `lots` for the rest.

Block-level permits are those within the block's reach (its middle out to its farthest reported
lot, plus 20 m, capped at 220 m), newest first, at most 50. `permits.summary` counts all of them,
over the whole published history: total, first and last day, the last 12 months, open today, by
utility, and the top 8 holders (names that may be a person counted together, as on the insights
page; spellings that differ only in punctuation merged).

`lines[].permitsOnBlock` and `permitYears` are the permits that placed that line in front of one
lot, from the lot whose frontage has the most, both from the same frontage. They are not every
permit for that utility around the block; a block faces several streets and DOT files the same
street under more than one name, so use `permits.summary.byUtility` for that.

`otherWork` is the rest of DOT's street opening permits over the same radius: borings and test
pits, tree pits, signals and poles, curbs and sidewalks, paving, city contracts
(`src/sources/work.ts`). They cut the street but are not evidence of a line, so they place none
and are not counted in `permits`. Holders that may be a person are shown under one label.
`lots[].otherWorkToday` is that work permitted today within 30 m of the lot's middle. Cells built
before this field existed give empty lists and zero counts.

**Response** (`blockReportV1`, add-only like `/api/biz/v1`; `version` is `1`):

| Field                                                | What                                                                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestedAddress`, `matchedAddress`, `matchDiffers` | The address asked for and the one found                                                                                                            |
| `city`, `cityId`                                     | `New York City`, `nyc`                                                                                                                             |
| `recordsAsOf`, `generatedAt`, `incomplete`           | Build time of the records, time of this answer, whether some cells failed to load                                                                  |
| `block`                                              | `name` ("Queens tax block 653"), `borough`, `boroughCode`, `taxBlock` (5 digits)                                                                   |
| `lotsOnBlock`, `lotsShown`, `lotCap`                 | Counts and the cap                                                                                                                                 |
| `lots[]`                                             | `bbl`, `lot` ("Tax block 653, lot 1"), `address`, `report` (the `whats_under` shape), `otherWorkToday[]`                                           |
| `lines[]`                                            | Each line along the block once: utility, label, placement, confidence, depth summary, `lotsFronting`, `nearestFt`, `permitsOnBlock`, `permitYears` |
| `permits`                                            | `radiusM`, `total`, `shown`, `digs[]` (the `recent_digs` shape), `summary` (totals over every permit in the radius, above)                         |
| `otherWork`                                          | `radiusM`, `total`, `firstDay`, `lastDay`, `lastTwelveMonths`, `permittedToday`, `byKind[]`, `open[]` (today, up to 20), `recent[]` (up to 15)     |
| `notice`, `call811`, `mapUrl`, `credits`             | The public-records notice, the 811 center, the block on subsola.com, data credits                                                                  |

`server/report/fixtures/block-v1.json` is a real response from the builder; the test fails when
the output changes, and the private Worker tests its PDF template against a copy of it.
`WRITE_FIXTURES=1 pnpm test` rewrites it.

**Errors** (`{"error", "message"}`): `invalid` 400, `rate_limited` 429 with `Retry-After`,
`not_found` 404, `no_records` 404, `no_lots` 404, `outside_coverage` 422 (outside New York City),
`no_block` 422 (the geocoder gave no BBL), `timeout` 504, `data_unavailable` 503.

**Limits.** Counted in D1 like `/mcp` (`server/mcp/limit.ts`), under their own counter names:
6 a minute and 120 a day per IP, 60 a minute in all. A request with header
`X-Subsola-Report-Key` equal to the Pages secret `REPORT_BYPASS_SECRET` skips them; that is how
the Worker fetches. The secret must be at least 16 characters, and an unset one matches nothing,
so a copy without it has no bypass.
