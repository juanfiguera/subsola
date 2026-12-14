# Miami

Subsola's eleventh city, the City of Miami (not Miami-Dade County, Miami Beach or the county's other
towns). Permits and storm structures come from the city's GIS server,
`gis.miami.gov/gis/rest/services`; the boundary, streets, buildings, storm lines, street lights,
signals, address points and WASD's service line inventory from Miami-Dade County's ArcGIS Online
organization, `services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services`. Verified 2026-12-13.

## Approach

Miami-Dade Water and Sewer (WASD) publishes no water mains or sewers, and FPL, TECO Peoples Gas and
the carriers keep their routes private, so as in Dallas every water, sewer, gas, electric and
telecom line comes from permits: the pipeline converts the city's Public Works permits into the same
block groups as the other cities. The county maps the city's storm drains, so those are drawn on
their routes, and the city's own inlets and manholes go in as assets. WASD's lead service line
inventory is drawn by address, as Dallas's is.

**The permit table stopped on 2026-09-01.** The city's attribute table (`PW_Permits`) holds every
Public Works permit from October 2018 and nothing created after 2026-08-31. The map layers that
draw each permit (`iPWPermits`) are still kept up, with new permits most days, but they carry only
the application number, a kind code and the day the shape was drawn. Permits since September
therefore have no company, utility, kind of work, status or dates. Subsola never guesses one: they
go in as street work ("Utility permit; the city no longer publishes its utility or holder"),
which never draws a line (see Settled).

## Sources

| Input            | Dataset                                                                                       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Permits          | `SmartCities/PW_Permits/MapServer/0`, `PermitType = 'Utility (UP)'`                           | 189,672 rows, one per contact and kind of work; 157,809 are utility permits. Created 2017-08-16 to 2026-08-31, issued 2018-10-01 to 2026-08-31, then frozen. Grouped on the city's server by application number, kind of work, status and site address: 64,358 rows, 13,470 permits. The application number's letters say the kind: UP is "Utility (UP)", DR (drainage) is filed as a utility permit too, RW is "Right-of-Way Closure (RW)". Each row also carries a point (`POINT_X`, `POINT_Y`) at the site address. |
| Permit shapes    | `Maps/iPWPermits/MapServer/1` (lines) and `/2` (areas), types 1 (UP) and 2 (DR)               | Live. 21,813 lines and 584 areas; 18,780 and 533 are utility or drainage permits. Joined to the table by `APPID`. Every shape's `created_date` is 2025-01-28 or later: the layer was loaded then, and the application numbers reach back to 2017. Types 3 to 7 are right of way closures, sidewalk cafes, newsracks, banners and pay phones; the points layer (`/0`, 3,340) holds only those, so it isn't read.                                                                                                        |
| Boundary         | `Municipalitypoly_gdb`, `NAME = 'MIAMI'`                                                      | The city's outline. Everything county-wide (buildings, lights, signals, structures, service lines) is kept only inside it.                                                                                                                                                                                                                                                                                                                                                                                             |
| Blocks           | `GeoStreets_gdb`, either side in the city, less classes 0 (ramps) and 1 (expressways)         | 12,086 segments, with the address range on each side.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Buildings        | `BuildingFootprint2D_gdb`, inside the city's box                                              | 194,523 downloaded, 80,193 inside the city.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Storm drains     | `StormWaterLine_gdb`, `MUNIC_NAME = 'MIAMI'`, pipes, slab covered trenches and grate channels | 19,343 lines (164,897 county-wide). Mostly routes: 946 record a size, 682 a material, 245 an invert, in two vertical datums and with no ground to measure from, so no depth is drawn. About 3,000 are exfiltration ("French drain") trenches, which let runoff soak into the limestone.                                                                                                                                                                                                                                |
| Inlets, manholes | `PublicWorks/RPW_swStru_4Ref_in_Cartegraph/MapServer/0` (inlets) and `/1` (manholes)          | The city's storm structures, more complete than the county's points (`StormWaterPoint_gdb`, 14,491 catch basins and 5,524 manholes in the city): 33,515 inlets and 13,951 manholes drawn. Depth is recorded on 2,266 inlets and 2,975 manholes and shown on their cards. The editors, inspection notes and nearest address are never read.                                                                                                                                                                             |
| Lights, signals  | `StreetLightInventory_gdb` and `TrafficSignals_gdb`, inside the city                          | 5,107 county and FDOT street lights (FPL's own aren't in it) and 817 signals and beacons standing. FPL account and meter numbers are never read.                                                                                                                                                                                                                                                                                                                                                                       |
| Service lines    | `ServiceLineInventory_Survey/FeatureServer/0`                                                 | WASD's inventory on the EPA's template, 492,886 points county-wide; 144,223 in the city's box, 82,856 inside the city. Each side has a material ("Non-Lead - Copper", "Non-Lead - Assumed", "Unknown - Material Unknown", "Galvanized"). No lead anywhere in the county. The account, premise, service point, meter (badge) and folio numbers are never asked for.                                                                                                                                                     |
| Geocoder, index  | `GeoAddress_gdb`, `MUNIC_NAME = 'MIAMI'`                                                      | 77,317 address points, queried by parts (number, quadrant, name, type) from the browser; the nearest answers a click. The folio, property and address ids are never read. The type-ahead index holds 77,317 addresses and 5,805 corners.                                                                                                                                                                                                                                                                               |
| Aerial photo     | USGS NAIP Plus `exportImage`                                                                  | Public domain. The county's sharper photos state no open license.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## License

