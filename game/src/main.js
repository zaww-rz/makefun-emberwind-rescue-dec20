// main.js — EMBERWIND RESCUE: your wing is on fire.
// One job: own the game state and the fixed-timestep loop, wire input to
// physics to fire to objectives, and paint each frame from the specialist
// renderers. Dive to starve the flames, climb to save the valley: every
// system in this file exists to make that decision hurt in both directions.
//
// 4 sorties · 18 fire-gates · 6 weathers · 24 targets · 800L tank.

import { clamp, makeRng, bearingTo, distance2d } from './rng-seeded.js';
import {
  createPlane, stepPlane, judgeLanding, applyTouchdown, aglFt,
} from './flight-physics.js';
import {
  createFireState, stepFire, stepScoop, dropWater, dropEffect,
  fireLabel, TANK_LITRES,
} from './fire-wing-model.js';
import {
  buildWorld, terrainHeightFt, isOverLake, weatherById, WEATHERS, VALLEY,
} from './terrain-world.js';
import {
  SORTIES, sortieByIndex, buildObjectives, objectiveLabel, objectivePoint,
  gatePassed, scoreSortie, starsForScore, debriefLines,
} from './missions-sorties.js';
import { createInput } from './input-controls.js';
import { createAudio } from './audio-engine.js';
import {
  makeProjector, drawSky, drawRidges, drawFields, drawLake, drawRunway,
  drawWorldObjects, drawObjectiveBeam, drawFogAndVignette, drawRoads, VIEW_W, VIEW_H,
} from './render-valley.js';
import {
  drawAircraftChase, drawParticles, drawWaterCurtain, wingFireAnchor,
} from './aircraft-art.js';
import { drawCockpit } from './cockpit-instruments.js';
import {
  drawHud, drawTitle, drawHelp, drawPause, drawDebrief, drawStatsStrip,
} from './hud-tapes.js';
import { parseShotParams, applyShotScene } from './shot-scenes.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
canvas.width = VIEW_W;
canvas.height = VIEW_H;

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  canvas.style.width = `${Math.floor(VIEW_W * scale)}px`;
  canvas.style.height = `${Math.floor(VIEW_H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

const input = createInput(canvas);
const audio = createAudio();
const shotParams = parseShotParams(window.location.search);

const state = {
  mode: 'title', // title | playing | paused | debrief
  camera: 'chase', // chase | cockpit
  world: buildWorld(),
  plane: createPlane(),
  fire: createFireState(),
  sortieIndex: 0,
  sortie: SORTIES[0],
  weather: weatherById(SORTIES[0].weatherId),
  weatherIndex: 0,
  objectives: [],
  objectiveIndex: 0,
  stats: null,
  score: 0,
  seconds: 0,
  time: 0,
  particles: [],
  drops: [],
  message: '',
  messageUntil: 0,
  helpOpen: false,
  showStatsStrip: false,
  trauma: 0,
  lightningFlash: 0,
  alarmTimer: 0,
  stallTimer: 0,
  scoopSoundTimer: 0,
  rng: makeRng(20261220),
  finished: false,
  setSortie(index, weatherId) { resetSortie(index, weatherId); },
  refreshScore() { refreshScore(); },
};

function freshStats(sortie) {
  return {
    gatesPassed: 0,
    targetsSaved: 0,
    scoopsCompleted: 0,
    litresDropped: 0,
    seconds: 0,
    parSeconds: sortie.parSeconds,
    wingDamagePct: 0,
    peakIntensity: 0,
    fuelPct: 100,
    secondsDivingToCool: 0,
    secondsClimbingHot: 0,
    landingVerdict: null,
    crashed: false,
    finished: false,
    fireOut: false,
  };
}

// Reset the whole valley for a sortie: gates unflown, its targets lit,
// wing already burning. You never start safe in Emberwind; you start
// with a decision already due.
function resetSortie(index, weatherOverride) {
  state.sortieIndex = clamp(index, 0, SORTIES.length - 1);
  state.sortie = sortieByIndex(state.sortieIndex);
  state.world = buildWorld();
  for (const target of state.world.targets) {
    target.burning = state.sortie.targetIds.includes(target.id);
  }
  state.plane = createPlane({ ...state.sortie.start, throttle: 0.66, fuelPct: 100 });
  state.fire = createFireState({ intensity: state.sortie.startFire, peakIntensity: state.sortie.startFire });
  state.objectives = buildObjectives(state.sortie);
  state.objectiveIndex = 0;
  state.stats = freshStats(state.sortie);
  state.seconds = 0;
  state.particles.length = 0;
  state.drops.length = 0;
  state.finished = false;
  state.trauma = 0;
  const weatherId = weatherOverride || state.sortie.weatherId;
  state.weather = weatherById(weatherId);
  state.weatherIndex = Math.max(0, WEATHERS.findIndex((w) => w.id === weatherId));
  refreshScore();
}

function currentObjective() {
  return state.objectives[state.objectiveIndex] || null;
}

function refreshScore() {
  if (!state.stats) { state.score = 0; return; }
  state.stats.seconds = state.seconds;
  state.stats.wingDamagePct = state.fire.wingDamagePct;
  state.stats.peakIntensity = state.fire.peakIntensity;
  state.stats.fuelPct = state.plane.fuelPct;
  state.stats.secondsDivingToCool = state.fire.secondsDivingToCool;
  state.stats.secondsClimbingHot = state.fire.secondsClimbingHot;
  state.stats.litresDropped = state.fire.litresDropped;
  state.stats.fireOut = state.fire.intensity <= 0.02;
  state.score = scoreSortie(state.stats).total;
}

function say(message, seconds = 3.2) {
  state.message = message;
  state.messageUntil = state.time + seconds;
  if (statusEl) statusEl.textContent = message;
}

function advanceObjective() {
  state.objectiveIndex += 1;
  const next = currentObjective();
  if (next) {
    say(`✓ ${objectiveLabel(next, state.world)}`, 3.4);
  }
}

function endSortie(crashed, verdict) {
  if (state.finished) return;
  state.finished = true;
  state.stats.crashed = crashed;
  state.stats.finished = true;
  state.stats.landingVerdict = verdict;
  refreshScore();
  state.mode = 'debrief';
  if (crashed) {
    state.trauma = 1;
    audio.crash();
    spawnDebris();
  } else {
    audio.touchdown(verdict === 'firm');
  }
}

// --- one fixed simulation step (1/60 s) --------------------------------------
function step(dt) {
  state.time += dt;
  const plane = state.plane;
  const fire = state.fire;

  if (state.mode === 'title') {
    // Attract flight: the valley and the burning wing sell themselves
    // behind the title while the pilot reads the twist.
    stepPlane(plane, {
      throttleDelta: 0, bankInput: Math.sin(state.time * 0.24) * 0.34,
      pitchInput: Math.sin(state.time * 0.4) * 0.22, mouseBank: 0, mousePitch: 0,
    }, dt, { groundFt: terrainHeightFt(plane.x, plane.z), wingDamagePct: fire.wingDamagePct });
    if (plane.z > 1500 || plane.altFt < 1050) {
      const keepWeather = state.weather.id;
      const keepIndex = state.sortieIndex;
      resetSortie(keepIndex, keepWeather);
    }
    spawnFireParticles(dt);
    ageParticles(dt);
    return;
  }
  if (state.mode !== 'playing' || state.helpOpen) return;

  state.seconds += dt;
  const intent = input.intent();
  const groundFt = terrainHeightFt(plane.x, plane.z);
  const agl = aglFt(plane, groundFt);
  const overLake = isOverLake(plane.x, plane.z);

  const scoopCheck = stepScoop(fire, plane, agl, overLake, dt);
  stepPlane(plane, { ...intent, scooping: scoopCheck.ok }, dt, {
    groundFt,
    wingDamagePct: fire.wingDamagePct,
    waterLitres: fire.waterLitres,
    windKt: state.weather.windKt,
    gustDeg: state.weather.gustDeg + Math.sin(state.time * 0.7) * 24,
  });
  stepFire(fire, plane, dt);

  if (scoopCheck.ok) {
    spawnSpray(dt);
    state.scoopSoundTimer -= dt;
    if (state.scoopSoundTimer <= 0) {
      audio.scoopTick();
      state.scoopSoundTimer = 0.22;
    }
    if (fire.waterLitres >= TANK_LITRES - 1) say('Tank full — 800L. Go save something.', 2.6);
  }

  updateObjectives(dt);
  updateDrops(dt);
  updateBurningTargets(dt);
  spawnFireParticles(dt);
  ageParticles(dt);
  updateAlarms(dt);
  refreshScore();

  // Trauma shake: stall buffet, a wing coming apart, hard arrivals.
  let traumaTarget = 0;
  if (plane.stalled) traumaTarget = Math.max(traumaTarget, 0.42);
  if (fire.wingDamagePct > 78) traumaTarget = Math.max(traumaTarget, 0.5);
  if (scoopCheck.ok) traumaTarget = Math.max(traumaTarget, 0.24);
  state.trauma += (traumaTarget - state.trauma) * Math.min(1, dt * 3.2);

  // Storm lightning: flash, then thunder a beat later.
  if (state.weather.lightning && state.rng.chance(dt * 0.14)) {
    state.lightningFlash = 1;
    setTimeout(() => audio.thunder(), 420);
  }
  state.lightningFlash = Math.max(0, state.lightningFlash - dt * 3.4);

  // Valley bounds: the ridge is the wall, the message is the warning.
  if (Math.abs(plane.x) > VALLEY.boundsM || plane.z > VALLEY.boundsM + 500 || plane.z < -2600) {
    say('⚠ Ridge wall ahead — turn back into the valley', 2.2);
  }

  if (fire.wingDamagePct >= 100) {
    plane.crashed = true;
    say('The right wing folded. The fire made its decision.', 5);
    endSortie(true, 'crash');
    return;
  }

  // Touchdown: judged the moment the wheels (or the lake) arrive.
  const newGroundFt = terrainHeightFt(plane.x, plane.z);
  if (plane.altFt <= newGroundFt + 1 && plane.vsFpm < 30) {
    const judgement = judgeLanding(plane, VALLEY.runway);
    applyTouchdown(plane, judgement);
    const objective = currentObjective();
    if (judgement.verdict !== 'crash' && objective && objective.kind === 'land') {
      state.objectiveIndex += 1;
    }
    if (judgement.verdict === 'greased') say('GREASED. Strip crew applauds.', 4);
    else if (judgement.verdict === 'firm') say('Firm arrival — walked away from it.', 4);
    else say(`Crash: ${judgement.reasons.join(', ') || 'the valley decided'}`, 5);
    endSortie(judgement.verdict === 'crash', judgement.verdict);
  }
}

function updateObjectives(dt) {
  const objective = currentObjective();
  if (!objective) return;
  const plane = state.plane;
  if (objective.kind === 'gate') {
    const gate = state.world.gates.find((g) => g.id === objective.gateId);
    if (gate && !gate.passed && gatePassed(plane, gate)) {
      gate.passed = true;
      state.stats.gatesPassed += 1;
      audio.gate();
      say(`✓ ${gate.label} — +300`, 2.4);
      state.objectiveIndex += 1;
      const next = currentObjective();
      if (next) setTimeout(() => { if (state.mode === 'playing') say(objectiveLabel(next, state.world), 3); }, 1300);
    }
  } else if (objective.kind === 'scoop') {
    if (state.fire.waterLitres >= objective.litres) {
      state.stats.scoopsCompleted += 1;
      audio.gate();
      advanceObjective();
    }
  }
  void dt;
}

function updateDrops(dt) {
  for (let i = state.drops.length - 1; i >= 0; i--) {
    const drop = state.drops[i];
    drop.vy += 32 * dt; // feet per second, accelerating
    drop.altFt -= drop.vy * dt;
    // The curtain drifts a little with the wind, like real water does.
    drop.x += Math.sin(state.weather.gustDeg * Math.PI / 180) * state.weather.windKt * 0.4 * dt;
    drop.z += Math.cos(state.weather.gustDeg * Math.PI / 180) * state.weather.windKt * 0.4 * dt;
    if (drop.altFt > drop.groundFt) continue;
    state.drops.splice(i, 1);
    // Nearest burning target takes the verdict.
    let best = null;
    let bestDist = Infinity;
    for (const target of state.world.targets) {
      if (!target.burning) continue;
      const d = distance2d(drop.x, drop.z, target.x, target.z);
      if (d < bestDist) { bestDist = d; best = target; }
    }
    const effect = best
      ? dropEffect(drop.litres, bestDist, drop.releaseAltFt - drop.groundFt)
      : { extinguished: false, quality: 0, reason: 'no fire there' };
    spawnSplash();
    if (best && effect.extinguished) {
      best.burning = false;
      best.extinguished = true;
      state.stats.targetsSaved += 1;
      audio.splashHit();
      say(`💧 ${best.name} saved — +650`, 3.6);
      const objective = currentObjective();
      if (objective && objective.kind === 'drop' && objective.targetId === best.id) {
        advanceObjective();
      }
    } else {
      audio.miss();
      say(best ? `Drop ${effect.reason} — ${best.name} still burns` : 'Water on empty ground', 3);
    }
    refreshScore();
  }
}

function updateBurningTargets(dt) {
  for (const target of state.world.targets) {
    if (!target.burning) continue;
    target.health -= dt * 0.55 * target.fireSize;
    if (target.health <= 0) {
      target.burning = false;
      target.health = 0;
      say(`🔥 ${target.name} burned out. The valley remembers.`, 4);
      const objective = currentObjective();
      if (objective && objective.kind === 'drop' && objective.targetId === target.id) {
        advanceObjective();
      }
    }
  }
}

function updateAlarms(dt) {
  state.alarmTimer -= dt;
  state.stallTimer -= dt;
  if (state.fire.intensity > 0.74 && state.alarmTimer <= 0) {
    audio.alarm();
    state.alarmTimer = 2.1;
  }
  if (state.plane.stalled && state.stallTimer <= 0) {
    audio.stallHorn();
    state.stallTimer = 1.15;
  }
}

// --- particles -----------------------------------------------------------------
function spawnFireParticles(dt) {
  const fire = state.fire;
  if (fire.intensity <= 0.03 || state.camera === 'cockpit') return;
  const anchor = wingFireAnchor(640, 470, state.plane.bankDeg, 0.9);
  const smokeRate = 14 + fire.intensity * 46;
  if (state.rng.chance(smokeRate * dt)) {
    state.particles.push({
      kind: 'smoke',
      x: anchor.x + state.rng.range(-30, 60),
      y: anchor.y + state.rng.range(-4, 40),
      vx: state.rng.range(6, 44), vy: state.rng.range(52, 110),
      life: state.rng.range(1.4, 2.6), maxLife: 2.6,
      size: state.rng.range(15, 30), rot: state.rng.range(0, Math.PI),
    });
  }
  if (state.rng.chance((8 + fire.intensity * 34) * dt)) {
    state.particles.push({
      kind: 'ember',
      x: anchor.x + state.rng.range(-80, 90),
      y: anchor.y + state.rng.range(-8, 60),
      vx: state.rng.range(-24, 40), vy: state.rng.range(40, 120),
      life: state.rng.range(0.4, 1.3), maxLife: 1.3,
      size: state.rng.range(1.8, 4.4), rot: 0,
    });
  }
  if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
}

function spawnSpray(dt) {
  for (let i = 0; i < 3; i++) {
    if (!state.rng.chance(0.85)) continue;
    state.particles.push({
      kind: 'spray',
      x: 640 + state.rng.range(-210, 210),
      y: 566 + state.rng.range(-10, 46),
      vx: state.rng.range(-80, 80), vy: state.rng.range(60, 170),
      life: state.rng.range(0.35, 0.9), maxLife: 0.9,
      size: state.rng.range(4, 10), rot: 0,
    });
  }
  void dt;
}

function spawnSplash() {
  for (let i = 0; i < 26; i++) {
    state.particles.push({
      kind: 'steam',
      x: 640 + state.rng.range(-90, 90),
      y: 560 + state.rng.range(-30, 60),
      vx: state.rng.range(-40, 40), vy: state.rng.range(-70, -18),
      life: state.rng.range(0.7, 1.6), maxLife: 1.6,
      size: state.rng.range(14, 30), rot: 0,
    });
  }
}

function spawnDebris() {
  for (let i = 0; i < 42; i++) {
    state.particles.push({
      kind: i % 3 === 0 ? 'ember' : 'debris',
      x: 640 + state.rng.range(-160, 160),
      y: 500 + state.rng.range(-70, 90),
      vx: state.rng.range(-190, 190), vy: state.rng.range(-190, 60),
      life: state.rng.range(0.7, 1.9), maxLife: 1.9,
      size: state.rng.range(5, 17), rot: state.rng.range(0, Math.PI * 2),
    });
  }
}

function ageParticles(dt) {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'smoke') p.size += dt * 26;
    if (p.kind === 'debris') p.vy += 420 * dt;
    if (p.rot !== undefined && p.kind === 'debris') p.rot += dt * 5;
  }
}

// --- events ----------------------------------------------------------------------
function handleEvents() {
  for (const event of input.takeEvents()) {
    audio.start();
    if (event === 'mute') {
      const muted = audio.toggleMute();
      say(muted ? 'Sound off (M)' : 'Sound on (M)', 1.8);
      continue;
    }
    if (event === 'help') {
      state.helpOpen = !state.helpOpen;
      continue;
    }
    if (state.helpOpen) continue;
    if (event.startsWith('sortie-')) {
      const index = Number(event.slice(-1)) - 1;
      if (state.mode === 'title' || state.mode === 'debrief') {
        resetSortie(index);
        state.mode = 'title';
        audio.uiClick();
      }
      continue;
    }
    if (event === 'confirm') {
      if (state.mode === 'title') {
        resetSortie(state.sortieIndex);
        state.mode = 'playing';
        audio.uiClick();
        say(state.sortie.twistLine, 4.2);
      } else if (state.mode === 'debrief') {
        const next = state.sortieIndex + 1 < SORTIES.length ? state.sortieIndex + 1 : 0;
        resetSortie(next);
        state.mode = 'playing';
        say(state.sortie.twistLine, 4.2);
      }
      continue;
    }
    if (event === 'restart' && (state.mode === 'playing' || state.mode === 'debrief' || state.mode === 'paused')) {
      resetSortie(state.sortieIndex);
      state.mode = 'playing';
      say(state.sortie.twistLine, 3.6);
      continue;
    }
    if (event === 'pause') {
      if (state.mode === 'playing') state.mode = 'paused';
      else if (state.mode === 'paused') state.mode = 'playing';
      continue;
    }
    if (state.mode !== 'playing') continue;
    if (event === 'camera') {
      state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
      say(state.camera === 'cockpit' ? 'Cockpit — instruments lit, fire at your right' : 'Chase view', 2);
    } else if (event === 'weather') {
      state.weatherIndex = (state.weatherIndex + 1) % WEATHERS.length;
      state.weather = WEATHERS[state.weatherIndex];
      say(`Weather: ${state.weather.name} (T cycles 6 skies)`, 2.6);
    } else if (event === 'scoops') {
      state.fire.scoopsArmed = !state.fire.scoopsArmed;
      say(state.fire.scoopsArmed ? 'Scoops DOWN — skim Mirror Lake low' : 'Scoops UP', 2.2);
      audio.uiClick();
    } else if (event === 'drop') {
      const litres = dropWater(state.fire);
      if (litres > 0) {
        state.drops.push({
          x: state.plane.x, z: state.plane.z,
          altFt: state.plane.altFt - 24,
          releaseAltFt: state.plane.altFt,
          groundFt: terrainHeightFt(state.plane.x, state.plane.z),
          litres, vy: 40,
        });
        audio.drop();
        say(`💧 ${Math.round(litres)}L away`, 1.8);
        refreshScore();
      } else {
        say('Tank too empty to matter — scoop Mirror Lake (F, low over water)', 2.8);
        audio.miss();
      }
    }
  }
}

// --- rendering ---------------------------------------------------------------------
function hudView() {
  const objective = currentObjective();
  const point = objectivePoint(objective, state.world);
  return {
    plane: state.plane,
    fire: state.fire,
    world: state.world,
    camera: state.camera,
    mode: state.mode,
    time: state.time,
    seconds: state.seconds,
    score: state.score,
    sortieName: state.sortie.name,
    weatherName: state.weather.name,
    gatesPassed: state.stats ? state.stats.gatesPassed : 0,
    gatesTotal: state.sortie.gateIds.length,
    targetsSaved: state.stats ? state.stats.targetsSaved : 0,
    targetsTotal: state.sortie.dropTargetIds.length,
    groundFt: terrainHeightFt(state.plane.x, state.plane.z),
    objectiveText: objectiveLabel(objective, state.world),
    objectivePoint: point,
    objectiveDistM: point ? distance2d(state.plane.x, state.plane.z, point.x, point.z) : null,
    objectiveBearing: point ? bearingTo(state.plane.x, state.plane.z, point.x, point.z) : null,
    message: state.message,
    messageUntil: state.messageUntil,
    showStatsStrip: state.showStatsStrip,
  };
}

function render() {
  const plane = state.plane;
  const shake = state.trauma * state.trauma * 15;
  const shakeX = shake ? state.rng.range(-shake, shake) : 0;
  const shakeY = shake ? state.rng.range(-shake, shake) : 0;
  ctx.save();
  ctx.translate(shakeX, shakeY);

  // World layer tilts against the bank so the horizon feels flown.
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.rotate(-plane.bankDeg * Math.PI / 180 * 0.3);
  ctx.scale(1.07, 1.07);
  ctx.translate(-VIEW_W / 2, -VIEW_H / 2);
  const projector = makeProjector(plane);
  drawSky(ctx, state.weather, plane, state.time);
  drawRidges(ctx, state.weather, plane);
  drawFields(ctx, state.weather, plane, projector);
  drawLake(ctx, state.weather, state.world, plane, projector, state.time);
  drawRoads(ctx, state.world, projector);
  drawRunway(ctx, state.weather, state.world, projector);
  const objective = currentObjective();
  const point = objectivePoint(objective, state.world);
  if (state.mode === 'playing' && point && objective.kind !== 'gate') {
    drawObjectiveBeam(ctx, projector, point, state.time,
      objective.kind === 'scoop' ? '90,200,240' : objective.kind === 'drop' ? '255,122,60' : '120,230,160');
  }
  drawWorldObjects(ctx, state.weather, state.world, plane, projector, state.time, objective);
  drawWaterCurtain(ctx, projector, state.drops, plane.altFt);
  drawFogAndVignette(ctx, state.weather, plane);
  ctx.restore();

  if (state.lightningFlash > 0.02) {
    ctx.fillStyle = `rgba(235,242,255,${(state.lightningFlash * 0.55).toFixed(3)})`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  if (state.camera === 'cockpit' && state.mode !== 'title') {
    drawParticles(ctx, state.particles.filter((p) => p.kind !== 'smoke'));
    drawCockpit(ctx, plane, state.fire, state.time);
  } else {
    drawParticles(ctx, state.particles.filter((p) => p.kind === 'smoke' || p.kind === 'steam'));
    drawAircraftChase(ctx, plane, state.fire, state.time, 640, 470, 0.9);
    drawParticles(ctx, state.particles.filter((p) => p.kind !== 'smoke' && p.kind !== 'steam'));
  }
  ctx.restore();

  if (state.mode === 'title') {
    drawTitle(ctx, {
      time: state.time,
      sortieIndex: state.sortieIndex,
      sortieBrief: state.sortie.brief,
      sorties: SORTIES.map((s, i) => ({
        short: ['Pinefall Fire', 'Harbour Town', 'Lightning Storm', 'Last Dawn'][i],
        weather: weatherById(s.weatherId).name,
      })),
    });
  } else {
    drawHud(ctx, hudView());
    if (state.showStatsStrip) drawStatsStrip(ctx, 664);
    if (state.mode === 'paused') drawPause(ctx);
    if (state.mode === 'debrief') {
      const score = scoreSortie(state.stats);
      drawDebrief(ctx, {
        crashed: state.stats.crashed,
        landingVerdict: state.stats.landingVerdict,
        stars: starsForScore(score.total),
        lines: debriefLines(state.sortie, state.stats, score),
        hasNext: state.sortieIndex + 1 < SORTIES.length,
      });
    }
  }
  if (state.helpOpen) drawHelp(ctx);
}

// --- boot + loop ---------------------------------------------------------------------
resetSortie(0);
const frozenShot = applyShotScene(state, shotParams.shot, shotParams.seed);
if (frozenShot) {
  // Deterministic shutter: no stepping, no shake, fixed clock.
  state.trauma = 0;
  render();
} else {
  say('EMBERWIND RESCUE — your wing is on fire', 4);
}

let lastTimestamp = performance.now();
let accumulator = 0;
const STEP = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  if (frozenShot) {
    render();
    return;
  }
  const frameDt = Math.min(0.1, (now - lastTimestamp) / 1000);
  lastTimestamp = now;
  handleEvents();
  accumulator += frameDt;
  let guard = 0;
  while (accumulator >= STEP && guard < 6) {
    step(STEP);
    accumulator -= STEP;
    guard += 1;
  }
  if (guard >= 6) accumulator = 0;
  audio.update(state.plane, state.fire, state.mode === 'playing');
  render();
}
requestAnimationFrame(frame);

// Read-only state for tests and curious pilots: a frozen snapshot, never
// a handle into the simulation.
Object.defineProperty(window, '__gameState', {
  get() {
    const objective = currentObjective();
    return Object.freeze({
      title: 'EMBERWIND RESCUE',
      mode: state.mode,
      camera: state.camera,
      sortieIndex: state.sortieIndex,
      sortieName: state.sortie.name,
      weatherId: state.weather.id,
      score: state.score,
      seconds: Math.round(state.seconds * 10) / 10,
      objective: objective ? {
        kind: objective.kind,
        label: objectiveLabel(objective, state.world),
        index: state.objectiveIndex,
        total: state.objectives.length,
      } : null,
      plane: Object.freeze({
        x: Math.round(state.plane.x), z: Math.round(state.plane.z),
        altFt: Math.round(state.plane.altFt),
        headingDeg: Math.round(state.plane.headingDeg),
        pitchDeg: Math.round(state.plane.pitchDeg * 10) / 10,
        bankDeg: Math.round(state.plane.bankDeg * 10) / 10,
        speedKt: Math.round(state.plane.speedKt),
        throttle: Math.round(state.plane.throttle * 100) / 100,
        fuelPct: Math.round(state.plane.fuelPct),
        vsFpm: Math.round(state.plane.vsFpm),
        stalled: state.plane.stalled,
        crashed: state.plane.crashed,
        landed: state.plane.landed,
      }),
      fire: Object.freeze({
        intensity: Math.round(state.fire.intensity * 1000) / 1000,
        wingDamagePct: Math.round(state.fire.wingDamagePct),
        waterLitres: Math.round(state.fire.waterLitres),
        tankLitres: TANK_LITRES,
        scooping: state.fire.scooping,
        scoopsArmed: state.fire.scoopsArmed,
        dropsMade: state.fire.dropsMade,
        label: fireLabel(state.fire.intensity),
      }),
      gatesPassed: state.stats ? state.stats.gatesPassed : 0,
      targetsSaved: state.stats ? state.stats.targetsSaved : 0,
      counts: Object.freeze({
        sorties: SORTIES.length,
        gates: state.world.gates.length,
        weathers: WEATHERS.length,
        targets: state.world.targets.length,
      }),
    });
  },
});
