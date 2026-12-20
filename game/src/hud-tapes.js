// hud-tapes.js — everything the pilot reads without looking down.
// One job: speed / altitude / heading tapes, the objective banner, the
// twist readout, fire-damage-water-fuel bars, minimap, score and timer,
// plus the title, help, pause and debrief overlays. If a screenshot is
// shrunk to half size, this file is why it still tells the story.

import { clamp, compassLabel, formatClock, wrapDegrees, headingDelta } from './rng-seeded.js';
import { roundRect } from './render-valley.js';
import { fireLabel, twistReadout } from './fire-wing-model.js';
import { envelopeWarning } from './flight-physics.js';
import { KEY_HELP } from './input-controls.js';

const INK = '#f5f1e4';
const AMBER = '#ffb52e';
const PANEL = 'rgba(14,18,26,0.78)';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = PANEL;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,130,0.4)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function text(ctx, str, x, y, size, colour = INK, weight = 800, align = 'center') {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

// --- tapes -----------------------------------------------------------------
function drawSpeedTape(ctx, plane) {
  const x = 22;
  const y = 196;
  const w = 104;
  const h = 264;
  panel(ctx, x, y, w, h);
  text(ctx, 'SPEED', x + w / 2, y + 20, 15, '#9fb2c4', 700);
  const cy = y + h / 2 + 8;
  ctx.save();
  roundRect(ctx, x + 4, y + 36, w - 8, h - 44, 9);
  ctx.clip();
  for (let kt = 0; kt <= 210; kt += 10) {
    const yy = cy + (plane.speedKt - kt) * 2.1;
    if (yy < y + 30 || yy > y + h - 4) continue;
    const major = kt % 20 === 0;
    ctx.strokeStyle = kt < 62 ? 'rgba(255,107,94,0.9)' : 'rgba(230,236,244,0.75)';
    ctx.lineWidth = major ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 34 : 22), yy);
    ctx.lineTo(x + w - 8, yy);
    ctx.stroke();
    if (major) text(ctx, String(kt), x + 34, yy, 17, kt < 62 ? '#ff8a7a' : INK, 700);
  }
  // Stall band.
  ctx.fillStyle = 'rgba(229,72,77,0.3)';
  const stallY = cy + (plane.speedKt - 62) * 2.1;
  ctx.fillRect(x + w - 16, Math.max(y + 36, stallY), 8, y + h - Math.max(y + 36, stallY));
  ctx.restore();
  // Current value box.
  ctx.fillStyle = plane.speedKt < 74 ? '#a62b24' : '#173d24';
  roundRect(ctx, x + 8, cy - 24, w - 16, 48, 9);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, `${Math.round(plane.speedKt)}`, x + w / 2 - 12, cy, 31, '#ffffff');
  text(ctx, 'kt', x + w - 26, cy + 3, 16, '#ffd98a', 700);
}

function drawAltTape(ctx, plane, groundFt) {
  const w = 118;
  const x = 1280 - 22 - w;
  const y = 196;
  const h = 264;
  panel(ctx, x, y, w, h);
  text(ctx, 'ALTITUDE', x + w / 2, y + 20, 15, '#9fb2c4', 700);
  const cy = y + h / 2 + 8;
  ctx.save();
  roundRect(ctx, x + 4, y + 36, w - 8, h - 44, 9);
  ctx.clip();
  const base = Math.round(plane.altFt / 100) * 100;
  const groundLineY = cy + (plane.altFt - groundFt) * 0.19;
  for (let alt = base - 700; alt <= base + 700; alt += 100) {
    if (alt < 0) continue;
    const yy = cy + (plane.altFt - alt) * 0.19;
    if (yy < y + 30 || yy > y + h - 4) continue;
    const major = alt % 500 === 0;
    ctx.strokeStyle = 'rgba(230,236,244,0.75)';
    ctx.lineWidth = major ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 8, yy);
    ctx.lineTo(x + (major ? 36 : 24), yy);
    ctx.stroke();
    if (major && yy > y + 52 && yy < groundLineY - 10) text(ctx, String(alt), x + w - 34, yy, 16, INK, 700);
  }
  // Ground line on the tape: the floor is coming, watch it climb.
  const groundY = cy + (plane.altFt - groundFt) * 0.19;
  if (groundY < y + h) {
    ctx.fillStyle = 'rgba(160,110,60,0.85)';
    ctx.fillRect(x + 4, Math.max(y + 36, groundY), w - 8, y + h - Math.max(y + 36, groundY));
    text(ctx, 'GND', x + w / 2, Math.min(y + h - 14, groundY + 14), 14, '#ffe2b0', 800);
  }
  ctx.restore();
  ctx.fillStyle = '#17324d';
  roundRect(ctx, x + 8, cy - 24, w - 16, 48, 9);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, `${Math.round(plane.altFt)}`, x + w / 2 - 14, cy, 29, '#ffffff');
  text(ctx, 'ft', x + w - 26, cy + 3, 16, '#ffd98a', 700);
  const agl = Math.max(0, Math.round(plane.altFt - groundFt));
  text(ctx, `AGL ${agl} ft`, x + w / 2, y + h - 16, 15, agl < 220 ? '#ff8a7a' : '#9fd4a8', 800);
}

