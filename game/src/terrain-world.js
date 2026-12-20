// terrain-world.js — Emberwind Valley, one recognisable place.
// One job: where everything is. A lake to scoop, a harbour town of 24
// houses that can burn, pine forest, a runway strip, ridge mountains on
// every side and 18 golden fire-gates strung over the valley. Six weathers
// dress the same geography. Pure data + height maths; drawing lives in
// render-valley.js, so tests can assert the world's shape headlessly.

import { clamp, hash2, makeRng } from './rng-seeded.js';

export const VALLEY = {
  floorFt: 820,                 // valley floor altitude
  lake: { x: -620, z: 420, radiusM: 430, name: 'Mirror Lake' },
  town: { x: 560, z: 780, name: 'Emberwind Harbour' },
  forest: { x: -240, z: 1500, name: 'Pinefall Forest' },
  runway: { x: 120, z: -980, headingDeg: 0, lengthM: 720, widthM: 46, name: 'Strip 36' },
  ridgeFt: 3100,
  boundsM: 3400,                // soft edge: turn back or meet the ridge
};

// Six weathers / biomes. Each is a full palette so the same valley reads
// as golden hour, harbour dusk, a lightning storm, first dawn, an ember-lit
// night and valley mist. Sorties pick one; T cycles them in free flight.
export const WEATHERS = [
  {
    id: 'golden', name: 'Golden Hour', windKt: 4, gustDeg: 210, visibilityM: 5200,
    skyTop: '#2e6fb7', skyMid: '#7db8dd', skyLow: '#f6c177', sun: '#fff3c4',
    sunAngle: 0.32, cloud: 'rgba(255,244,220,0.92)', cloudShade: 'rgba(214,164,120,0.55)',
    ridgeFar: '#5d7fa6', ridgeMid: '#46688c', ridgeNear: '#2f4f6e',
    fieldA: '#7fa653', fieldB: '#67934a', fieldC: '#a8b45e', forest: '#2e5d3a',
    lake: '#3f9db8', lakeGlint: '#ffe9a8', fog: 'rgba(246,193,119,0.16)', dark: 0,
  },
  {
    id: 'dusk', name: 'Harbour Dusk', windKt: 7, gustDeg: 160, visibilityM: 4400,
    skyTop: '#2b2a5e', skyMid: '#7a4a7e', skyLow: '#f08a4b', sun: '#ffd9a0',
    sunAngle: 0.12, cloud: 'rgba(255,205,170,0.85)', cloudShade: 'rgba(90,60,110,0.6)',
    ridgeFar: '#4a4478', ridgeMid: '#38325e', ridgeNear: '#272244',
    fieldA: '#5d7a45', fieldB: '#4c683a', fieldC: '#7d8a4c', forest: '#22402c',
    lake: '#38618c', lakeGlint: '#ffb37a', fog: 'rgba(240,138,75,0.14)', dark: 0.25,
  },
  {
    id: 'storm', name: 'Lightning Storm', windKt: 17, gustDeg: 300, visibilityM: 3000,
    skyTop: '#232c3d', skyMid: '#46586e', skyLow: '#8fa3b5', sun: '#cfd8e2',
    sunAngle: 0.55, cloud: 'rgba(70,84,104,0.95)', cloudShade: 'rgba(30,38,52,0.75)',
    ridgeFar: '#3d4c60', ridgeMid: '#2e3c4e', ridgeNear: '#202c3c',
    fieldA: '#55703f', fieldB: '#476336', fieldC: '#6d7f45', forest: '#1f3d29',
    lake: '#33566e', lakeGlint: '#b9cdd9', fog: 'rgba(143,163,181,0.28)', dark: 0.4,
    lightning: true,
  },
  {
    id: 'dawn', name: 'First Dawn', windKt: 3, gustDeg: 80, visibilityM: 5000,
    skyTop: '#3a5f9e', skyMid: '#a8c4e0', skyLow: '#ffd9b0', sun: '#fff0d0',
    sunAngle: 0.2, cloud: 'rgba(255,238,225,0.9)', cloudShade: 'rgba(190,170,190,0.5)',
    ridgeFar: '#6d87ad', ridgeMid: '#51708f', ridgeNear: '#37536e',
    fieldA: '#86a856', fieldB: '#6f9a4e', fieldC: '#b3ba63', forest: '#31603c',
    lake: '#4aa3bd', lakeGlint: '#fff0c0', fog: 'rgba(255,217,176,0.2)', dark: 0.05,
  },
  {
    id: 'ember-night', name: 'Ember Night', windKt: 6, gustDeg: 240, visibilityM: 3600,
    skyTop: '#0a1026', skyMid: '#1d2a4d', skyLow: '#5e3a3a', sun: '#e8ecf5',
    sunAngle: 0.68, cloud: 'rgba(40,52,84,0.9)', cloudShade: 'rgba(14,20,40,0.8)',
    ridgeFar: '#26355a', ridgeMid: '#1b2947', ridgeNear: '#121e35',
    fieldA: '#39502f', fieldB: '#2f4429', fieldC: '#4c5a33', forest: '#16281c',
    lake: '#1d3d5c', lakeGlint: '#ffd9a0', fog: 'rgba(94,58,58,0.18)', dark: 0.72,
    stars: true,
  },
  {
    id: 'mist', name: 'Valley Mist', windKt: 2, gustDeg: 40, visibilityM: 1900,
    skyTop: '#7d97ab', skyMid: '#b4c6d2', skyLow: '#e6e2d4', sun: '#f5efdd',
    sunAngle: 0.45, cloud: 'rgba(240,244,246,0.94)', cloudShade: 'rgba(180,196,206,0.65)',
    ridgeFar: '#8ba3b4', ridgeMid: '#7490a4', ridgeNear: '#5b788e',
    fieldA: '#7d9c5c', fieldB: '#6b8c52', fieldC: '#9cae6b', forest: '#3c6246',
    lake: '#6fa8ba', lakeGlint: '#f2ecd8', fog: 'rgba(230,226,212,0.42)', dark: 0.08,
  },
];

