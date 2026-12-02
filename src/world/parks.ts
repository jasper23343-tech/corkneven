/** Data-driven park layouts. Distances in metres, z increases downhill. */

export type KickerDef = {
  type: 'kicker';
  z: number; // start of take-off transition
  x: number; // lateral offset from the corridor centre line
  width: number;
  lipDeg: number; // world-space lip angle (upwards)
  lipHeight: number; // lip height above the local base snow
  deck: number; // flat deck length (the "gap")
  landingDeg: number; // landing slope angle (downwards)
  label: string;
};

export type RailDef = {
  type: 'rail';
  z: number;
  x: number;
  length: number;
  height: number; // above the base snow
  kind: 'rail' | 'box' | 'kink';
  label: string;
};

export type RollerDef = { type: 'roller'; z: number; height: number; length: number };

/** S-curve: between z and z + length the course slides sideways by `shift` metres (banked outside). */
export type BendDef = { type: 'bend'; z: number; length: number; shift: number };

/** Steeper section of slope: extra gradient over `length` metres. */
export type PitchDef = { type: 'pitch'; z: number; length: number; grade: number };

/** Natural ledge across the whole run: a small lip, a steep face `height` m tall, a steep landing. */
export type DropDef = { type: 'drop'; z: number; height: number };

export type FeatureDef = KickerDef | RailDef | RollerDef | BendDef | PitchDef | DropDef;

export type TreeKind = 'pine' | 'fir' | 'larch' | 'birch' | 'snag' | 'ghost';

export type ParkPalette = {
  skyTop: string;
  skyHorizon: string;
  sunColor: string;
  sunIntensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fog: string;
  snowTint: string;
  shadowTint: string;
  floodLights: boolean;
};

export type ParkDef = {
  id: string;
  name: string;
  subtitle: string;
  seed: number;
  slope: number; // base gradient (rise over run)
  length: number; // z of the finish gate
  meander: number; // corridor meander amplitude
  features: FeatureDef[];
  medals: [number, number, number];
  unlock: { park: string; medal: 0 | 1 | 2 | 3 } | null;
  palette: ParkPalette;
  /** Tree species and their weights, for the forest and the trees in the run. */
  trees: Array<[TreeKind, number]>;
  /** Height of the rideable side walls (m). */
  walls: number;
};

