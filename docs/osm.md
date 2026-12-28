# OpenStreetMap points

New York's manholes, street lamps and traffic signals come from OpenStreetMap, through
Geofabrik's New York State extract. This page is how the nightly gets them within Geofabrik's
rules, and the one step that needs a person.

## The rules

- [download.geofabrik.de/robots.txt](https://download.geofabrik.de/robots.txt) (checked
  2026-12-27) allows everything to `User-agent: pyosmium` and disallows `*.osm.pbf`, `*.osc.gz`,
  `state.txt`, `*updates*` and `*.md5` to every other client. So no script of ours fetches an
  extract or a diff.
- [technical.html](https://download.geofabrik.de/technical.html) says the diffs are named so that
  "automatic updates are possible with Osmosis, osmupdate, and pyosmium-up-to-date".
- Geofabrik's [Download responsibly!](https://blog.geofabrik.de/index.php/2025/09/10/download-responsibly/)
  post asks anyone who wants a region "updated daily" to "use the excellent pyosmium-up-to-date
  program", which "saves something like 98% of network traffic compared to a fresh download".
- BBBike's [robots.txt](https://download.bbbike.org/robots.txt) disallows `/*.pbf$` for every
  client, so it is no longer a fallback. planet.openstreetmap.org's
  [robots.txt](https://planet.openstreetmap.org/robots.txt) allows only `wget`, and a planet file
  runs to tens of gigabytes besides.

## How the nightly does it

`pnpm download-osm` (pipeline/osm.ts) keeps a base: the extract filtered down to the nodes the
app draws, a few MB, with Geofabrik's replication header. It lives at
`data/last-good/osm/base.osm.pbf`, so the nightly's existing last-good cache carries it.

1. Each night the real `pyosmium-up-to-date` (installed with `pipx install osmium`) applies
   Geofabrik's new daily diffs to the base. It identifies itself as `pyosmium/<version>` and
   appends ours, `Subsola (+https://subsola.com)`; we never set the user agent ourselves.
2. The updated file is filtered again and clipped to the five boroughs for build-cells.
3. A good night also copies the base to `osm/new-york-base.osm.pbf` in the private
   `R2_ARCHIVE_BUCKET`, so an evicted Actions cache doesn't mean seeding again.

A night the update fails, the base as it stands is used while it's at most 30 days old
(`LAST_GOOD_MAX_DAYS`), then the last good points. After that the night fails, so the owner
hears about it.

## Seeding the base (by hand)

Needed once, and again only if the base is lost from both the cache and R2 or falls more than
three months behind (pyosmium-up-to-date refuses to update a file that old).

1. In a browser, open https://download.geofabrik.de/north-america/us/new-york/ and download
   `new-york-latest.osm.pbf` (about 480 MB). A person downloading from the page is what the
   server is for; robots.txt is about automated clients. The file can arrive with its date in
   the name instead, as `new-york-261226.osm.pbf`; either works, so pass whichever is in
   Downloads (`ls ~/Downloads/new-york-*.osm.pbf`).
2. Run `pnpm osm-seed ~/Downloads/new-york-latest.osm.pbf`, with the file's real name. It needs
   `osmium-tool`, the R2 keys in `.env.r2`, and `R2_ARCHIVE_BUCKET`, the private archive bucket
   the nightly uses; if `.env.r2` doesn't set it, give it on the command line:
   `R2_ARCHIVE_BUCKET=<bucket> pnpm osm-seed <file>`. It filters the extract, checks it updates
   from Geofabrik's New York feed, writes the local base, and uploads it as
   `osm/new-york-seed.osm.pbf`.
3. The next nightly takes the seed in place of its cached base, updates it, and deletes the seed
   once the night is good.

Until the first seed, the nightly uses the last good points the old download left, for up to
30 days.