export function weatherById(id) {
  return WEATHERS.find((w) => w.id === id) ?? WEATHERS[0];
}

// Terrain height in feet. Flat where it must be (lake surface, runway,
// town), rolling fields between, and a ridge wall that rises hard past the
// valley bounds so "climb to safety" always has a ceiling with teeth.
export function terrainHeightFt(x, z) {
  const lakeD = Math.hypot(x - VALLEY.lake.x, z - VALLEY.lake.z);
  if (lakeD < VALLEY.lake.radiusM) return VALLEY.floorFt - 14;

  const rwy = VALLEY.runway;
  if (Math.abs(x - rwy.x) < 90 && Math.abs(z - rwy.z) < rwy.lengthM / 2 + 130) {
    return VALLEY.floorFt;
  }
  const townD = Math.hypot(x - VALLEY.town.x, z - VALLEY.town.z);
  const flatTown = clamp((townD - 260) / 420, 0, 1);

  const rolling = Math.sin(x * 0.0016 + 1.7) * Math.cos(z * 0.0013 - 0.6) * 150
    + Math.sin((x + z) * 0.00071) * 210
    + hash2(Math.floor(x / 240), Math.floor(z / 240), 7) * 90;

  const edge = Math.max(Math.abs(x), Math.abs(z - 300));
  const ridgeT = clamp((edge - 2100) / 1150, 0, 1);
  const ridge = ridgeT * ridgeT * (VALLEY.ridgeFt - VALLEY.floorFt)
    * (0.82 + hash2(Math.floor(x / 520), Math.floor(z / 520), 11) * 0.36);

  // The northern pass over Pinefall is the high ground the fire wants you
  // to climb over; the lake basin stays low, which is why diving there is
  // both the coolant and the trap.
  const pass = Math.exp(-Math.pow((z - 2050) / 620, 2)) * 520
    * clamp(1 - Math.abs(x + 200) / 1900, 0, 1);

  return VALLEY.floorFt + rolling * flatTown + ridge + pass * flatTown;
}

export function isOverLake(x, z) {
  return Math.hypot(x - VALLEY.lake.x, z - VALLEY.lake.z) < VALLEY.lake.radiusM * 0.94;
}

export function isOverTown(x, z) {
  return Math.hypot(x - VALLEY.town.x, z - VALLEY.town.z) < 430;
}

// The 24 burnable targets: harbour houses, harbour sheds and forest
// lookout cabins. Deterministic layout, named, each with a roof colour and
// a fire size. A sortie lights a subset; the rest stand as the town you
// are protecting, which is why they are drawn whether burning or not.
export function buildTargets() {
  const rng = makeRng(20261220);
  const targets = [];
  const houseNames = [
    'Net Loft', 'Harbourmaster House', 'Salt Store', 'Ferry Office',
    'Chandlery', 'Smokehouse', 'Tide Cottage', 'Anchor Inn',
    'Rope Walk', 'Sail Loft', 'Fish Market', 'Lantern House',
    'Cooperage', 'Customs House', 'Boathouse Row 1', 'Boathouse Row 2',
    'Boathouse Row 3', 'Gull Cottage', 'Beacon Keeper Cottage', 'Ice House',
  ];
  const roofs = ['#b5502f', '#8c4a34', '#c96a3b', '#7a5a44', '#a03d2d', '#5f6e7a'];
  for (let i = 0; i < 20; i++) {
    const row = Math.floor(i / 5);
    const col = i % 5;
    targets.push({
      id: `house-${i + 1}`,
      kind: 'house',
      name: houseNames[i],
      x: VALLEY.town.x - 300 + col * 148 + rng.range(-26, 26),
      z: VALLEY.town.z - 270 + row * 172 + rng.range(-30, 30),
      wM: rng.range(34, 52), dM: rng.range(30, 44), hM: rng.range(17, 30),
      roof: roofs[i % roofs.length],
      wall: ['#e8dcc4', '#dfcfae', '#efe6d2', '#d9c8a4'][i % 4],
      fireSize: rng.range(0.7, 1.25),
      burning: false, extinguished: false, health: 100,
    });
  }
  const cabinNames = ['Pinefall Lookout', 'Ranger Cabin', 'Sawmill Shed', 'Fire Cache'];
  for (let i = 0; i < 4; i++) {
    targets.push({
      id: `cabin-${i + 1}`,
      kind: 'cabin',
      name: cabinNames[i],
      x: VALLEY.forest.x - 380 + i * 255 + rng.range(-40, 40),
      z: VALLEY.forest.z + (i % 2 === 0 ? -190 : 210) + rng.range(-50, 50),
      wM: rng.range(28, 40), dM: rng.range(26, 36), hM: rng.range(15, 22),
      roof: '#6e4630', wall: '#c9a876',
      fireSize: rng.range(0.9, 1.45),
      burning: false, extinguished: false, health: 100,
    });
  }
  return targets;
}

