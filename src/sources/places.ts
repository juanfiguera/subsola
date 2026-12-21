import type { RegionId } from '../regions';

/**
 * Landmarks and neighborhoods people type instead of an address ("Times Square", "Williamsburg"),
 * each pinned to a real street address at or in it that the city's own geocoder finds, so
 * picking one loads like any other row. Hand-checked: every query here was run through the
 * city's geocoder (geocodeIn) and its point read against the map. Public places and the landmark
 * buildings and arenas people navigate by (Empire State Building, Barclays Center), never a shop
 * or a company as such. Keep the list short; a place earns its row by being searched for.
 */
export interface KnownPlace {
  name: string;
  /** Other names people use: "Grand Central" for Grand Central Terminal. */
  aliases?: string[];
  city: RegionId;
  /** What the row shows after the name: the borough or the city. */
  place: string;
  /** What to hand the city's geocoder, spelled the way indexQuery would. */
  query: string;
}

const nyc = (name: string, place: string, line: string, aliases?: string[]): KnownPlace => ({
  name,
  ...(aliases && { aliases }),
  city: 'nyc',
  place,
  query: `${line}, ${place}`,
});

const inCity =
  (city: RegionId, place: string) =>
  (name: string, query: string, aliases?: string[]): KnownPlace => ({
    name,
    ...(aliases && { aliases }),
    city,
    place,
    query,
  });

const dc = inCity('dc', 'Washington, DC');
const sf = inCity('sf', 'San Francisco');
// LA's and San Diego's locators find nothing for a bare street line; the ZIP goes along.
const la = inCity('la', 'Los Angeles');
const sd = inCity('sd', 'San Diego');
const sea = inCity('sea', 'Seattle');
const den = inCity('den', 'Denver');
const chi = inCity('chi', 'Chicago');
const dal = inCity('dal', 'Dallas');
const sj = inCity('sj', 'San Jose');
const mia = inCity('mia', 'Miami');

