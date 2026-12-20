// test.mjs — EMBERWIND RESCUE, verified headlessly.
// Flies the same pure modules the browser flies: physics, the fire twist,
// scoop/drop, landing verdicts, scoring, content counts, and the entry
// caps (screenshots, no network references, live README badges).
// Run: node test.mjs   (exit 1 on any failure; CI runs this + dossier)

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeRng, hash2, wrapDegrees, headingDelta, bearingTo, formatClock } from './game/src/rng-seeded.js';
import {
  createPlane, stepPlane, isStalled, stallSpeedKt, liftFactor,
  turnRateDegPerSec, judgeLanding, applyTouchdown, envelopeWarning,
  STALL_KT, MAX_KT,
} from './game/src/flight-physics.js';
import {
  createFireState, stepFire, airflowCooling, fireGrowth, canScoop,
  stepScoop, dropWater, dropEffect, twistReadout, TANK_LITRES,
} from './game/src/fire-wing-model.js';
import {
  buildWorld, worldCounts, terrainHeightFt, isOverLake, WEATHERS, VALLEY,
} from './game/src/terrain-world.js';
import {
  SORTIES, buildObjectives, gatePassed, scoreSortie, starsForScore,
  debriefLines, contentCounts,
} from './game/src/missions-sorties.js';

const here = dirname(fileURLToPath(import.meta.url));
const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: Boolean(condition), detail });
}
function near(a, b, eps = 0.001) { return Math.abs(a - b) <= eps; }
function fly(plane, input, seconds, env = {}) {
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) stepPlane(plane, input, 1 / 60, env);
  return plane;
}
const idle = { throttleDelta: 0, bankInput: 0, pitchInput: 0, mouseBank: 0, mousePitch: 0 };

// --- content counts: the numbers on the tin -------------------------------
const world = buildWorld();
const counts = worldCounts(world);
const content = contentCounts(world);
check('4 sorties', SORTIES.length === 4);
check('18 fire-gates in world', counts.gates === 18, `${counts.gates}`);
check('6 weathers/biomes', counts.weathers === 6 && WEATHERS.length === 6);
check('24 targets (20 houses + 4 cabins)', counts.targets === 24 && counts.houses === 20 && counts.cabins === 4);
check('800L tank', TANK_LITRES === 800 && content.tankLitres === 800);
check('sorties fly distinct gates', content.gatesFlown >= 16, `${content.gatesFlown}`);
check('every sortie lights 6 targets', SORTIES.every((s) => s.targetIds.length === 6));
check('every sortie has 2 drop targets', SORTIES.every((s) => s.dropTargetIds.length === 2));
check('objective chain ends with landing',
  SORTIES.every((s) => buildObjectives(s).at(-1).kind === 'land'));
check('objective chain has scoop before each drop', SORTIES.every((s) => {
  const kinds = buildObjectives(s).map((o) => o.kind);
  return kinds.filter((k) => k === 'scoop').length === 2
    && kinds.filter((k) => k === 'drop').length === 2;
}));
check('weather ids unique', new Set(WEATHERS.map((w) => w.id)).size === 6);
check('storm weather has lightning + strongest wind',
  WEATHERS.find((w) => w.id === 'storm').lightning
  && WEATHERS.every((w) => w.windKt <= WEATHERS.find((x) => x.id === 'storm').windKt));
check('gate labels unique', new Set(world.gates.map((g) => g.label)).size === 18);
check('target names unique', new Set(world.targets.map((t) => t.name)).size === 24);

// --- terrain ---------------------------------------------------------------
check('lake surface is low and flat',
  terrainHeightFt(VALLEY.lake.x, VALLEY.lake.z) === VALLEY.floorFt - 14);
check('runway is flat at valley floor',
  terrainHeightFt(VALLEY.runway.x, VALLEY.runway.z) === VALLEY.floorFt);
check('ridge rises past valley edge',
  terrainHeightFt(3200, 300) > VALLEY.floorFt + 900);
check('isOverLake true at lake centre, false at town',
  isOverLake(VALLEY.lake.x, VALLEY.lake.z) && !isOverLake(VALLEY.town.x, VALLEY.town.z));

// --- rng / helpers -----------------------------------------------------------
const rngA = makeRng(42);
const rngB = makeRng(42);
check('seeded rng is deterministic',
  [rngA.next(), rngA.next(), rngA.next()].join() === [rngB.next(), rngB.next(), rngB.next()].join());
