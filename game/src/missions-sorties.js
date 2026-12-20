// missions-sorties.js — four sorties, one burning wing.
// One job: what the pilot is asked to do, in what order, and what it is
// worth. Each sortie strings gates, a lake scoop, water drops on burning
// targets and a landing on Strip 36 into a single decision chain: the
// dive that cools your wing is the dive that lines up the scoop; the
// climb that saves the town is the climb that feeds your fire.
// Pure data + scoring maths, asserted headlessly in test.mjs.

import { clamp, formatClock } from './rng-seeded.js';
import { TANK_LITRES } from './fire-wing-model.js';

// Objective kinds the state machine in main.js knows how to complete:
//   gate  — fly through the named golden ring
//   scoop — fill the tank to at least `litres` over Mirror Lake
//   drop  — extinguish the named burning target with a water drop
//   land  — put it on Strip 36 and stop being a fire hazard yourself
export const SORTIES = [
  {
    id: 'sortie-1',
    name: 'Sortie 1 — Pinefall Fire',
    weatherId: 'golden',
    brief: 'Forest cabins are alight and your right wing is already burning. '
      + 'Thread the gates, scoop Mirror Lake, drown the cabins, land on Strip 36.',
    twistLine: 'DIVE to starve your wing fire — CLIMB and it eats the wing.',
    start: { x: 0, z: -1500, altFt: 1450, headingDeg: 0, speedKt: 104 },
    startFire: 0.42,
    gateIds: ['gate-1', 'gate-2', 'gate-3', 'gate-6', 'gate-7'],
    targetIds: ['cabin-1', 'cabin-2', 'cabin-3', 'cabin-4', 'house-7', 'house-13'],
    dropTargetIds: ['cabin-1', 'cabin-3'],
    parSeconds: 300,
  },
  {
    id: 'sortie-2',
    name: 'Sortie 2 — Harbour Town',
    weatherId: 'dusk',
    brief: 'Emberwind Harbour is catching roof by roof at dusk. Low gates over '
      + 'the rooftops, two scoops, two drops, then home in the last light.',
    twistLine: 'Every rooftop climb feeds your wing. Dive between the houses.',
    start: { x: -900, z: -700, altFt: 1380, headingDeg: 42, speedKt: 108 },
    startFire: 0.5,
    gateIds: ['gate-4', 'gate-5', 'gate-10', 'gate-11', 'gate-12'],
    targetIds: ['house-2', 'house-5', 'house-8', 'house-11', 'house-15', 'house-18'],
    dropTargetIds: ['house-5', 'house-11'],
    parSeconds: 330,
  },
  {
    id: 'sortie-3',
    name: 'Sortie 3 — Lightning Storm',
    weatherId: 'storm',
    brief: 'Lightning walked the ridge and lit the high gates. Gusts shove you '
      + 'sideways, the storm hides the lake, and your wing burns hotter.',
    twistLine: 'Storm gusts + a burning wing: speed is safety, altitude is time.',
    start: { x: 700, z: -1250, altFt: 1620, headingDeg: 338, speedKt: 112 },
    startFire: 0.58,
    gateIds: ['gate-13', 'gate-14', 'gate-8', 'gate-9'],
    targetIds: ['house-1', 'house-9', 'house-16', 'cabin-2', 'cabin-4', 'house-20'],
    dropTargetIds: ['cabin-4', 'house-9'],
    parSeconds: 360,
  },
  {
    id: 'sortie-4',
    name: 'Sortie 4 — Last Dawn',
    weatherId: 'dawn',
    brief: 'First light, last fuel, every alarm you own. The long valley loop: '
      + 'high gates, a dawn scoop, the final drop, and a greased landing or none.',
    twistLine: 'Dawn patrol rule: dive to live, climb to save, land to prove it.',
    start: { x: -500, z: -1600, altFt: 1520, headingDeg: 18, speedKt: 106 },
    startFire: 0.64,
    gateIds: ['gate-17', 'gate-18', 'gate-15', 'gate-16'],
    targetIds: ['house-3', 'house-6', 'house-12', 'house-17', 'cabin-1', 'cabin-3'],
    dropTargetIds: ['house-12', 'cabin-3'],
    parSeconds: 390,
  },
];

export function sortieByIndex(i) {
  return SORTIES[clamp(Math.floor(i) || 0, 0, SORTIES.length - 1)];
}

// Build the ordered objective chain for a sortie: gates teach the route,
// then scoop -> drop -> scoop -> drop -> land. The chain is the tutorial:
// by the second drop the pilot has felt the twist four different ways.
export function buildObjectives(sortie) {
  const objectives = [];
  for (const gateId of sortie.gateIds) {
    objectives.push({ kind: 'gate', gateId, done: false, points: 300 });
  }
  sortie.dropTargetIds.forEach((targetId, i) => {
    objectives.push({
      kind: 'scoop', litres: Math.round(TANK_LITRES * 0.75),
      done: false, points: 200,
      label: i === 0 ? 'Scoop Mirror Lake (600L+)' : 'Scoop again — tank up',
    });
    objectives.push({ kind: 'drop', targetId, done: false, points: 650 });
  });
  objectives.push({ kind: 'land', done: false, points: 800 });
  return objectives;
}

