// Real road photos from the RDD2022 dataset (CC BY-SA 4.0), with their
// hand-labeled YOLO pothole boxes, normalized 0-1 (x, y = top-left corner).
// Attribution: Settings > About > Photo credits (RDD2022, CC BY-SA 4.0).
type Box = { x: number; y: number; w: number; h: number };
export type RoadPhoto = { src: string; source: string; box: Box; alt: string };

export const photos = {
  lane: {
    src: '/images/photos/pothole-lane.jpg',
    source: 'RDD2022 Japan_003665',
    box: { x: 0.4733, y: 0.7717, w: 0.25, h: 0.0767 },
    alt: 'Pothole in the middle of a two-lane residential road',
  },
  overpass: {
    src: '/images/photos/pothole-overpass.jpg',
    source: 'RDD2022 Japan_010699',
    box: { x: 0.2367, y: 0.8817, w: 0.1917, h: 0.1183 },
    alt: 'Pothole near the lane edge under an overpass',
  },
  dirtRoad: {
    src: '/images/photos/pothole-dirt-road.jpg',
    source: 'RDD2022 India_004710',
    box: { x: 0.4292, y: 0.5861, w: 0.2167, h: 0.075 },
    alt: 'Pothole ahead on a dusty road, seen from a dash-mounted phone',
  },
  patch: {
    src: '/images/photos/pothole-patch.jpg',
    source: 'RDD2022 India_000997',
    box: { x: 0.1986, y: 0.6944, w: 0.4458, h: 0.2861 },
    alt: 'Large broken patch of asphalt in the near lane',
  },
  closeup: {
    src: '/images/photos/pothole-closeup.jpg',
    source: 'RDD2022 Japan_005423',
    box: { x: 0.4922, y: 0.4746, w: 0.1465, h: 0.1094 },
    alt: 'Close view of a small pothole beside a curb',
  },
} satisfies Record<string, RoadPhoto>;
