# Lane calibration

Where a permit line sits across the street, when no crew note places it, comes from a lane rule
(`src/scene/laneRule.ts`). A rule can come from a city's published standard (Seattle Standard Plan 030) or be measured from the city's own records of where crews cut. This page is about the second
kind.

## How it works

1. A city adapter (`pipeline/lanes/<city>.ts`) turns the city's records into cut observations:
   utility, distance in from the nearer curb, half the block's curb-to-curb width, year, what the
   record found, which part of the roadway, and the nearer curb when the record says.
2. `pipeline/lanes/calibrate.ts`, the same for every city, fits each utility's position as a share
   of half the street's width in from the curb, on earlier years, and grades it on the latest six
   years against where the app draws it today.
3. A utility's rule is adopted only with at least 300 fitting and 100 test cuts, and only if it
   misses test cuts by at least 10% less than today's placement. Everything else stays as it is.
4. `pnpm calibrate-lanes <city>` writes `src/scene/lanes/<city>.json`. Review the printed table
   and the diff before committing it.
5. The app builds the city's rule from that file (`measuredRule`). On a block whose curbs can be
   read, `placeFromCurbs` puts each adopted utility at its share of that block's own width;
   elsewhere it uses the typical width. Cards cite the measurements.

## Adding a city

Write `pipeline/lanes/<city>.ts` exporting `SOURCES`, `currentPlacement` (where the app draws each
utility today, as meters in from the nearer curb), `observations(refresh)` and optionally `fitOn`
(which observations the rule is fit on; others are reported as a check). Add it to `ADAPTERS` in
`pipeline/lanes/run.ts`, run `pnpm calibrate-lanes <city>`, then add a `measuredRule(...)` line
for the city to `LANE_RULES`. Download politely: pace requests and keep to the source's terms.

## New York (2026-12-26)

Sources: DOT Street Construction Inspections (ydkf-mpxb), whose `feetfromcurb` is recorded almost
only on cuts DOT cites (corrective action requests and urgent ones, NICAs); widths from the street
centerline (inkn-q76z `streetwidth`); crews' location notes on permits ("5' S/C OF 37 ST").

| Utility  | Cuts   | Median from curb | Share of half width | Miss today | Miss with rule | Result                                                        |
| -------- | ------ | ---------------- | ------------------- | ---------- | -------------- | ------------------------------------------------------------- |
| Gas      | 16,555 | 5 ft             | 0.29                | 1.27 m     | 1.04 m         | Adopted; south curb of east-west streets, east of north-south |
| Telecom  | 6,235  | 6 ft             | 0.33                | 2.46 m     | 1.22 m         | Adopted                                                       |
| Sewer    | 1,040  | 9 ft             | 0.52                | 1.48 m     | 0.97 m         | Adopted                                                       |
| Electric | 6,555  | 5 ft             | 0.27                | 1.20 m     | 1.22 m         | Kept: inside both curbs already matches                       |
| Water    | 1,117  | 6 ft             | 0.33                | 1.24 m     | 1.22 m         | Kept: the usual lane already matches                          |
| Steam    | 71     | 10 ft            |                     |            |                | Too few cuts                                                  |

What was checked:

- Cited cuts only. Within the same roadway lane, cuts cited as sunken, as other defects, and as
  urgent (NICA) sit at the same distances (gas in driving lanes 9, 9 and 10 ft; parking lanes 3, 3,
  3 ft). Urgent ones are more often in traffic, which is why their overall median is farther out.
  Whether cited cuts fall in driving or parking lanes at the same rate as all cuts can't be checked
  from these records.
- Cuts sit in two bands, about 3 ft from the curb (parking lane) and 9 to 10 ft (first travel lane).
  The rule's single position falls between them; cards give the middle half of the spread.
- Manhole permits are left out, since a manhole cut marks a structure rather than the run.
- Side of street: inspections don't record it. Crews' notes name a curb: electric splits evenly
  (matching the lanes inside both curbs); gas leans 71% to the south curb on east-west streets and
  65% to the east curb on north-south ones, so the rule draws it there.
- Crews' notes put gas and electric about 3 ft nearer the curb than inspectors (they may measure to
  the edge of the work), so the rule is fit on inspections and the notes are reported as a check.