function drawHeadingTape(ctx, plane) {
  const w = 460;
  const x = 640 - w / 2;
  const y = 16;
  const h = 58;
  panel(ctx, x, y, w, h);
  ctx.save();
  roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 9);
  ctx.clip();
  const pxPerDeg = 4.6;
  for (let d = -60; d <= 60; d += 5) {
    const heading = wrapDegrees(Math.round(plane.headingDeg / 5) * 5 + d);
    const xx = 640 + headingDelta(plane.headingDeg, heading) * pxPerDeg;
    if (xx < x + 6 || xx > x + w - 6) continue;
    const major = heading % 30 === 0;
    ctx.strokeStyle = 'rgba(230,236,244,0.8)';
    ctx.lineWidth = major ? 2.4 : 1.3;
    ctx.beginPath();
    ctx.moveTo(xx, y + h - 8);
    ctx.lineTo(xx, y + h - (major ? 24 : 16));
    ctx.stroke();
    if (major && xx > x + 20 && xx < x + w - 20) {
      const label = heading === 0 ? 'N' : heading === 90 ? 'E'
        : heading === 180 ? 'S' : heading === 270 ? 'W' : String(heading / 10);
      text(ctx, label, xx, y + 18, 17, heading === 0 ? '#ff8a7a' : INK, 800);
    }
  }
  ctx.restore();
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(640, y + h - 2);
  ctx.lineTo(630, y + h - 16);
  ctx.lineTo(650, y + h - 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(14,18,26,0.92)';
  roundRect(ctx, 640 - 58, y + h + 4, 116, 30, 9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,130,0.55)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  text(ctx, `${String(Math.round(wrapDegrees(plane.headingDeg))).padStart(3, '0')}° ${compassLabel(plane.headingDeg)}`,
    640, y + h + 20, 19, '#ffd98a');
}

// --- objective + twist banners ----------------------------------------------
function drawObjectiveBanner(ctx, view) {
  const { objectiveText, objectiveDistM, objectiveBearing, plane } = view;
  const w = 620;
  const x = 640 - w / 2;
  const y = 104;
  panel(ctx, x, y, w, 62, 14);
  ctx.fillStyle = AMBER;
  roundRect(ctx, x, y, 10, 62, 5);
  ctx.fill();
  text(ctx, objectiveText.toUpperCase(), 640, y + 22, 25, '#ffffff');
  const dist = objectiveDistM == null ? ''
    : objectiveDistM >= 1000 ? `${(objectiveDistM / 1000).toFixed(1)} km`
      : `${Math.round(objectiveDistM)} m`;
  let arrow = '';
  if (objectiveBearing != null) {
    const rel = headingDelta(plane.headingDeg, objectiveBearing);
    arrow = Math.abs(rel) < 14 ? '▲ ahead' : rel > 0 ? `▶ ${Math.round(rel)}° right` : `◀ ${Math.round(-rel)}° left`;
  }
  text(ctx, [dist, arrow].filter(Boolean).join('  ·  '), 640, y + 48, 17, '#ffd98a', 700);
}

