import { hazards } from './mock';
import type { PhotonPlace } from '../lib/photon';
import { cumulativeDistances, type Maneuver, type Route } from '../lib/navigation/valhalla';
import type { LatLon } from '../lib/geo';

export const sampleOrigin: LatLon = { lat: 37.4419, lon: -122.143 };

export const sampleDestination: PhotonPlace = {
  name: 'City Hall, Palo Alto',
  detail: '251 Hamilton St, Palo Alto, CA',
  lat: 37.4453,
  lon: -122.1604,
};

function makeRoute(id: string, points: LatLon[], durationS: number, maneuvers: Maneuver[]): Route {
  const cumulativeM = cumulativeDistances(points);
  return {
    id,
    points,
    cumulativeM,
    distanceM: cumulativeM[cumulativeM.length - 1]!,
    durationS,
    maneuvers,
  };
}

const route1 = makeRoute(
  'sample-route-0',
  [
    { lat: 37.4419, lon: -122.143 },
    { lat: 37.4426, lon: -122.1452 },
    { lat: 37.4438, lon: -122.1478 },
    { lat: 37.4448, lon: -122.151 },
    { lat: 37.4452, lon: -122.1556 },
    { lat: 37.4453, lon: -122.1604 },
  ],
  330,
  [
    {
      type: 0,
      instruction: 'Head northeast on Castro St',
      verbal: 'Head northeast on Castro St.',
      streetNames: ['Castro St'],
      beginIndex: 0,
      lengthM: 480,
      timeS: 70,
    },
    {
      type: 15,
      instruction: 'Turn left onto Bryant St',
      verbal: 'Turn left onto Bryant St.',
      streetNames: ['Bryant St'],
      beginIndex: 1,
      lengthM: 380,
      timeS: 55,
    },
    {
      type: 10,
      instruction: 'Turn right onto California Ave',
      verbal: 'Turn right onto California Ave.',
      streetNames: ['California Ave'],
      beginIndex: 3,
      lengthM: 520,
      timeS: 75,
    },
    {
      type: 4,
      instruction: 'Arrive at City Hall, Palo Alto',
      verbal: 'Arrive at City Hall, Palo Alto.',
      streetNames: [],
      beginIndex: 5,
      lengthM: 0,
      timeS: 0,
    },
  ],
);

const route2 = makeRoute(
  'sample-route-1',
  [
    { lat: 37.4419, lon: -122.143 },
    { lat: 37.4412, lon: -122.1475 },
    // passes the sample potholes so route ranking has something to compare
    { lat: hazards[0]!.lat, lon: hazards[0]!.lon },
    { lat: 37.4408, lon: -122.152 },
    { lat: 37.4422, lon: -122.156 },
    { lat: 37.4441, lon: -122.158 },
    { lat: 37.4453, lon: -122.1604 },
  ],
  400,
  [
    {
      type: 0,
      instruction: 'Head southeast on Page Mill Rd',
      verbal: 'Head southeast on Page Mill Rd.',
      streetNames: ['Page Mill Rd'],
      beginIndex: 0,
      lengthM: 560,
      timeS: 80,
    },
    {
      type: 15,
      instruction: 'Turn left onto Powell St',
      verbal: 'Turn left onto Powell St.',
      streetNames: ['Powell St'],
      beginIndex: 3,
      lengthM: 300,
      timeS: 45,
    },
    {
      type: 16,
      instruction: 'Bear left onto Forest Ave',
      verbal: 'Bear left onto Forest Ave.',
      streetNames: ['Forest Ave'],
      beginIndex: 4,
      lengthM: 420,
      timeS: 60,
    },
    {
      type: 10,
      instruction: 'Turn right onto Hamilton St',
      verbal: 'Turn right onto Hamilton St.',
      streetNames: ['Hamilton St'],
      beginIndex: 5,
      lengthM: 300,
      timeS: 45,
    },
    {
      type: 4,
      instruction: 'Arrive at City Hall, Palo Alto',
      verbal: 'Arrive at City Hall, Palo Alto.',
      streetNames: [],
      beginIndex: 6,
      lengthM: 0,
      timeS: 0,
    },
  ],
);

export const sampleRoutes: Route[] = [route1, route2];