check('hash2 stable + in range', hash2(3, 4, 5) === hash2(3, 4, 5) && hash2(3, 4, 5) >= 0 && hash2(3, 4, 5) < 1);
check('wrapDegrees', wrapDegrees(-10) === 350 && wrapDegrees(370) === 10);
check('headingDelta shortest way', headingDelta(350, 10) === 20 && headingDelta(10, 350) === -20);
check('bearingTo north/east',
  near(bearingTo(0, 0, 0, 100), 0, 0.01) && near(bearingTo(0, 0, 100, 0), 90, 0.01));
check('formatClock', formatClock(75) === '1:15' && formatClock(0) === '0:00');

// --- flight physics ------------------------------------------------------------
check('stall speed is 62kt clean', STALL_KT === 62 && stallSpeedKt(0) === 62);
check('burned wing stalls faster', stallSpeedKt(80) > stallSpeedKt(0) + 10);
check('isStalled below 62, flying above', isStalled(55) && !isStalled(80));
check('lift fades under stall + damage',
  liftFactor(110, 0) === 1 && liftFactor(45, 0) < 0.4 && liftFactor(110, 100) < 0.6);
check('bank turns: steep+slow turns faster than shallow+fast',
  turnRateDegPerSec(45, 80) > turnRateDegPerSec(15, 140) * 2);
check('no bank, no turn', near(turnRateDegPerSec(0, 110), 0, 0.001));

const climber = fly(createPlane({ altFt: 2000, speedKt: 110, throttle: 0.9 }),
  { ...idle, pitchInput: 1 }, 4, { groundFt: 820 });
check('pitch up climbs (and bleeds speed)', climber.altFt > 2050 && climber.vsFpm > 200);
const diver = fly(createPlane({ altFt: 2600, speedKt: 100, throttle: 0.5 }),
  { ...idle, pitchInput: -1 }, 4, { groundFt: 820 });
check('dive descends and gains speed', diver.altFt < 2500 && diver.speedKt > 112);
const banker = fly(createPlane({ altFt: 2000, speedKt: 110, throttle: 0.8 }),
  { ...idle, bankInput: 1 }, 3, { groundFt: 820 });
check('right bank turns right', banker.headingDeg > 8 && banker.headingDeg < 90);
const throttler = fly(createPlane({ throttle: 0.4 }), { ...idle, throttleDelta: 0.55 }, 2, { groundFt: 0 });
check('throttle lever moves and clamps', throttler.throttle > 0.9 && throttler.throttle <= 1);
const fuelBurner = fly(createPlane({ throttle: 1, fuelPct: 50 }), idle, 10, { groundFt: 0 });
check('full throttle burns fuel', fuelBurner.fuelPct < 42);
const staller = fly(createPlane({ altFt: 3000, speedKt: 58, throttle: 0.1 }),
  { ...idle, pitchInput: 1 }, 3, { groundFt: 820 });
check('slow + nose up = stall sink', staller.stalled && staller.vsFpm < -300);
check('envelope warning names the stall',
  envelopeWarning({ ...createPlane(), stalled: true, speedKt: 50 }, 0).includes('STALL'));
check('redline exists', MAX_KT > 150);

// --- the fire twist --------------------------------------------------------------
check('dive airflow cools more than climb airflow',
  airflowCooling(140, -18) > airflowCooling(80, 12) + 0.8);
check('slow climb grows fire fastest',
  fireGrowth(72, 14) > fireGrowth(130, -16) * 3);

const diveFire = createFireState({ intensity: 0.7 });
const divePlane = { speedKt: 142, pitchDeg: -17 };
for (let i = 0; i < 600; i++) stepFire(diveFire, divePlane, 1 / 60);
check('10s fast dive starves the fire', diveFire.intensity < 0.25, `${diveFire.intensity.toFixed(2)}`);

const climbFire = createFireState({ intensity: 0.45 });
const climbPlane = { speedKt: 78, pitchDeg: 13 };
for (let i = 0; i < 600; i++) stepFire(climbFire, climbPlane, 1 / 60);
check('10s slow climb feeds the fire', climbFire.intensity > 0.85, `${climbFire.intensity.toFixed(2)}`);
check('climbing hot damages the wing more than diving',
  climbFire.wingDamagePct > diveFire.wingDamagePct + 4);