export const KNOWN_PLACES: KnownPlace[] = [
  // Manhattan's landmarks.
  nyc('Times Square', 'Manhattan', '1560 BROADWAY'),
  nyc('Union Square', 'Manhattan', '33 UNION SQ W'),
  nyc('Grand Central Terminal', 'Manhattan', '89 E 42 ST', ['Grand Central']),
  nyc('Penn Station', 'Manhattan', '401 7 AVE', ['Pennsylvania Station']),
  nyc('Wall Street', 'Manhattan', '11 WALL ST'),
  nyc('City Hall', 'Manhattan', '260 BROADWAY'),
  nyc('Washington Square Park', 'Manhattan', '29 WASHINGTON SQ W'),
  nyc('Central Park', 'Manhattan', '830 5 AVE'),
  nyc('Columbus Circle', 'Manhattan', '10 COLUMBUS CIR'),
  nyc('Herald Square', 'Manhattan', '1328 BROADWAY'),
  nyc('Madison Square Park', 'Manhattan', '11 MADISON AVE'),
  nyc('Bryant Park', 'Manhattan', '476 5 AVE'),
  nyc('World Trade Center', 'Manhattan', '180 GREENWICH ST', ['WTC']),
  nyc('Battery Park', 'Manhattan', '1 BATTERY PL'),
  nyc('South Street Seaport', 'Manhattan', '19 FULTON ST'),
  nyc('The High Line', 'Manhattan', '820 WASHINGTON ST', ['High Line']),
  nyc('Lincoln Center', 'Manhattan', '1941 BROADWAY'),
  nyc('Empire State Building', 'Manhattan', '350 5 AVE'),
  // GeoSearch needs PLAZA spelled out; see indexQuery.
  nyc('Rockefeller Center', 'Manhattan', '30 ROCKEFELLER PLAZA', ['Rockefeller Plaza']),
  // Manhattan's neighborhoods.
  nyc('SoHo', 'Manhattan', '560 BROADWAY'),
  nyc('Tribeca', 'Manhattan', '100 HUDSON ST'),
  nyc('Financial District', 'Manhattan', '70 PINE ST', ['FiDi']),
  nyc('Chinatown', 'Manhattan', '70 MOTT ST'),
  nyc('Little Italy', 'Manhattan', '151 MULBERRY ST'),
  nyc('Lower East Side', 'Manhattan', '97 ORCHARD ST'),
  nyc('East Village', 'Manhattan', '1 ST MARKS PL'),
  nyc('Greenwich Village', 'Manhattan', '130 W 4 ST', ['West Village']),
  nyc('Chelsea', 'Manhattan', '202 W 23 ST'),
  nyc('Flatiron District', 'Manhattan', '175 5 AVE', ['Flatiron']),
  nyc('Gramercy Park', 'Manhattan', '28 GRAMERCY PARK S', ['Gramercy']),
  nyc("Hell's Kitchen", 'Manhattan', '600 9 AVE', ['Clinton']),
  nyc('Upper East Side', 'Manhattan', '1000 5 AVE', ['UES']),
  nyc('Upper West Side', 'Manhattan', '2000 BROADWAY', ['UWS']),
  nyc('Harlem', 'Manhattan', '163 W 125 ST'),
  nyc('Washington Heights', 'Manhattan', '600 W 181 ST'),
  // The other boroughs.
  nyc('Williamsburg', 'Brooklyn', '200 BEDFORD AVE'),
  nyc('DUMBO', 'Brooklyn', '55 WASHINGTON ST'),
  nyc('Brooklyn Heights', 'Brooklyn', '150 MONTAGUE ST'),
  nyc('Downtown Brooklyn', 'Brooklyn', '209 JORALEMON ST', ['Brooklyn Borough Hall']),
  nyc('Brooklyn Bridge Park', 'Brooklyn', '334 FURMAN ST'),
  nyc('Park Slope', 'Brooklyn', '300 7 AVE'),
  nyc('Prospect Park', 'Brooklyn', '95 PROSPECT PARK W'),
  nyc('Greenpoint', 'Brooklyn', '800 MANHATTAN AVE'),
  nyc('Bedford-Stuyvesant', 'Brooklyn', '1368 FULTON ST', ['Bed-Stuy']),
  nyc('Coney Island', 'Brooklyn', '1208 SURF AVE'),
  nyc('Barclays Center', 'Brooklyn', '620 ATLANTIC AVE'),
  nyc('Astoria', 'Queens', '30-01 STEINWAY ST'),
  nyc('Long Island City', 'Queens', '45-40 VERNON BLVD', ['LIC']),
  nyc('Jackson Heights', 'Queens', '82-01 37 AVE'),
  nyc('Flushing', 'Queens', '41-17 MAIN ST'),
  nyc('Fordham', 'Bronx', '400 E FORDHAM RD'),
  nyc('Bronx Zoo', 'Bronx', '2300 SOUTHERN BLVD'),
  nyc('Yankee Stadium', 'Bronx', '1 E 161 ST'),
  nyc('St. George', 'Staten Island', '10 RICHMOND TER', ['Staten Island Ferry']),

  dc('Union Station', '50 MASSACHUSETTS AVENUE NE'),
  dc('The White House', '1600 PENNSYLVANIA AVENUE NW', ['White House']),
  dc('Freedom Plaza', '1350 PENNSYLVANIA AVENUE NW', ['Wilson Building']),
  dc('Eastern Market', '225 7TH STREET SE', ['Capitol Hill']),
  dc('Georgetown', '3200 M STREET NW'),
  dc('Dupont Circle', '1 DUPONT CIRCLE NW'),

  sf('Union Square', '333 POST ST'),
  sf('City Hall', '1 DR CARLTON B GOODLETT PL', ['Civic Center']),
  sf('Golden Gate Park', '501 STANYAN ST'),
  sf('Chinatown', '700 GRANT AVE'),
  sf('Mission District', '500 VALENCIA ST', ['The Mission']),
  sf("Fisherman's Wharf", '2801 LEAVENWORTH ST'),
  sf('Fort Mason', '2 MARINA BLVD'),

  la('City Hall', '200 N SPRING ST, 90012'),
  la('Union Station', '800 N ALAMEDA ST, 90012'),
  la('Grand Park', '200 N GRAND AVE, 90012'),
  la('Griffith Observatory', '2800 E OBSERVATORY RD, 90027', ['Griffith Park']),
  la('Hollywood', '6400 HOLLYWOOD BLVD, 90028'),

  sd('Balboa Park', '1549 EL PRADO, 92101'),
  sd('City Hall', '202 C ST, 92101'),
  sd('Gaslamp Quarter', '500 5TH AVE, 92101', ['Gaslamp']),
  sd('Old Town', '4002 WALLACE ST, 92110'),
  sd('La Jolla Cove', '1100 COAST BLVD, 92037', ['La Jolla']),

  sea('Pike Place Market', '85 PIKE ST', ['Pike Place']),
  sea('City Hall', '600 4TH AVE'),
  sea('Pioneer Square', '100 YESLER WAY'),
  sea('Seattle Center', '400 BROAD ST', ['Space Needle']),
  sea('Central Library', '1000 4TH AVE'),

  den('Union Station', '1701 WYNKOOP ST', ['LoDo']),
  den('State Capitol', '200 E COLFAX AVE', ['Capitol Hill']),
  den('Civic Center', '1437 BANNOCK ST', ['City and County Building']),
  den('Larimer Square', '1430 LARIMER ST'),
  den('City Park', '2001 COLORADO BLVD'),

  chi('Millennium Park', '78 E WASHINGTON ST', ['Chicago Cultural Center']),
  chi('Navy Pier', '600 E GRAND AVE'),
  chi('Lincoln Park Zoo', '2200 N CANNON DR', ['Lincoln Park']),
  chi('Wicker Park', '1425 N DAMEN AVE'),
  chi('Wrigleyville', '1060 W ADDISON ST', ['Wrigley Field']),

  dal('City Hall', '1500 MARILLA ST'),
  dal('Klyde Warren Park', '2012 WOODALL RODGERS FWY'),
  dal('Dealey Plaza', '411 ELM ST'),
  dal('Deep Ellum', '2600 MAIN ST'),
  dal('Fair Park', '3809 GRAND AVE'),
  dal('Bishop Arts District', '408 N BISHOP AVE', ['Bishop Arts']),

  sj('City Hall', '200 E SANTA CLARA ST'),
  sj('Diridon Station', '65 CAHILL ST'),
  sj('Japantown', '565 N 5TH ST'),
  sj('Plaza de Cesar Chavez', '1 S MARKET ST', ['Downtown San Jose']),
  sj('Paseo de San Antonio', '100 PASEO DE SAN ANTONIO'),

  mia('Bayfront Park', '301 BISCAYNE BLVD'),
  mia('Little Havana', '1442 SW 8TH ST', ['Calle Ocho']),
  mia('Brickell', '801 BRICKELL AVE'),
  mia('Wynwood', '2520 NW 2ND AVE'),
  mia('Vizcaya', '3251 S MIAMI AVE'),
  mia('City Hall', '3500 PAN AMERICAN DR', ['Coconut Grove']),
];

/** New York's boroughs by a point near their middle, to tell which one the map is over. */
const BOROUGH_CENTERS: [string, number, number][] = [
  ['Manhattan', -73.971, 40.776],
  ['Brooklyn', -73.949, 40.65],
  ['Queens', -73.82, 40.705],
  ['Bronx', -73.865, 40.845],
  ['Staten Island', -74.15, 40.58],
];

/**
 * The borough nearest a point in New York, roughly: good enough to put the Broadway in view
 * before the others, which is all it's for.
 */
export const nearestBorough = ([lng, lat]: [number, number]): string =>
  BOROUGH_CENTERS.reduce(
    (best, [name, x, y]) => {
      const distance = Math.hypot((lng - x) * Math.cos((lat * Math.PI) / 180), lat - y);
      return distance < best.distance ? { name, distance } : best;
    },
    { name: 'Manhattan', distance: Infinity },
  ).name;
