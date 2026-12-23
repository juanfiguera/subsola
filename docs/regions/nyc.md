# New York City

The first city, and the one the shared code was built for. Most of how the map works is in
`docs/features.md`; this file keeps what is placed differently in New York.

## Settled

- **Electric along both curbs** (`src/scene/curbLanes.ts`). Con Ed usually runs electric under both
  curbs: its manholes and vaults sit about 1.5 m into the roadway from the curb, on both sides of
  the street, in every part of the city checked, and often on both sides of one block. So a
  block with electric permits gets two lanes, each 1.5 m inside its curb (read from the city's
  planimetric curbs), instead of one lane at a set offset from the centerline. The position is
  good to about 2 to 3 m and either curb may carry it; the cards, lot report and MCP answers say
  so. Only that general rule is used, never the position of any one structure.
  - A block whose curbs can't be found on both sides keeps the single 4.5 m lane, and so does
    a centerline down a median (Broadway, Park Avenue), where the nearest curbs are the
    island's and the rule would put the lane on it.
  - A curb lane that would touch another utility's lane moves up to 1.5 m to clear it, never
    past the curb; with no room (a narrow street with steam or sewer near the curb), that side
    is left out and the block shows one curb lane.
  - Where crews' notes place electric on a block, the noted lane stands and only the other
    curb gets the rule's lane: notes show where one crew dug, not that the far side is empty.
  - Continuations follow the same rule, and corner joins are made one side of the street at a
    time so a lane never jumps across the roadway to the other curb's.
  - The lot report and answers list electric once, at the nearer curb lane.