check('damage never heals', (() => {
  const f = createFireState({ intensity: 0, wingDamagePct: 40 });
  for (let i = 0; i < 300; i++) stepFire(f, { speedKt: 130, pitchDeg: -10 }, 1 / 60);
  return f.wingDamagePct >= 40;
})());
check('twist readout: dive wins, climb loses',
  twistReadout({ speedKt: 140, pitchDeg: -16 }, createFireState()).verdict.includes('AIRFLOW')
  && twistReadout({ speedKt: 76, pitchDeg: 13 }, createFireState()).verdict.includes('FIRE'));

// --- scoop + drop ------------------------------------------------------------------
const scoopPlane = createPlane({ speedKt: 94 });
check('can scoop low over lake', canScoop(scoopPlane, 55, true, createFireState()).ok);
check('cannot scoop high', !canScoop(scoopPlane, 400, true, createFireState()).ok);
check('cannot scoop over town', !canScoop(scoopPlane, 55, false, createFireState()).ok);
check('cannot scoop too fast', !canScoop(createPlane({ speedKt: 160 }), 55, true, createFireState()).ok);
check('cannot scoop with scoops up',
  !canScoop(scoopPlane, 55, true, createFireState({ scoopsArmed: false })).ok);
const tank = createFireState();
for (let i = 0; i < 180; i++) stepScoop(tank, scoopPlane, 55, true, 1 / 60);
check('3s skim fills most of the tank', tank.waterLitres > 700, `${Math.round(tank.waterLitres)}L`);
for (let i = 0; i < 180; i++) stepScoop(tank, scoopPlane, 55, true, 1 / 60);
check('tank caps at 800L', tank.waterLitres === TANK_LITRES);
check('drop releases the tank', dropWater(tank) === TANK_LITRES && tank.waterLitres === 0);
check('dribble drop refused', dropWater(createFireState({ waterLitres: 30 })) === 0);
check('full tank on target extinguishes', dropEffect(800, 18, 320).extinguished);
check('missed-wide drop fails', !dropEffect(800, 420, 320).extinguished);
check('thin drop from high fails', !dropEffect(90, 60, 1600).extinguished);
check('direct hit beats near miss',
  dropEffect(800, 5, 300).quality > dropEffect(800, 90, 300).quality);

// --- gates + landing ------------------------------------------------------------------
const gate = world.gates[0];
check('gate pass inside ring',
  gatePassed({ x: gate.x, z: gate.z, altFt: gate.altFt }, gate));
check('gate miss far away',
  !gatePassed({ x: gate.x + 600, z: gate.z, altFt: gate.altFt }, gate));

const rwy = VALLEY.runway;
function touchdown(overrides) {
  return judgeLanding(createPlane({
    x: rwy.x, z: rwy.z, headingDeg: 0, speedKt: 92, vsFpm: -180, bankDeg: 2,
    ...overrides,
  }), rwy);
}
check('gentle aligned touchdown = greased', touchdown({}).verdict === 'greased');
check('firm arrival = firm', touchdown({ vsFpm: -560, speedKt: 108 }).verdict === 'firm');
check('off-strip touchdown = crash', touchdown({ x: rwy.x + 500 }).verdict === 'crash');
check('sideways touchdown = crash', touchdown({ headingDeg: 90 }).verdict === 'crash');
check('arrival at -1400 fpm = crash', touchdown({ vsFpm: -1400 }).verdict === 'crash');
check('wing-down touchdown = crash', touchdown({ bankDeg: 32 }).verdict === 'crash');
const landedPlane = applyTouchdown(createPlane(), touchdown({}));
check('applyTouchdown lands, not crashes', landedPlane.landed && !landedPlane.crashed);

// --- scoring + debrief ------------------------------------------------------------------
const greatStats = {
  gatesPassed: 5, targetsSaved: 2, scoopsCompleted: 2, landingVerdict: 'greased',
  wingDamagePct: 18, fireOut: true, finished: true, seconds: 240,
  parSeconds: 300, crashed: false, litresDropped: 1520, peakIntensity: 0.7,
  fuelPct: 31, secondsDivingToCool: 22, secondsClimbingHot: 3,
};
const greatScore = scoreSortie(greatStats);
check('great sortie scores high + 3 stars',
  greatScore.total > 4200 && starsForScore(greatScore.total) === 3, `${greatScore.total}`);