function drawTwistBanner(ctx, plane, fire, y = 612) {
  const twist = twistReadout(plane, fire);
  const w = 640;
  const x = 640 - w / 2;
  const hot = twist.netPerSec > 0.02;
  const cooling = twist.netPerSec < -0.02;
  ctx.fillStyle = hot ? 'rgba(122,26,16,0.88)' : cooling ? 'rgba(16,74,44,0.88)' : 'rgba(70,52,14,0.88)';
  roundRect(ctx, x, y, w, 46, 13);
  ctx.fill();
  ctx.strokeStyle = hot ? '#ff7a4d' : cooling ? '#5ee0a0' : AMBER;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  const label = cooling
    ? '▼ DIVE AIRFLOW STARVING THE FIRE'
    : hot
      ? '▲ CLIMB IS FEEDING THE FIRE — DIVE!'
      : `◆ ${fireLabel(fire.intensity)}`;
  // Shrink to fit the banner rather than spilling past its edges.
  let size = 22;
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  while (ctx.measureText(label).width > w - 36 && size > 14) {
    size -= 1;
    ctx.font = `800 ${size}px system-ui, sans-serif`;
  }
  text(ctx, label, 640, y + 24, size, '#ffffff');
}

// --- bars, minimap, score ----------------------------------------------------
function bar(ctx, x, y, w, h, frac, colour, label, value) {
  text(ctx, label, x, y + h / 2, 15, '#cfd8e2', 800, 'left');
  const bx = x + 92;
  const bw = w - 92;
  ctx.fillStyle = 'rgba(10,14,20,0.82)';
  roundRect(ctx, bx, y, bw, h, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,130,0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  const fw = Math.max(0, (bw - 4) * clamp(frac, 0, 1));
  if (fw > 2) {
    ctx.fillStyle = colour;
    roundRect(ctx, bx + 2, y + 2, fw, h - 4, 5);
    ctx.fill();
  }
  text(ctx, value, bx + bw / 2, y + h / 2 + 1, 15, '#ffffff', 800);
}

function drawBars(ctx, plane, fire) {
  const x = 22;
  const y = 486;
  const w = 330;
  panel(ctx, x - 6, y - 12, w + 12, 118, 14);
  bar(ctx, x, y, w, 22, fire.intensity,
    fire.intensity > 0.6 ? '#ff5a2a' : '#f28c28', 'WING FIRE', `${Math.round(fire.intensity * 100)}%`);
  bar(ctx, x, y + 30, w, 22, fire.wingDamagePct / 100,
    fire.wingDamagePct > 65 ? '#e5484d' : '#c9a44a', 'WING DMG', `${Math.round(fire.wingDamagePct)}%`);
  bar(ctx, x, y + 60, w, 22, fire.waterLitres / 800,
    '#3fa9d8', 'WATER', `${Math.round(fire.waterLitres)}L / 800L`);
  // Fuel as a slim fourth row inside the same panel.
  const fy = y + 90;
  text(ctx, 'FUEL', x, fy + 8, 15, '#cfd8e2', 800, 'left');
  ctx.fillStyle = 'rgba(10,14,20,0.82)';
  roundRect(ctx, x + 92, fy, w - 92, 16, 6);
  ctx.fill();
  ctx.fillStyle = plane.fuelPct < 18 ? '#e5484d' : '#46c26e';
  const fw = Math.max(0, (w - 96) * clamp(plane.fuelPct / 100, 0, 1));
  if (fw > 2) {
    roundRect(ctx, x + 94, fy + 2, fw, 12, 4);
    ctx.fill();
  }
  text(ctx, `${Math.round(plane.fuelPct)}%`, x + 92 + (w - 92) / 2, fy + 9, 13, '#ffffff', 800);
}

function drawMinimap(ctx, view) {
  const { plane, world, objectivePoint } = view;
  const size = 136;
  const x = 1280 - 22 - size;
  const y = 486;
  panel(ctx, x - 6, y - 12, size + 12, size + 24, 14);
  text(ctx, 'EMBERWIND VALLEY', x + size / 2, y - 1, 13, '#9fb2c4', 800);
  const mapY = y + 12;
  ctx.save();
  roundRect(ctx, x, mapY, size, size - 12, 9);
  ctx.clip();
  ctx.fillStyle = '#33513a';
  ctx.fillRect(x, mapY, size, size);
  const scale = size / 5200;
  const toMap = (wx, wz) => ({
    x: x + size / 2 + wx * scale,
    y: mapY + (size - 12) / 2 - (wz - 300) * scale,
  });
  // Lake, town, forest, runway.
  const lake = toMap(world.valley.lake.x, world.valley.lake.z);
  ctx.fillStyle = '#3f9db8';
  ctx.beginPath();
  ctx.ellipse(lake.x, lake.y, world.valley.lake.radiusM * scale, world.valley.lake.radiusM * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  const town = toMap(world.valley.town.x, world.valley.town.z);
  ctx.fillStyle = '#d9c8a4';
  ctx.beginPath();
  ctx.arc(town.x, town.y, 13, 0, Math.PI * 2);
  ctx.fill();
  const forest = toMap(world.valley.forest.x, world.valley.forest.z);
  ctx.fillStyle = '#22402c';
  ctx.beginPath();
  ctx.arc(forest.x, forest.y, 17, 0, Math.PI * 2);
  ctx.fill();
  const rwy = toMap(world.valley.runway.x, world.valley.runway.z);
  ctx.fillStyle = '#e8edf2';
  ctx.fillRect(rwy.x - 2.4, rwy.y - 12, 4.8, 24);
  // Gates and burning targets.
  for (const gate of world.gates) {
    const g = toMap(gate.x, gate.z);
    ctx.fillStyle = gate.passed ? '#5ee0a0' : AMBER;
    ctx.beginPath();
    ctx.arc(g.x, g.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const target of world.targets) {
    if (!target.burning) continue;
    const t = toMap(target.x, target.z);
    ctx.fillStyle = '#ff5a2a';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (objectivePoint) {
    const o = toMap(objectivePoint.x, objectivePoint.z);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(o.x, o.y, 8 + Math.sin(view.time * 4) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // The aeroplane, pointing where it points.
  const me = toMap(plane.x, plane.z);
  ctx.save();
  ctx.translate(me.x, me.y);
  ctx.rotate(plane.headingDeg * Math.PI / 180);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 3.4);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N ↑', x + size - 18, mapY + 12, 13, '#ffffff', 800);
}

function drawScoreBlock(ctx, view) {
  const x = 22;
  const y = 16;
  panel(ctx, x, y, 300, 86, 14);
  text(ctx, view.sortieName.toUpperCase(), x + 150, y + 22, 16, '#ffd98a', 800);
  text(ctx, `SCORE ${view.score}`, x + 82, y + 56, 26, '#ffffff', 800);
  text(ctx, formatClock(view.seconds), x + 238, y + 56, 26, INK, 800);
  const rx = 1280 - 22 - 300;
  panel(ctx, rx, y, 300, 86, 14);
  text(ctx, view.weatherName.toUpperCase(), rx + 150, y + 22, 16, '#ffd98a', 800);
  text(ctx, `GATES ${view.gatesPassed}/${view.gatesTotal}`, rx + 82, y + 56, 21, '#ffffff', 800);
  text(ctx, `FIRES ${view.targetsSaved}/${view.targetsTotal}`, rx + 222, y + 56, 21, INK, 800);
}

// Flight-path marker + bank pointer at screen centre.
function drawCentreMarks(ctx, plane) {
  const cx = 640;
  const cy = 330;
  ctx.strokeStyle = 'rgba(255,213,62,0.95)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 44, cy);
  ctx.lineTo(cx - 18, cy);
  ctx.moveTo(cx + 18, cy);
  ctx.lineTo(cx + 44, cy);
  ctx.moveTo(cx, cy - 30);
  ctx.lineTo(cx, cy - 18);
  ctx.stroke();
  // Bank arc.
  ctx.strokeStyle = 'rgba(230,236,244,0.65)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(cx, cy + 128, 128, Math.PI * 1.28, Math.PI * 1.72);
  ctx.stroke();
  const bankA = -Math.PI / 2 + clamp(plane.bankDeg, -60, 60) * Math.PI / 180;
  const bx = cx + Math.cos(bankA) * 128;
  const by = cy + 128 + Math.sin(bankA) * 128;
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx - 8, by - 13);
  ctx.lineTo(bx + 8, by - 13);
  ctx.closePath();
  ctx.fill();
}

export function drawHud(ctx, view) {
  drawScoreBlock(ctx, view);
  drawHeadingTape(ctx, view.plane);
  drawObjectiveBanner(ctx, view);
  if (view.camera === 'chase') {
    drawSpeedTape(ctx, view.plane);
    drawAltTape(ctx, view.plane, view.groundFt);
    drawCentreMarks(ctx, view.plane);
  }
  if (view.camera === 'cockpit') {
    // The panel already carries bars, lamps and gauges; the HUD only adds
    // the twist verdict above the glareshield so nothing is drawn twice.
    drawTwistBanner(ctx, view.plane, view.fire, 178);
  } else {
    drawBars(ctx, view.plane, view.fire);
    drawMinimap(ctx, view);
    drawTwistBanner(ctx, view.plane, view.fire, 612);
  }
  const warning = envelopeWarning(view.plane, view.fire.wingDamagePct);
  if (warning && view.mode === 'playing') {
    const blink = view.plane.stalled ? (view.time % 0.7) < 0.48 : true;
    if (blink) {
      ctx.fillStyle = 'rgba(150,28,18,0.92)';
      roundRect(ctx, 640 - 240, 178, 480, 42, 11);
      ctx.fill();
      ctx.strokeStyle = '#ff8a6e';
      ctx.lineWidth = 2;
      ctx.stroke();
      text(ctx, `⚠ ${warning}`, 640, 200, 21, '#ffffff');
    }
  }
  if (view.message && view.time < view.messageUntil) {
    const alpha = clamp((view.messageUntil - view.time) / 0.5, 0, 1);
    ctx.globalAlpha = alpha;
    panel(ctx, 640 - 330, 238, 660, 50, 13);
    text(ctx, view.message, 640, 264, 24, '#ffe9a8');
    ctx.globalAlpha = 1;
  }
  if (!view.showStatsStrip && view.camera !== 'cockpit') {
    text(ctx, 'W/S throttle · A/D bank · ↑ climb ↓ dive · Space drop · F scoop · C cockpit · H help',
      640, 706, 15, 'rgba(245,241,228,0.82)', 700);
  }
}

// --- overlays ------------------------------------------------------------------
export function drawStatsStrip(ctx, y = 664) {
  const strip = '4 SORTIES  ·  18 FIRE-GATES  ·  6 WEATHERS  ·  24 TARGETS  ·  800L TANK  ·  WING DAMAGE 0–100%';
  ctx.fillStyle = 'rgba(12,16,24,0.88)';
  roundRect(ctx, 640 - 560, y, 1120, 40, 12);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, strip, 640, y + 21, 22, '#ffd98a');
}

export function drawTitle(ctx, view) {
  // Title block over the live valley: the cover is the game, not a menu.
  const x = 640 - 470;
  const y = 58;
  ctx.fillStyle = 'rgba(12,16,26,0.72)';
  roundRect(ctx, x, y, 940, 218, 20);
  ctx.fill();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  text(ctx, 'EMBERWIND RESCUE', 640, y + 52, 64, '#ffffff');
  text(ctx, 'YOUR WING IS ON FIRE', 640, y + 104, 34, '#ff8a4d');
  text(ctx, 'DIVE to starve the flames · CLIMB to save the valley', 640, y + 142, 25, '#ffd98a', 700);
  // Brief wraps to two lines inside the title plate.
  const words = view.sortieBrief.split(' ');
  const briefLines = ['', ''];
  for (const word of words) {
    const target = briefLines[0].length < 76 ? 0 : 1;
    briefLines[target] = briefLines[target] ? `${briefLines[target]} ${word}` : word;
  }
  text(ctx, briefLines[0], 640, y + 168, 18, INK, 600);
  text(ctx, briefLines[1], 640, y + 192, 18, INK, 600);
  // Sortie selector chips.
  view.sorties.forEach((sortie, i) => {
    const cx = 640 - 330 + i * 220;
    const selected = i === view.sortieIndex;
    ctx.fillStyle = selected ? '#a62b24' : 'rgba(24,32,44,0.9)';
    roundRect(ctx, cx - 102, 300, 204, 64, 13);
    ctx.fill();
    ctx.strokeStyle = selected ? AMBER : 'rgba(255,214,130,0.4)';
    ctx.lineWidth = selected ? 3 : 1.6;
    ctx.stroke();
    text(ctx, `${i + 1} · ${sortie.short}`, cx, 322, 19, '#ffffff');
    text(ctx, sortie.weather, cx, 346, 15, '#ffd98a', 700);
  });
  const pulse = 0.82 + 0.18 * Math.sin(view.time * 3.6);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#173d24';
  roundRect(ctx, 640 - 300, 586, 600, 58, 15);
  ctx.fill();
  ctx.strokeStyle = '#5ee0a0';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  text(ctx, 'PRESS ENTER — TAKE OFF BURNING', 640, 616, 28, '#ffffff');
  ctx.globalAlpha = 1;
  text(ctx, 'W/S throttle · A/D bank · ↑ climb ↓ DIVE TO COOL · Space drop · F scoop · C cockpit · mouse steers',
    640, 566, 17, INK, 700);
  drawStatsStrip(ctx, 664);
}

export function drawHelp(ctx) {
  ctx.fillStyle = 'rgba(8,12,20,0.72)';
  ctx.fillRect(0, 0, 1280, 720);
  panel(ctx, 340, 92, 600, 536, 18);
  text(ctx, 'HOW TO FLY EMBERWIND', 640, 132, 32, '#ffffff');
  text(ctx, 'Your right wing burns. Diving fast starves it with airflow;', 640, 168, 18, '#ffd98a', 700);
  text(ctx, 'climbing slowly feeds it. Scoop the lake, drop on fires, land.', 640, 192, 18, '#ffd98a', 700);
  KEY_HELP.forEach(([key, action], i) => {
    const y = 232 + i * 27;
    text(ctx, key, 470, y, 18, AMBER, 800, 'right');
    text(ctx, action, 492, y, 18, INK, 600, 'left');
  });
  text(ctx, 'Press H to return to the fire', 640, 606, 18, '#9fd4a8', 800);
}

export function drawPause(ctx) {
  ctx.fillStyle = 'rgba(8,12,20,0.62)';
  ctx.fillRect(0, 0, 1280, 720);
  panel(ctx, 440, 262, 400, 196, 18);
  text(ctx, 'PAUSED', 640, 322, 46, '#ffffff');
  text(ctx, 'The fire waits. It is patient.', 640, 362, 19, '#ffd98a', 700);
  text(ctx, 'P resume · R restart · M mute', 640, 404, 18, INK, 700);
}

export function drawDebrief(ctx, view) {
  ctx.fillStyle = 'rgba(8,12,20,0.58)';
  ctx.fillRect(0, 0, 1280, 720);
  const x = 640 - 430;
  const y = 96;
  panel(ctx, x, y, 860, 500, 20);
  const verdict = view.crashed ? 'THE VALLEY KEPT THE AEROPLANE'
    : view.landingVerdict === 'greased' ? 'GREASED IT — WING SCARRED, TOWN SAVED'
      : view.landingVerdict === 'firm' ? 'DOWN SAFE — FIRM, HONEST, HOME'
        : 'SORTIE COMPLETE';
  text(ctx, verdict, 640, y + 48, 34, view.crashed ? '#ff8a7a' : '#ffffff');
  text(ctx, '★'.repeat(view.stars) + '☆'.repeat(3 - view.stars), 640, y + 96, 44, AMBER);
  view.lines.forEach((line, i) => {
    text(ctx, line, 640, y + 148 + i * 34, 20, i === view.lines.length - 1 ? '#ffd98a' : INK, i === view.lines.length - 1 ? 800 : 600);
  });
  const by = y + 148 + view.lines.length * 34 + 26;
  ctx.fillStyle = '#173d24';
  roundRect(ctx, 640 - 340, by, 680, 56, 14);
  ctx.fill();
  ctx.strokeStyle = '#5ee0a0';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  text(ctx, view.hasNext ? 'ENTER — NEXT SORTIE  ·  1–4 CHOOSE  ·  R RETRY' : 'ENTER — FLY AGAIN  ·  1–4 CHOOSE SORTIE', 640, by + 29, 21, '#ffffff');
  drawStatsStrip(ctx, 664);
}
