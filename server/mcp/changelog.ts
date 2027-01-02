/**
 * What changed in the MCP server, newest first. The server reports the newest entry's version as
 * serverInfo.version, so a release is one new entry here.
 */

export interface ChangelogEntry {
  version: string;
  /** YYYY-MM-DD. */
  date: string;
  changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.10.0',
    date: '2027-01-02',
    changes: [
      "whats_under's text describes the street the way the lot report draws it: the street's name, which way the section looks (in Manhattan by its street grid), its width from curb to curb where both curbs are mapped, and for each line whether it runs under the sidewalk, the street or the far sidewalk and how far it is from the nearer curb. It also links the lot report itself (subsola.com/?q=...&report=1). Text only: structuredContent keeps its 1.6 shape.",
      'A line\'s "Position from" note no longer ends in two periods.',
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-13',
    changes: [
      "Miami joins the cities covered: the city's Public Works permits, with the utility from the company each names and the kinds of work it lists, the county's storm drains and the city's inlets and manholes, and WASD's service line inventory. The city's permit table stopped naming companies on September 1, 2026, so newer permits come back as street work with no utility named, and WASD publishes no water or sewer mains, so those lines come from permits.",
    ],
  },
  {
    version: '1.8.1',
    date: '2026-12-12',
    changes: [
      'An address that names no city is looked up in every city at once. One after another, an address no city has took longer than the time allowed and came back as "try again" instead of a miss that says what to fix.',
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-12',
    changes: [
      'The address input also takes a corner: "9th Ave & W 35th St, Manhattan", "Broadway and Canal", "corner of 14th St NW and U St NW". Corners come from the streets in Subsola\'s own build, where the two streets meet, in every city covered.',
      'A corner the streets named meet at in more than one place ("9th and 35th" is in Manhattan and Queens) comes back as a miss that lists them, so the assistant can ask which was meant.',
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-09',
    changes: [
      "Street work that isn't a utility is now in the text answers only, and structuredContent is back to its 1.6 shape. 1.7.0 added an otherWork field, and clients that had cached the earlier output schema rejected every answer. The output schemas now allow fields to be added, so a later addition can't do that again.",
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-09',
    changes: [
      "New York answers now include street work that isn't a utility: borings and test pits, tree pits, poles and signals, curbs and sidewalks, paving and city contracts. whats_under gives the work on the street out front (open today and the newest); recent_digs counts it in the same radius, since_year and permitted_today, and leaves it out when a utility is asked for. None of it places a line.",
      'City reconstruction permits New York files as "DDC CONTRACTOR" (without periods) now count as city rebuild work, like those filed as "D.D.C. CONTRACTOR".',
    ],
  },
  {
    version: '1.6.2',
    date: '2026-11-27',
    changes: [
      'Tool arguments are read more forgivingly: null or blank optional fields count as not given, numbers and true/false sent as strings are read as such, radius_m out of range or fractional is rounded to the nearest allowed value, since_year takes a date like "2024-01-01", utility takes any case, a plural or a common name like "electrical", the address is also read from location or query, and arguments sent as a JSON string are opened.',
    ],
  },
  {
    version: '1.6.1',
    date: '2026-11-23',
    changes: [
      "Permitted today and scheduled now go by the date in the address's city, not New York's, so a West Coast answer after 9 pm Pacific no longer counts tomorrow's work as today's.",
    ],
  },
  {
    version: '1.6.0',
    date: '2026-11-22',
    changes: [
      "San Jose joins the cities covered: the city's utility permits, with the utility read from the permit number's letter and its description, and the city's sanitary sewers and storm drains at their recorded depths. San Jose Water's service line inventory is paused while Subsola asks for permission, so the lead status there links to the company's own map.",
    ],
  },
  {
    version: '1.5.0',
    date: '2026-11-19',
    changes: [
      "Dallas joins the cities covered: right of way permits, with the utility from the city's own pick list, and Dallas Water Utilities' service line inventory. Dallas publishes no pipe maps, so every line there is placed from permits.",
    ],
  },
  {
    version: '1.4.0',
    date: '2026-11-15',
    changes: [
      "Every answer carries credits: the credit the city's publishers ask for (Open Data DC's CC BY 4.0, Denver's CC BY 3.0, SanGIS's derived-data wording, Chicago's required disclaimer) and OpenStreetMap's, as a credits field and a \"Data credits\" line. All of them are at https://subsola.com/credits.",
      "Records whose publishers' terms don't allow republishing are paused while Subsola asks for permission: DC Water's mains and lead service lines, Denver Water's and San Diego's lead service line inventories, and Con Edison's structures. For those cities the lead status says so and links to the utility's own map.",
    ],
  },
  {
    version: '1.3.0',
    date: '2026-11-15',
    changes: [
      'Permits that are one job filed again and again carry a job field (work order, permits in the job, this one\'s place, first start and last end) in recent_digs and whats_under, and the text says "Same job permitted 50 times, Feb 2018 to Jun 2022". A job is the same holder and utility with the same work order, or the same work on the same street, each permit following the last closely; it is called out from three permits on, counting ones from before since_year. In New York, where the city marks each permit New, Renew or Extend, the job also says how many the city filed as renewals or extensions (renewals; null elsewhere). This reaches answers with the next nightly build.',
    ],
  },
  {
    version: '1.2.2',
    date: '2026-11-14',
    changes: [
      'The city input takes full names and common short forms, in any case: "Los Angeles", "New York City", "NYC", "Brooklyn", "D.C.". An unknown city still comes back as an argument error that lists the cities covered.',
      'whats_under gives each recent permit out front its street and its distance from the address, as recent_digs does.',
      'Permits whose work starts after today are marked scheduled in both tools.',
      'issued is now only a real issue date. Los Angeles and Denver publish none, so their permits have issued null and are dated, sorted and filtered by since_year on the work start, and the text says "starts" rather than "issued". This reaches their answers with the next nightly build.',
    ],
  },
  {
    version: '1.2.1',
    date: '2026-11-14',
    changes: [
      'Each call now leaves a stats row (the tool, the city, how it ended, how long it took, the app and protocol version), kept 90 days, so the server can be watched. Addresses and IPs are never in it.',
      'A health check asks the server one question every 15 minutes.',
    ],
  },
  {
    version: '1.2.0',
    date: '2026-11-11',
    changes: [
      'recent_digs takes utility and permitted_today filters, reports total and shown, and says how to narrow a list that was cut short.',
      'Bad arguments come back as tool errors that say what to change ("radius_m must be between 10 and 400 (got 5000). Try 400."), not protocol errors.',
      'Protocol 2026-07-28: server/discover and per-request metadata, with no handshake, beside 2025-11-25 and earlier.',
      'Server and tool icons, a server description and website for clients on 2025-11-25 or later.',
      'A check_before_digging prompt, and a server card at /mcp/server-card listed from /.well-known/ai-catalog.json.',
      'Requests from plain-http or opaque origins are turned away; https pages and local tools are fine.',
      'Tool descriptions and server instructions rewritten to say what each tool does, when it fits and what it returns.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-11-11',
    changes: [
      'An address only counts when its house number, street and any city, borough or neighborhood named match. "100 Main St, Boston" is now a miss, not a report for 190C Main St in the Bronx.',
      'A miss says what the closest match was, why it did not count and how to ask again.',
      'New optional city input on both tools: only that city is searched.',
      'Answers carry requestedAddress, matchedAddress and matchDiffers, and start "Matched to ..." when the match reads differently from the question.',
      'Crew names written after a slash, as in "Hallen/J. Smith", are taken out of permit text, and hand-typed street fields are scrubbed too.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-10',
    changes: [
      'Denver joins the cities covered.',
      'Opening https://subsola.com/mcp in a browser shows this page.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-09',
    changes: [
      'Questions are limited per connection and in total, and an assistant over the limit is told how long to wait.',
      'Storm drains in Los Angeles and San Diego are reported apart from sewers, with an estimated depth.',
      "Seattle answers include the water service line's recorded material and the side sewer.",
    ],
  },
  {
    version: '1.0.0',
    date: '2026-11-08',
    changes: ['First release, with the whats_under and recent_digs tools.'],
  },
];

export const SERVER_VERSION = CHANGELOG[0]!.version;
