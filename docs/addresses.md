# Address index

The search box's suggestions for street addresses come from Subsola's own index instead of each
city's lookup service. Typing a house number and the start of a street ("233 Broa") downloads one
small file per city and matches it in the browser, so what's typed never leaves the page, and an
address is found in any of the eleven cities from any map. Corners ("9th Ave & W 35th St") come
from a corner index built the same way (below), and streets and places ("Broadway", "w 4th",
"Times Square") from a street list per city and a short list of places (below). A city's own
lookup is asked only when nothing local answers, and picking a suggestion still geocodes it once
with the city's own service, so lots, service lines and reports load exactly as before.

## How it's built

- `pnpm download` fetches every city's address points with the rest of its data, as optional
  datasets with a last good copy (pipeline/addresses/datasets.ts). Only the house number and the
  street are asked for: no units, owners, or anything else on the point.
- `pnpm build-addresses` turns them into `data/addresses/v1/{city}/{key}.json.gz`, where the key
  is the first three characters of the address in one spelling ("233", "12 " for a whole 12,
  "104" for Queens' 104-20). Each file lists each street once with its house numbers. A manifest,
  `data/addresses/v1/index.json.gz`, says which files each city has, so the browser never asks
  for one that isn't there.
- `pnpm upload-cells` sends them to the bucket under `addresses/`, the manifest last. A night
  whose address build failed sends nothing, and last night's index stays up.
- The shared rules (one spelling for "Street" and "St", "52nd" and "52", the file key, matching)
  are in src/sources/addressIndex.ts, used by both the build and the browser.

Sizes from the first full build (2026-11-25): about 4.6 million addresses in 12,300 files, 15 MB
gzipped. The largest file is about 10 KB; the median is under 1 KB.

## Streets and places

Once a city's street list is in memory, every keystroke is answered from it in about a
millisecond, with no request, from the first letter.

- **Built** by `pnpm build-addresses` from the same address rows, one file per city at
  `data/addresses/v1/{city}/streets/all.json.gz` (src/sources/streetList.ts): each street once per
  borough (or city), how many addresses it has, and one real house number from the middle of its
  range. Picking a street loads that address through the city's geocoder, as any row does, so the
  list carries no coordinates. LA and San Diego file addresses by ZIP, so there a street is one
  row across its ZIPs. The manifest lists the cities that have one under `streets`; clients
  from before ignore it.
- **Places** are a hand-checked list in src/sources/places.ts: about 50 landmarks and
  neighborhoods in New York and five or so in each other city, each pinned to a street address
  that its city's geocoder finds. Public places only, never a business.
- **Loaded** by `warm(cities)` on the client (src/sources/addressIndex.ts): the city in view's
  and New York's when the search box gets focus or a press, and when the browser is idle after
  the first street (never before the scene is up), and by the async suggest path for the cities
  it needs.
- **Shown** by src/ui/searchBox.ts: memory's rows on the keystroke itself, the network path
  debounced behind them, and the rows on show kept until new ones are ready
  (src/ui/suggestions.ts). An empty box offers recent searches or streets to try; a miss says so
  and offers the closest spellings, one typo more forgiving than the rows.
- **Matched** by src/sources/streetSearch.ts: each typed word is the start of a word in the name,
  in any order, in either spelling ("w 4th st", "west 4 street", "fifth av", "saint marks");
  a house number may come first or last, and an apartment or unit after it is ignored; a city,
  borough, state or ZIP anywhere narrows the search ("broadway brooklyn", "elm st, dallas", "fulton
  10038") unless the street's own name has it ("Queens Blvd"). Only when nothing matches cleanly
  are typos forgiven: one from four letters, two from eight, the first letter right, a swapped
  pair counting as one (Algolia's defaults). Ranked by how many typed words name the street,
  then whole words over word starts over typos, the city in view, a name typed whole over longer
  ones, the borough nearest the map, the street with more addresses, and the shorter name.
- **Two entry points** in src/sources/suggest.ts: `suggestInstant`, synchronous and from memory
  only, which answers null until the lists it needs are loaded, and `suggestAddresses`, which
  loads them, confirms a typed house number against the street's address file (a street row
  becomes an address row) and falls back to a city's own lookup as described above.

Sizes from a build on 2026-12-20: New York 9,387 streets in 75 KB gzipped, Dallas 9,095 in 81 KB,
DC 1,775 in 17 KB.

## Corners

Typing two streets joined by `&`, `and`, `at`, `@`, `/` or `x` ("Broadway at Canal", "corner of
14th St NW and U St NW") searches the corner index instead of any lookup. The cities' geocoders
answer a corner with whatever street address sounds closest ("9th and 35th" was 9 35th Ave in
Douglaston), so text that reads as a corner never goes to them; a corner the index doesn't have
is a miss.

- **Built** by `pnpm build-addresses` after `build-cells`, from the street centerlines in the
  built cells, so every city that draws streets has corners (pipeline/addresses/corners.ts). A
  corner is a point two differently named streets share, so a bridge over a street isn't one.
  Points of one pair within 60 m are one corner (a divided avenue meets a street at up to four
  points); a pair that meets farther apart is two corners, each with a third street there to tell
  them apart ("Broadway & Park Row (near Ann St)"). Ramps, park paths and alleys are left out.
- **Filed** under both streets in `data/addresses/v1/{city}/corners/{key}.json.gz`, where the key
  is the first three characters of the street's core name: "35" for W 35 ST, "BRO" for Broadway.
  The manifest lists them under `corners`. A failed corner build costs that night's corners,
  never the addresses.
- **Matched** in the browser (src/sources/corners.ts, cornerSearch.ts): one spelling for "West
  35th Street" and "W 35 ST" (USPS short forms, ordinals as numbers, "Ninth" as 9); a direction
  left out costs nothing and a street type left out a little. New York's renamed avenues are
  aliases (6th Ave is Avenue of the Americas in Manhattan, 9th becomes Columbus). Equally good
  corners come nearest the map first; on Enter the best loads and the card offers the others
  ("Also: 9th St & 35th Ave, Queens"). A corner loads at its point with no lot, so the lot report
  uses the nearest one.

Sizes from a test on Manhattan and central DC (2026-12-12): 8,714 corners in Manhattan, 127 of
them pairs that meet more than once. The whole index for all ten cities was estimated at about
265,000 corners, 4 to 5 MB gzipped.

## Sources

| City          | Source                                                                      | Filter                                         | License and cautions                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| New York      | NYC OTI Address Points, NYC Open Data `uf93-f8nk`                           | none                                           | NYC Open Data terms.                                                                                                                                                                                                     |
| Washington    | DC Master Address Repository, `DCGIS_DATA/Location_WebMercator/MapServer/0` | `STATUS='ACTIVE' AND ADDRESS_TYPE='ADDRESS'`   | CC BY 4.0. Pages by offset: the map server gives no id range.                                                                                                                                                            |
| San Francisco | Enterprise Addressing System, data.sf.gov `3mea-di5p`                       | none (base addresses only)                     | PDDL. The portal moved from data.sfgov.org to data.sf.gov.                                                                                                                                                               |
| Los Angeles   | LA County CAMS, `eGIS_Addressing_ADDRESS_POINTSv2/FeatureServer/0`          | `LegalComm='Los Angeles' AND UnitName IS NULL` | eGIS terms allow copying, publishing and adapting, with no County endorsement. Filter on LegalComm, never PostComm1 (it includes unincorporated areas). Picks send the ZIP, which the locator needs.                     |
| San Diego     | SanGIS `Hosted/Address_Points/FeatureServer/0`                              | `addrjur='SD' AND addrunit IS NULL`            | SanGIS "discourages, but does not prohibit" redistribution; only the derived index is published, credited as derived from SanGIS. One row per address and parcel, so condos repeat; house number 0 placeholders dropped. |
| Seattle       | King County `ADDRESS_POINT_642/FeatureServer/0`                             | `CTYNAME='Seattle'`                            | Free to copy and use, but **not to be sold** without a written agreement with King County. The layer also carries USPS ZIP+4 and carrier route fields, which are never read.                                             |
| Denver        | `ODC_CITY_LOC_ADDRESSPUBLIC_P/FeatureServer/31`                             | none                                           | CC BY 3.0.                                                                                                                                                                                                               |
| Chicago       | Cook County Address Points `78yw-iddh`                                      | `geocode_muni='CHICAGO'`                       | Public domain.                                                                                                                                                                                                           |
| Dallas        | `AddressPoints/FeatureServer/0`                                             | none                                           | No license stated, credited to the city as published.                                                                                                                                                                    |
| San Jose      | `OPN/OPN_OpenDataService/MapServer/36`                                      | `Status='Active'`                              | CC BY.                                                                                                                                                                                                                   |
| Miami         | Miami-Dade County `GeoAddress_gdb/FeatureServer/0`                          | `MUNIC_NAME='MIAMI'`                           | No license stated; the county's "as is" disclaimer. The folio, property and address ids are never read.                                                                                                                  |

For the five cities whose geocoder already queries address points (Chicago, Dallas, Denver, San
Jose and Miami), the build reuses that geocoder's suggestion parser, so the index spells an address
exactly the way the lookup reads it back. The other six build the street from their own fields:
New York from its full street name, and the five locator cities from the parts their locators
use.

## Known gaps

- An address missing from a city's own list can't be suggested. San Diego's list has no
  100 W Broadway, for one. Typing it in full and pressing Enter still finds it through the city's
  lookup.
- A half address ("516 1/2") files under its whole number.
- If address search ever moves behind a paid tier, Seattle needs a written agreement with King
  County first.