- **City of Miami** (`gis.miami.gov`): the map services carry only a copyright line ("© 2024 City
  of Miami, Department of Innovation and Technology, GIS Team" on the permit shapes, "© 2024 City
  of Miami, Department of Public Works" on the storm structures) and no license, and none of
  these layers is in an open data catalog with terms. The catalog labels them "City of Miami map
  service; no license stated, provided as is" and credits the city as publisher.
- **Miami-Dade County** (ArcGIS Online, owner MDPublisher, and the service line inventory view):
  every item carries the same disclaimer and no license. The data is "as is", "approximate and
  not accurate to surveying or engineering standards", "for illustration purposes only and ...
  not suitable for site-specific decision making", with no warranty. It bars no reuse or
  republishing. The credit repeats that the data is approximate (`src/attribution.ts`).
- Nothing found forbids republishing either. Read both again before any paid use.

## Privacy

The permit table carries, for every contact on a permit, their name, title, company, phone, email
and mailing address, plus an extra contact's name and email and the last editor. The company field
is sometimes a person's name. None of it is asked for. `pipeline/mia/datasets.ts` asks the city's
server for grouped statistics instead of rows (`arcgis.statistics` in `pipeline/datasets.ts`,
sent by `pipeline/download.ts`):

- **Grouped** by application number, kind of work, status and the work site's address, so the
  rows a permit repeats once per contact come down once.
- **The holder** is a `CASE` over the upper-cased company name, inside a `max` statistic: the
  number of the known utility it matches (`MIA_HOLDERS` in `pipeline/mia/permits.ts`), or 0. The
  company itself never comes down. The city's server refuses expressions in `outFields` but takes
  them in statistics.
- The dates and the site point come down as `min`, `max` and `avg`.

Grouping happens page by page (OBJECTID ranges), so a permit whose rows straddle two pages comes
down as two rows; the build merges them (`mergeMiaPermits`). The utility permits carry no
free-text description (both description fields are empty on every one), so nothing is read from
text.

The shapes layers' editor fields, the service inventory's account fields and the address layer's
ids are never asked for. Cards show the block's street, never the site address.

## Phases

1. **Pipeline adapter and region.** Done 2026-12-13. Permits, storm drains and structures,
   streets, buildings, lights, signals and service lines in the cells; the app's geocoder, NAIP
   photo, depths, Sunshine 811 and wording; the address index; the MCP server (1.9.0). 1,489 cells,
   11 MB.

## Settled

- **The utility** (`classifyMiaPermit`). The holder says it where it is a utility: FPL electric,
  TECO Peoples Gas and Florida City Gas gas, AT&T, Comcast, Crown Castle, Verizon, Hotwire, Lumen,
  Breezeline, Zayo, Lightpath, FiberNet Direct, Tillman, Mobilitie and InterMetro telecom. WASD's
  wastewater division is sewer and its water distribution division water; WASD unnamed is water
  unless the kinds of work name a sewer main, and marked "water or sewer not stated" (1,519).
  For the City of Miami, the county or anyone else, the kinds of work say it ("Water Main", "Gas
  Main", "Stormwater Main", "Electric Service", "Telecommunication Connection" and the like); a
  permit whose work names no utility ("New", "Removal") is left out (257).
- **Overhead and small cells.** A permit whose only work is a down guy or pole anchor, a pole,
  signs or trees is left out as overhead (20); antennae and small cabinets alone are small cells.
- **No dig.** A permit whose work is only cable pulled through existing conduit, traffic control,
  night work, a street closure or a fence is kept as "No excavation" (130), which never counts as
  a dig (`NOT_OPENING`).
- **Never issued.** "Pending" permits and any with no issue date are left out (4,075).
- **Placement.** The middle of the city's drawn line (or area) finds the nearest block on the street
  the site address names, within 40 m; failing that, any block the point is practically on;
  failing that, the point stands as a group of its own. Without a drawn shape, the table's site
  point is used. In the build of 2026-12-13 all 9,109 placed permits had a shape; 8,143 landed on a
  block, and 9 had no place in the city.
- **Counts** (build of 2026-12-13). 13,470 permits; 9,109 placed. By utility (a permit can count
  under two): sewer 2,552, water 2,155, telecom 1,990, electric 1,618, gas 886. 7,139 groups. 357
  utility and drainage permits drawn since 2026-09-01 that the table doesn't hold went in as
  street work, in 320 groups.
- **Service lines.** 82,856 inside the city, 76,417 addresses drawn: no lead, no galvanized to
  replace, 66,062 unknown (nearly all for the customer side), 16,794 not lead. WASD lists 286
  public and 40 private sides as "Galvanized" county-wide; with no lead upstream on record, the
  EPA files those as not needing replacement, as San Diego's are read. A side named by its
  material (copper, plastic, other) counts as from records; "Non-Lead - Assumed" is suspected.
  The points sit about 26 m from the street's centerline (a sample of 400: three in four within
  31 m), as Dallas's do, so Miami uses Dallas's reach: 36 m in the scene, 45 m in the lot report.
- **811**: Sunshine 811 (`sunshine811.com`). Fla. Stat. §556.105(1)(a): "not less than 2 full
  business days before beginning any excavation or demolition that is not beneath the waters of
  the state" (10 under water).
- **Depths** (`MIA_DEPTH_STANDARDS` in `src/depth.ts`):
  - Water: WASD's Minimum Guidelines for Engineers of Record (2023), item 86: "Proposed Water Main
    cover >=4 ft."; item 87: a protective slab (GS 1.2) for ground cover under 2.5 ft. Shallowest
    2 ft 6 in, drawn at 4 ft, deepest 6 ft. The checklist summarizes WASD's standard
    specifications, which weren't read directly.
  - Sewer: the same checklist, item 151, "Proposed cover >= 4 ft."; item 152, gravity sewers
    deeper than 14 ft are ductile iron; item 153, the same slab. Drawn at 7 ft, below the water
    mains; deepest 15 ft. House laterals: at least 1/8 in per foot of slope and no more than 65 ft
    within the right of way (items 147 and 148).
  - Gas: 49 CFR 192.327 and 192.361, as New York's; Florida adopts Part 192 (Fla. Admin. Code
    25-12) and TECO Peoples Gas publishes no depth.
  - Electric and telecom: no public standard found; the whole shallow zone is possible.
  - Storm drains are drawn at the sewer depth for want of a recorded one; the card says Miami's
    often run shallower.

## Not public

- **Water mains and sewers.** WASD's `WASDWater_gdb`, `WASDSewer_gdb` and `UtilCoord*` layers are
  project outlines for utility coordination (with contact emails), not mains. No main map is
  published.
- **The permit table after 2026-09-01.** See Approach. If the city starts updating `PW_Permits`
  again, nothing needs changing: the build joins on application number either way.
- **FPL's street lights** aren't in the county's inventory.

## Later

- **Storm drain depths.** About 470 of the county's structures in the city record both a grate and
  a bottom elevation, and 245 pipes an invert; snapping pipe ends to structures could measure a
  few hundred, once the two vertical datums (NGVD 29 and NAVD 88) are reconciled.
- **Right of way closures** (RW permits) could be shown as street work, as New York's are.
- **Hydrants.** WASD's hydrants aren't public; the fire department's might be.