export const PARKS: ParkDef[] = [
  {
    id: 'larchwood',
    name: 'Larchwood',
    subtitle: 'Banked turns through the larches, five tables and a box line',
    seed: 1207,
    slope: 0.17,
    length: 1400,
    meander: 3,
    walls: 3.5,
    medals: [9000, 24000, 48000],
    unlock: null,
    trees: [['larch', 5], ['pine', 4], ['birch', 2]],
    features: [
      { type: 'bend', z: 45, length: 90, shift: 24 },
      { type: 'kicker', z: 160, x: 0, width: 9, lipDeg: 24, lipHeight: 1.6, deck: 7, landingDeg: 28, label: 'Table 1' },
      { type: 'bend', z: 222, length: 90, shift: -24.5 },
      { type: 'roller', z: 262, height: 0.9, length: 16 },
      { type: 'rail', z: 335, x: -5, length: 12, height: 0.55, kind: 'box', label: 'Ride-on box' },
      { type: 'rail', z: 335, x: 5, length: 12, height: 0.6, kind: 'rail', label: 'Flat-down rail' },
      { type: 'bend', z: 355, length: 90, shift: 24.5 },
      { type: 'kicker', z: 470, x: 0, width: 10, lipDeg: 26, lipHeight: 2.1, deck: 9, landingDeg: 30, label: 'Table 2' },
      { type: 'bend', z: 540, length: 90, shift: -24.5 },
      { type: 'roller', z: 572, height: 1.0, length: 16 },
      { type: 'roller', z: 598, height: 0.9, length: 14 },
      { type: 'rail', z: 650, x: 0, length: 16, height: 0.7, kind: 'rail', label: 'Down rail' },
      { type: 'kicker', z: 695, x: 0, width: 10, lipDeg: 27, lipHeight: 2.5, deck: 11, landingDeg: 31, label: 'Table 3' },
      { type: 'bend', z: 770, length: 90, shift: 24.5 },
      { type: 'pitch', z: 780, length: 70, grade: 0.08 },
      { type: 'roller', z: 875, height: 1.1, length: 14 },
      { type: 'roller', z: 892, height: 1.1, length: 14 },
      { type: 'roller', z: 909, height: 1.0, length: 14 },
      { type: 'kicker', z: 940, x: 0, width: 11, lipDeg: 27, lipHeight: 2.6, deck: 11, landingDeg: 31, label: 'Table 4' },
      { type: 'bend', z: 1015, length: 90, shift: -24 },
      { type: 'rail', z: 1125, x: -5, length: 16, height: 0.75, kind: 'kink', label: 'Kinked rail' },
      { type: 'rail', z: 1125, x: 5, length: 14, height: 0.6, kind: 'box', label: 'Down box' },
      { type: 'bend', z: 1148, length: 80, shift: 19.4 },
      { type: 'kicker', z: 1250, x: 0, width: 11, lipDeg: 28, lipHeight: 2.8, deck: 12, landingDeg: 32, label: 'Table 5' },
      { type: 'rail', z: 1345, x: 0, length: 18, height: 0.7, kind: 'rail', label: 'Closing rail' },
    ],
    palette: {
      skyTop: '#3d7fd6',
      skyHorizon: '#d9ecf7',
      sunColor: '#fff1dc',
      sunIntensity: 3.4,
      sunElevationDeg: 42,
      sunAzimuthDeg: 72,
      hemiSky: '#b9d6ff',
      hemiGround: '#6f88a8',
      hemiIntensity: 0.62,
      fog: '#c4daef',
      snowTint: '#e6edf5',
      shadowTint: '#6f92d6',
      floodLights: false,
    },
  },
  {
    id: 'bends',
    name: 'Bluebird Bends',
    subtitle: 'Nonstop S-turns, berms and rollers, small tables to play on',
    seed: 2741,
    slope: 0.2,
    length: 1170,
    meander: 0,
    walls: 4.5,
    medals: [8000, 22000, 45000],
    unlock: { park: 'larchwood', medal: 1 },
    trees: [['pine', 4], ['fir', 3], ['birch', 3]],
    features: [
      { type: 'bend', z: 40, length: 90, shift: 24.5 },
      { type: 'roller', z: 86, height: 0.9, length: 14 },
      { type: 'bend', z: 132, length: 90, shift: -24.5 },
      { type: 'roller', z: 176, height: 1.0, length: 14 },
      { type: 'kicker', z: 245, x: 0, width: 9, lipDeg: 25, lipHeight: 1.8, deck: 7, landingDeg: 28, label: 'Kicker A' },
      { type: 'bend', z: 308, length: 90, shift: 24.5 },
      { type: 'roller', z: 352, height: 1.0, length: 14 },
      { type: 'rail', z: 415, x: 0, length: 14, height: 0.55, kind: 'box', label: 'Bluebird box' },
      { type: 'bend', z: 437, length: 90, shift: -24.5 },
      { type: 'pitch', z: 445, length: 75, grade: 0.08 },
      { type: 'bend', z: 529, length: 90, shift: 24.5 },
      { type: 'roller', z: 574, height: 1.0, length: 14 },
      { type: 'kicker', z: 640, x: 0, width: 10, lipDeg: 26, lipHeight: 2.0, deck: 8, landingDeg: 29, label: 'Kicker B' },
      { type: 'bend', z: 706, length: 90, shift: -24.5 },
      { type: 'roller', z: 750, height: 0.9, length: 14 },
      { type: 'bend', z: 798, length: 90, shift: 24.5 },
      { type: 'roller', z: 843, height: 1.0, length: 14 },
      { type: 'rail', z: 905, x: 0, length: 16, height: 0.65, kind: 'rail', label: 'Valley rail' },
      { type: 'bend', z: 929, length: 90, shift: -24.5 },
      { type: 'pitch', z: 935, length: 75, grade: 0.07 },
      { type: 'kicker', z: 1040, x: 0, width: 10, lipDeg: 26, lipHeight: 2.2, deck: 9, landingDeg: 30, label: 'Kicker C' },
      { type: 'rail', z: 1120, x: 0, length: 14, height: 0.6, kind: 'kink', label: 'Exit kink' },
    ],
    palette: {
      skyTop: '#2f86e8',
      skyHorizon: '#e4f4ff',
      sunColor: '#fffaf0',
      sunIntensity: 3.7,
      sunElevationDeg: 50,
      sunAzimuthDeg: -35,
      hemiSky: '#c6e2ff',
      hemiGround: '#7a98b8',
      hemiIntensity: 0.66,
      fog: '#cfe6fa',
      snowTint: '#eef4fa',
      shadowTint: '#6a9ae0',
      floodLights: false,
    },
  },
  {
    id: 'glacier',
    name: 'Glacier Line',
    subtitle: 'Banked chutes, steep pitches and five big kickers',
    seed: 4419,
    slope: 0.19,
    length: 1520,
    meander: 3,
    walls: 4,
    medals: [22000, 60000, 120000],
    unlock: { park: 'larchwood', medal: 1 },
    trees: [['fir', 5], ['pine', 3], ['snag', 2]],
    features: [
      { type: 'bend', z: 50, length: 90, shift: -24.5 },
      { type: 'roller', z: 95, height: 1.0, length: 18 },
      { type: 'kicker', z: 190, x: 0, width: 11, lipDeg: 27, lipHeight: 2.4, deck: 9, landingDeg: 32, label: 'Glacier 1' },
      { type: 'bend', z: 260, length: 90, shift: 24.5 },
      { type: 'rail', z: 370, x: -5, length: 18, height: 0.8, kind: 'kink', label: 'Kinked rail' },
      { type: 'rail', z: 370, x: 5, length: 15, height: 0.65, kind: 'box', label: 'Down box' },
      { type: 'bend', z: 396, length: 90, shift: -24.5 },
      { type: 'pitch', z: 400, length: 70, grade: 0.12 },
      { type: 'kicker', z: 510, x: 0, width: 12, lipDeg: 28, lipHeight: 2.9, deck: 11, landingDeg: 33, label: 'Glacier 2' },
      { type: 'bend', z: 586, length: 90, shift: 24 },
      { type: 'kicker', z: 700, x: 0, width: 12, lipDeg: 29, lipHeight: 3.2, deck: 13, landingDeg: 34, label: 'Glacier 3' },
      { type: 'bend', z: 782, length: 90, shift: -24.5 },
      { type: 'roller', z: 826, height: 1.2, length: 18 },
      { type: 'rail', z: 895, x: 0, length: 22, height: 0.9, kind: 'rail', label: 'Long down rail' },
      { type: 'bend', z: 925, length: 80, shift: 19.4 },
      { type: 'kicker', z: 1030, x: 0, width: 12, lipDeg: 30, lipHeight: 3.6, deck: 15, landingDeg: 35, label: 'Glacier 4' },
      { type: 'bend', z: 1118, length: 90, shift: -24.5 },
      { type: 'pitch', z: 1120, length: 70, grade: 0.1 },
      { type: 'rail', z: 1228, x: -5, length: 16, height: 0.7, kind: 'box', label: 'Wide box' },
      { type: 'rail', z: 1228, x: 5, length: 18, height: 0.85, kind: 'rail', label: 'Handrail' },
      { type: 'kicker', z: 1275, x: 0, width: 13, lipDeg: 30, lipHeight: 3.8, deck: 16, landingDeg: 35, label: 'Glacier 5' },
      { type: 'bend', z: 1366, length: 80, shift: 19.4 },
      { type: 'rail', z: 1460, x: 0, length: 24, height: 0.9, kind: 'kink', label: 'Closing kink' },
    ],
    palette: {
      skyTop: '#4566b8',
      skyHorizon: '#ffd2a1',
      sunColor: '#ffb877',
      sunIntensity: 3.6,
      sunElevationDeg: 18,
      sunAzimuthDeg: -78,
      hemiSky: '#a9b2ea',
      hemiGround: '#8a6f86',
      hemiIntensity: 0.6,
      fog: '#e9c3b2',
      snowTint: '#e4dcd8',
      shadowTint: '#5f6fc4',
      floodLights: false,
    },
  },
  {
    id: 'rimewood',
    name: 'Rimewood',
    subtitle: 'Misty forest of snow ghosts, wave trains and steep chutes',
    seed: 6113,
    slope: 0.21,
    length: 1180,
    meander: 2,
    walls: 4.5,
    medals: [14000, 38000, 75000],
    unlock: { park: 'glacier', medal: 1 },
    trees: [['ghost', 7], ['fir', 2], ['snag', 1]],
    features: [
      { type: 'bend', z: 50, length: 90, shift: -24 },
      { type: 'pitch', z: 145, length: 35, grade: 0.1 },
      { type: 'kicker', z: 215, x: 0, width: 11, lipDeg: 28, lipHeight: 2.6, deck: 10, landingDeg: 32, label: 'Rime 1' },
      { type: 'bend', z: 288, length: 90, shift: 24.5 },
      { type: 'rail', z: 395, x: 0, length: 18, height: 0.8, kind: 'kink', label: 'Ghost kink' },
      { type: 'roller', z: 430, height: 1.3, length: 14 },
      { type: 'roller', z: 446, height: 1.3, length: 14 },
      { type: 'roller', z: 462, height: 1.2, length: 14 },
      { type: 'kicker', z: 495, x: 0, width: 12, lipDeg: 29, lipHeight: 3.0, deck: 12, landingDeg: 33, label: 'Rime 2' },
      { type: 'bend', z: 574, length: 90, shift: -24.5 },
      { type: 'pitch', z: 580, length: 70, grade: 0.12 },
      { type: 'bend', z: 666, length: 90, shift: 24.5 },
      { type: 'roller', z: 711, height: 1.1, length: 16 },
      { type: 'kicker', z: 780, x: 0, width: 12, lipDeg: 29, lipHeight: 3.4, deck: 14, landingDeg: 34, label: 'Rime 3' },
      { type: 'bend', z: 865, length: 90, shift: -24.5 },
      { type: 'rail', z: 975, x: -5, length: 16, height: 0.65, kind: 'box', label: 'Frost box' },
      { type: 'rail', z: 975, x: 5, length: 18, height: 0.8, kind: 'rail', label: 'Frost rail' },
      { type: 'bend', z: 1000, length: 80, shift: 19.4 },
      { type: 'roller', z: 1095, height: 1.3, length: 14 },
      { type: 'roller', z: 1112, height: 1.3, length: 14 },
      { type: 'roller', z: 1129, height: 1.2, length: 14 },
    ],
    palette: {
      skyTop: '#7f96b8',
      skyHorizon: '#e7eef3',
      sunColor: '#f4f6ff',
      sunIntensity: 2.4,
      sunElevationDeg: 30,
      sunAzimuthDeg: 40,
      hemiSky: '#d4e0ee',
      hemiGround: '#8a98aa',
      hemiIntensity: 0.8,
      fog: '#d6dfe7',
      snowTint: '#eef1f5',
      shadowTint: '#8296c0',
      floodLights: false,
    },
  },
  {
    id: 'drops',
    name: 'Eagle Drops',
    subtitle: 'Natural ledges to send, banked bends and three tables',
    seed: 5521,
    slope: 0.2,
    length: 1250,
    meander: 2,
    walls: 4,
    medals: [12000, 32000, 65000],
    unlock: { park: 'rimewood', medal: 1 },
    trees: [['fir', 4], ['snag', 3], ['larch', 2]],
    features: [
      { type: 'bend', z: 40, length: 90, shift: 24 },
      { type: 'drop', z: 150, height: 3.0 },
      { type: 'kicker', z: 230, x: 0, width: 11, lipDeg: 27, lipHeight: 2.4, deck: 9, landingDeg: 31, label: 'Ledge Table' },
      { type: 'bend', z: 300, length: 90, shift: -24.5 },
      { type: 'drop', z: 410, height: 4.0 },
      { type: 'rail', z: 485, x: 0, length: 14, height: 0.6, kind: 'box', label: 'Ledge box' },
      { type: 'bend', z: 507, length: 90, shift: 24.5 },
      { type: 'drop', z: 615, height: 5.0 },
      { type: 'roller', z: 690, height: 1.1, length: 14 },
      { type: 'roller', z: 706, height: 1.1, length: 14 },
      { type: 'kicker', z: 735, x: 0, width: 12, lipDeg: 29, lipHeight: 3.0, deck: 12, landingDeg: 33, label: 'Eagle Table' },
      { type: 'bend', z: 815, length: 90, shift: -24 },
      { type: 'drop', z: 925, height: 3.5 },
      { type: 'rail', z: 1000, x: -5, length: 16, height: 0.75, kind: 'kink', label: 'Cliff kink' },
      { type: 'rail', z: 1000, x: 5, length: 16, height: 0.65, kind: 'rail', label: 'Cliff rail' },
      { type: 'bend', z: 1024, length: 80, shift: 19.4 },
      { type: 'kicker', z: 1125, x: 0, width: 11, lipDeg: 28, lipHeight: 2.8, deck: 11, landingDeg: 32, label: 'Last Table' },
    ],
    palette: {
      skyTop: '#356fc8',
      skyHorizon: '#dce9f5',
      sunColor: '#fff0d8',
      sunIntensity: 3.5,
      sunElevationDeg: 35,
      sunAzimuthDeg: 110,
      hemiSky: '#b7cff0',
      hemiGround: '#6d7f99',
      hemiIntensity: 0.6,
      fog: '#c9dbee',
      snowTint: '#e9eef5',
      shadowTint: '#5f86d0',
      floodLights: false,
    },
  },
  {
    id: 'bigair',
    name: 'Neven Big Air',
    subtitle: 'A banked drop-in to one huge booter under the lights',
    seed: 9031,
    slope: 0.23,
    length: 560,
    meander: 0,
    walls: 3,
    medals: [11000, 28000, 50000],
    unlock: { park: 'glacier', medal: 1 },
    trees: [['pine', 5], ['fir', 3]],
    features: [
      { type: 'bend', z: 60, length: 90, shift: 22 },
      { type: 'kicker', z: 250, x: 0, width: 14, lipDeg: 30, lipHeight: 4.0, deck: 16, landingDeg: 36, label: 'Big Air' },
      { type: 'bend', z: 340, length: 70, shift: -14.8 },
      { type: 'rail', z: 430, x: -5, length: 16, height: 0.7, kind: 'box', label: 'Cool-down box' },
      { type: 'rail', z: 430, x: 5, length: 18, height: 0.8, kind: 'rail', label: 'Cool-down rail' },
    ],
    palette: {
      skyTop: '#0d1636',
      skyHorizon: '#5a4a86',
      sunColor: '#b8c4ff',
      sunIntensity: 1.2,
      sunElevationDeg: 26,
      sunAzimuthDeg: 75,
      hemiSky: '#6170b8',
      hemiGround: '#2a2c48',
      hemiIntensity: 0.55,
      fog: '#3c3d6b',
      snowTint: '#e8ecff',
      shadowTint: '#4a4f9a',
      floodLights: true,
    },
  },
];

export function getPark(id: string): ParkDef {
  return PARKS.find((p) => p.id === id) ?? PARKS[0];
}