export function objectiveLabel(objective, world) {
  if (!objective) return 'Sortie complete';
  if (objective.kind === 'gate') {
    const gate = world.gates.find((g) => g.id === objective.gateId);
    return gate ? `Fly the ${gate.label}` : 'Fly the golden gate';
  }
  if (objective.kind === 'scoop') return objective.label ?? 'Scoop Mirror Lake';
  if (objective.kind === 'drop') {
    const target = world.targets.find((t) => t.id === objective.targetId);
    return target ? `Drop water on ${target.name}` : 'Drop water on the fire';
  }
  if (objective.kind === 'land') return 'Land on Strip 36';
  return 'Fly';
}

// Where the objective marker points, for the HUD arrow and the minimap.
export function objectivePoint(objective, world) {
  if (!objective) return null;
  if (objective.kind === 'gate') {
    const gate = world.gates.find((g) => g.id === objective.gateId);
    return gate ? { x: gate.x, z: gate.z, altFt: gate.altFt } : null;
  }
  if (objective.kind === 'scoop') {
    return { x: world.valley.lake.x, z: world.valley.lake.z, altFt: world.valley.floorFt + 60 };
  }
  if (objective.kind === 'drop') {
    const target = world.targets.find((t) => t.id === objective.targetId);
    return target ? { x: target.x, z: target.z, altFt: world.valley.floorFt + 240 } : null;
  }
  const rwy = world.valley.runway;
  return { x: rwy.x, z: rwy.z, altFt: world.valley.floorFt + 160 };
}

// Gate pass test: inside the ring's sphere, forgiving by design — the fun
// is the line you choose, not pixel-hunting a torus at 110 knots.
export function gatePassed(plane, gate) {
  const dx = plane.x - gate.x;
  const dz = plane.z - gate.z;
  const dyM = (plane.altFt - gate.altFt) / 3.28084;
  return Math.hypot(dx, dz, dyM) <= gate.radiusM * 1.12;
}

// Score the sortie so far. Every term is a decision the player made:
// gates threaded, fires drowned, water economy, wing preserved, time.
export function scoreSortie(stats) {
  const gates = (stats.gatesPassed ?? 0) * 300;
  const drops = (stats.targetsSaved ?? 0) * 650;
  const scoops = (stats.scoopsCompleted ?? 0) * 200;
  const landing = stats.landingVerdict === 'greased' ? 1200
    : stats.landingVerdict === 'firm' ? 800 : 0;
  const wingBonus = Math.round(clamp(100 - (stats.wingDamagePct ?? 0), 0, 100) * 9);
  const fireBonus = stats.fireOut ? 500 : 0;
  const timeBonus = stats.finished
    ? Math.max(0, Math.round((stats.parSeconds - stats.seconds) * 4))
    : 0;
  const crashPenalty = stats.crashed ? -900 : 0;
  const total = Math.max(0, gates + drops + scoops + landing
    + wingBonus + fireBonus + timeBonus + crashPenalty);
  return {
    gates, drops, scoops, landing, wingBonus, fireBonus, timeBonus,
    crashPenalty, total,
  };
}

export function starsForScore(total, maxApprox = 5200) {
  const ratio = total / maxApprox;
  if (ratio >= 0.82) return 3;
  if (ratio >= 0.58) return 2;
  if (ratio >= 0.34) return 1;
  return 0;
}

// The debrief: plain language about the decisions, not just the number.
// This is where the game tells you the climb you loved cost you the wing.
export function debriefLines(sortie, stats, score) {
  const lines = [];
  lines.push(`${sortie.name} — ${formatClock(stats.seconds)} flown, par ${formatClock(sortie.parSeconds)}`);
  lines.push(`Gates ${stats.gatesPassed}/${sortie.gateIds.length} · `
    + `fires drowned ${stats.targetsSaved}/${sortie.dropTargetIds.length} · `
    + `water dropped ${Math.round(stats.litresDropped)}L`);
  lines.push(`Wing damage ${Math.round(stats.wingDamagePct)}% · `
    + `peak fire ${Math.round(stats.peakIntensity * 100)}% · `
    + `fuel left ${Math.round(stats.fuelPct)}%`);
  if (stats.secondsDivingToCool > 14) {
    lines.push(`You dived ${Math.round(stats.secondsDivingToCool)}s to starve the flames — textbook Emberwind flying.`);
  }
  if (stats.secondsClimbingHot > 10) {
    lines.push(`You climbed ${Math.round(stats.secondsClimbingHot)}s with the wing ablaze. The town thanks you; the spar does not.`);
  }
  if (stats.landingVerdict === 'greased') lines.push('Landing: greased. The strip crew applauds with both hands.');
  else if (stats.landingVerdict === 'firm') lines.push('Landing: firm, honest, walked away from.');
  else if (stats.crashed) lines.push('Landing: the valley kept the aeroplane. Brief the dive earlier next time.');
  if (stats.fireOut) lines.push('You landed with the fire OUT. The wing is scarred, not lost.');
  lines.push(`Score ${score.total} — ${'★'.repeat(starsForScore(score.total))}${'☆'.repeat(3 - starsForScore(score.total))}`);
  return lines;
}

// Content totals quoted on the cover strip and in the README. Computed
// from the data, never typed twice, so the claim cannot drift from truth.
export function contentCounts(world) {
  const gateIds = new Set(SORTIES.flatMap((s) => s.gateIds));
  const targetIds = new Set(SORTIES.flatMap((s) => s.targetIds));
  return {
    sorties: SORTIES.length,
    gatesInWorld: world.gates.length,
    gatesFlown: gateIds.size,
    targetsInWorld: world.targets.length,
    targetsAtRisk: targetIds.size,
    tankLitres: TANK_LITRES,
  };
}