// The 18 golden fire-gates: a slalom that teaches the valley. Low gates
// over the lake reward the dive; high gates over the pass punish the slow
// climb. Each is labelled, because a ring you can name is a ring you chase.
export function buildGates() {
  const raw = [
    ['EMBER GATE', 60, -260, 1320], ['LAKE GATE', -430, 180, 1080],
    ['SCOOP GATE', -700, 560, 990], ['HARBOUR GATE', 260, 560, 1240],
    ['ROOFTOP GATE', 620, 900, 1180], ['PINE GATE', -60, 1180, 1420],
    ['LOOKOUT GATE', -420, 1620, 1560], ['PASS GATE', 180, 1980, 1880],
    ['RIDGE GATE', 820, 1760, 1760], ['DUSK GATE', 1020, 980, 1380],
    ['FERRY GATE', 940, 240, 1160], ['RETURN GATE', 420, -420, 1260],
    ['STORM GATE', -980, 1080, 1640], ['CLIFF GATE', -1180, 240, 1480],
    ['MIST GATE', -180, -760, 1120], ['FINAL GATE', 120, -300, 1040],
    ['DAWN GATE', 760, 1420, 1520], ['LAST LIGHT GATE', -760, 1880, 1820],
  ];
  return raw.map(([label, x, z, altFt], i) => ({
    id: `gate-${i + 1}`, label, x, z, altFt,
    radiusM: 62, passed: false,
  }));
}

// Pine forest scatter: positions only, drawn as layered cones. Seeded, so
// the forest is the same forest on every load and in every screenshot.
export function buildForest(count = 260) {
  const rng = makeRng(99173);
  const trees = [];
  for (let i = 0; i < count; i++) {
    const x = VALLEY.forest.x + rng.range(-1150, 1150);
    const z = VALLEY.forest.z + rng.range(-760, 760);
    if (isOverLake(x, z) || isOverTown(x, z)) continue;
    trees.push({ x, z, hM: rng.range(20, 38), tint: rng.next() });
  }
  // A second belt along the lake's west shore, so the scoop run has a wall
  // of green on one side and open water on the other.
  for (let i = 0; i < 90; i++) {
    const a = rng.range(Math.PI * 0.55, Math.PI * 1.45);
    const r = VALLEY.lake.radiusM + rng.range(60, 300);
    trees.push({
      x: VALLEY.lake.x + Math.sin(a) * r,
      z: VALLEY.lake.z + Math.cos(a) * r,
      hM: rng.range(18, 34), tint: rng.next(),
    });
  }
  return trees;
}

// Harbour detail: boats at anchor, drawn as hull + mast near the town.
export function buildBoats(count = 9) {
  const rng = makeRng(4451);
  const boats = [];
  for (let i = 0; i < count; i++) {
    boats.push({
      x: VALLEY.town.x + rng.range(330, 620),
      z: VALLEY.town.z + rng.range(-420, 420),
      headingDeg: rng.range(0, 360),
      hull: ['#c94f38', '#e8e2d2', '#3f6e8c', '#d9a441'][i % 4],
      mastM: rng.range(22, 34),
    });
  }
  return boats;
}

export function buildWorld() {
  return {
    valley: VALLEY,
    targets: buildTargets(),
    gates: buildGates(),
    trees: buildForest(),
    boats: buildBoats(),
  };
}

// Counts the README and the cover strip quote. One source of truth, so the
// numbers on the tin are the numbers in the tin (asserted in test.mjs).
export function worldCounts(world = buildWorld()) {
  return {
    gates: world.gates.length,
    targets: world.targets.length,
    houses: world.targets.filter((t) => t.kind === 'house').length,
    cabins: world.targets.filter((t) => t.kind === 'cabin').length,
    weathers: WEATHERS.length,
    trees: world.trees.length,
    boats: world.boats.length,
  };
}