const crashScore = scoreSortie({ ...greatStats, crashed: true, landingVerdict: 'crash', gatesPassed: 1, targetsSaved: 0 });
check('crash scores far below greased', crashScore.total < greatScore.total - 2000);
check('stars ladder', starsForScore(5000) === 3 && starsForScore(3400) === 2
  && starsForScore(2000) === 1 && starsForScore(400) === 0);
const lines = debriefLines(SORTIES[0], greatStats, greatScore);
check('debrief tells the story (dive credit + greased + score)',
  lines.some((l) => l.includes('dived')) && lines.some((l) => l.includes('greased'))
  && lines.at(-1).includes('Score'));

// --- entry files + caps ---------------------------------------------------------------------
const requiredFiles = [
  'LICENSE', 'README.md', 'main.ts', 'package.json', 'test.mjs',
  'vendor/makefun-game.ts', 'game/index.html',
  'game/src/main.js', 'game/src/flight-physics.js', 'game/src/fire-wing-model.js',
  'game/src/terrain-world.js', 'game/src/render-valley.js', 'game/src/aircraft-art.js',
  'game/src/cockpit-instruments.js', 'game/src/hud-tapes.js',
  'game/src/missions-sorties.js', 'game/src/input-controls.js',
  'game/src/audio-engine.js', 'game/src/shot-scenes.js', 'game/src/rng-seeded.js',
  '.github/workflows/verify.yml',
];
check('all entry files present', requiredFiles.every((f) => existsSync(join(here, f))),
  requiredFiles.filter((f) => !existsSync(join(here, f))).join(','));

const indexHtml = readFileSync(join(here, 'game/index.html'), 'utf8');
check('index loads main module, no network refs',
  indexHtml.includes('./src/main.js')
  && !/https?:\/\//.test(indexHtml)
  && indexHtml.includes('<title>EMBERWIND RESCUE'));

const srcDir = join(here, 'game/src');
let authoredLines = 0;
let networkRefs = 0;
for (const file of readdirSync(srcDir)) {
  const text = readFileSync(join(srcDir, file), 'utf8');
  authoredLines += text.split('\n').length;
  if (/https?:\/\//.test(text)) networkRefs += 1;
}
check('no network URLs in game source', networkRefs === 0);
check('authored game source is substantial (2000+ lines)', authoredLines >= 2000, `${authoredLines} lines`);

const readme = readFileSync(join(here, 'README.md'), 'utf8');
check('README has live make.fun badge (not static shields)',
  readme.includes('https://make.fun/badge/best-flight-game-20261220-1200.svg'));
check('README has live rank + reward badges',
  readme.includes('/rank.svg') && readme.includes('/reward.svg'));
check('README links the bounty',
  readme.includes('https://make.fun/bounty/best-flight-game-20261220-1200'));
check('README title carries the counted content',
  readme.includes('4 sorties, 18 fire-gates, 6 weathers, 24 targets'));
check('LICENSE is MIT', readFileSync(join(here, 'LICENSE'), 'utf8').startsWith('MIT License'));
check('verify workflow runs tests + dossier',
  readFileSync(join(here, '.github/workflows/verify.yml'), 'utf8').includes('node test.mjs'));

// Screenshots: 4 JPEGs, each <=256KiB, long side <=1280, short side >=480.
function jpegSize(buffer) {
  let offset = 2;
  while (offset < buffer.length - 9) {
    if (buffer[offset] !== 0xff) { offset += 1; continue; }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}
const shotDir = join(here, 'screenshots');
const shots = existsSync(shotDir)
  ? readdirSync(shotDir).filter((f) => !f.startsWith('.')).sort()
  : [];
check('exactly 4 screenshots, cover first', shots.length === 4 && shots[0].startsWith('1-'),
  shots.join(','));
for (const shot of shots) {
  const path = join(shotDir, shot);
  const bytes = statSync(path).size;
  const dims = jpegSize(readFileSync(path));
  check(`screenshot ${shot} <=256KiB`, bytes <= 262144, `${bytes} bytes`);
  check(`screenshot ${shot} is 1280x720 JPEG`,
    dims && dims.width === 1280 && dims.height === 720,
    dims ? `${dims.width}x${dims.height}` : 'unparsed');
}

// --- report -----------------------------------------------------------------------------------
let failed = 0;
for (const c of checks) {
  if (!c.ok) {
    failed += 1;
    console.log(`FAIL ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  }
}
console.log(`EMBERWIND RESCUE test.mjs: ${checks.length - failed}/${checks.length} checks passed`);
if (failed > 0) process.exit(1);
