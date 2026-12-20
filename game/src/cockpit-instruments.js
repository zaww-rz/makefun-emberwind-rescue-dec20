// cockpit-instruments.js — inside the aeroplane, instruments lit.
// One job: the full cockpit view. Windshield frame, glareshield, six round
// gauges that actually read the flight state, a yoke that moves with your
// hands, throttle and scoop levers, and warning lamps for FIRE, STALL,
// WING DAMAGE and WATER. The burning right wing licks into frame at the
// right windshield edge, because in this aeroplane the emergency is
// visible from every seat.

import { clamp, wrapDegrees } from './rng-seeded.js';
import { roundRect } from './render-valley.js';
import { STALL_KT, WARN_KT, MAX_KT } from './flight-physics.js';

export function drawCockpit(ctx, plane, fire, time) {
  headingSlot = plane.headingDeg;
  drawWindshieldFrame(ctx, fire, time);
  drawPanel(ctx, plane, fire, time);
  drawYoke(ctx, plane);
  drawLevers(ctx, plane, fire);
}

function drawWindshieldFrame(ctx, fire, time) {
  // Pillars and roof: dark structure at the edges, valley in the middle.
  ctx.fillStyle = '#23272e';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(150, 0);
  ctx.lineTo(96, 430);
  ctx.lineTo(0, 470);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(1280, 0);
  ctx.lineTo(1130, 0);
  ctx.lineTo(1184, 430);
  ctx.lineTo(1280, 470);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(0, 0, 1280, 46);
  ctx.fillStyle = '#31363f';
  ctx.fillRect(0, 46, 1280, 7);
  // Centre post.
  ctx.fillStyle = '#23272e';
  ctx.fillRect(632, 46, 16, 150);
  // Rivets along the pillars.
  ctx.fillStyle = 'rgba(200,208,218,0.55)';
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.arc(52 + i * 4, 90 + i * 42, 3.2, 0, Math.PI * 2);
    ctx.arc(1228 - i * 4, 90 + i * 42, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // The fire, visible past the right pillar.
  if (fire.intensity > 0.03) {
    for (let i = 0; i < 14; i++) {
      const flick = 0.6 + 0.6 * Math.abs(Math.sin(time * 9 + i * 2.3));
      const len = (44 + fire.intensity * 128) * flick;
      const baseX = 1150 + (i % 5) * 26;
      const baseY = 448 - Math.floor(i / 5) * 26;
      const colours = ['rgba(232,84,22,0.85)', 'rgba(255,152,32,0.9)', 'rgba(255,220,110,0.92)'];
      ctx.fillStyle = colours[i % 3];
      ctx.beginPath();
      ctx.moveTo(baseX - 15, baseY);
      ctx.quadraticCurveTo(baseX - 8, baseY - len * 0.55, baseX + Math.sin(time * 7 + i) * 16, baseY - len);
      ctx.quadraticCurveTo(baseX + 12, baseY - len * 0.5, baseX + 15, baseY);
      ctx.closePath();
      ctx.fill();
    }
    const glow = ctx.createRadialGradient(1210, 430, 6, 1210, 430, 260);
    glow.addColorStop(0, `rgba(255,140,40,${(0.4 * fire.intensity).toFixed(2)})`);
    glow.addColorStop(1, 'rgba(255,100,20,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(950, 170, 330, 330);
  }
}

// The heading readout above needs the plane; stashed by drawPanel's caller
// through a module slot to keep the frame painter's signature small.
let headingSlot = 0;
function planeHeading() { return headingSlot; }

function drawPanel(ctx, plane, fire, time) {
  headingSlot = plane.headingDeg;
  // Glareshield lip.
  const shield = ctx.createLinearGradient(0, 398, 0, 452);
  shield.addColorStop(0, '#3a4049');
  shield.addColorStop(1, '#22262d');
  ctx.fillStyle = shield;
  ctx.beginPath();
  ctx.moveTo(0, 452);
  ctx.quadraticCurveTo(640, 392, 1280, 452);
  ctx.lineTo(1280, 486);
  ctx.quadraticCurveTo(640, 430, 0, 486);
  ctx.closePath();
  ctx.fill();
  // Main panel.
  const panel = ctx.createLinearGradient(0, 452, 0, 720);
  panel.addColorStop(0, '#2b3038');
  panel.addColorStop(1, '#171b21');
  ctx.fillStyle = panel;
  ctx.fillRect(0, 470, 1280, 250);
  ctx.fillStyle = 'rgba(255,214,130,0.16)';
  ctx.fillRect(0, 470, 1280, 3);
  // Panel screws.
  ctx.fillStyle = 'rgba(190,198,210,0.6)';
  for (const [sx, sy] of [[26, 492], [1254, 492], [26, 694], [1254, 694], [640, 492]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,24,30,0.8)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx - 3, sy);
    ctx.lineTo(sx + 3, sy);
    ctx.stroke();
  }

  // Six-pack: airspeed, attitude, altimeter | heading, vertical speed, fuel.
  drawAirspeed(ctx, 148, 566, 66, plane);
  drawAttitude(ctx, 312, 566, 66, plane);
  drawAltimeter(ctx, 476, 566, 66, plane);
  drawHeading(ctx, 804, 566, 66, plane);
  drawVerticalSpeed(ctx, 968, 566, 66, plane);
  drawFuelFire(ctx, 1132, 566, 66, plane, fire);

  drawWarningLamps(ctx, plane, fire, time);
  drawPlacard(ctx, fire);
}

function gaugeFace(ctx, cx, cy, r, label) {
  const bezel = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r);
  bezel.addColorStop(0, '#4a515c');
  bezel.addColorStop(0.82, '#262b33');
  bezel.addColorStop(1, '#12161c');
  ctx.fillStyle = bezel;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#10141a';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,222,150,0.35)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#9fb2c4';
  ctx.font = `700 ${Math.round(r * 0.2)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + r + 15);
}

function needle(ctx, cx, cy, r, angleRad, colour = '#ffb52e') {
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(2.4, r * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(angleRad) * r * 0.18, cy - Math.sin(angleRad) * r * 0.18);
  ctx.lineTo(cx + Math.cos(angleRad) * r * 0.74, cy + Math.sin(angleRad) * r * 0.74);
  ctx.stroke();
  ctx.fillStyle = '#e8edf2';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  ctx.fill();
}

function gaugeGlass(ctx, cx, cy, r) {
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = r * 0.09;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, Math.PI * 1.08, Math.PI * 1.48);
  ctx.stroke();
}

function drawAirspeed(ctx, cx, cy, r, plane) {
  gaugeFace(ctx, cx, cy, r, 'KNOTS');
  const angleFor = (kt) => Math.PI * 0.75 + clamp(kt, 0, 200) / 200 * Math.PI * 1.5;
  // Coloured arcs: stall red, caution amber, cruise green, redline.
  const arcs = [
    [0, STALL_KT, '#e5484d'], [STALL_KT, WARN_KT, '#f2b33d'],
    [WARN_KT, MAX_KT, '#46c26e'], [MAX_KT, 200, '#e5484d'],
  ];
  for (const [lo, hi, colour] of arcs) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = r * 0.09;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.76, angleFor(lo), angleFor(hi));
    ctx.stroke();
  }
  ctx.fillStyle = '#e8edf2';
  ctx.font = `700 ${Math.round(r * 0.2)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let kt = 0; kt <= 200; kt += 40) {
    const a = angleFor(kt);
    ctx.fillText(String(kt), cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
  }
  needle(ctx, cx, cy, r, angleFor(plane.speedKt));
  ctx.fillStyle = plane.speedKt < WARN_KT ? '#ff7a6e' : '#ffd98a';
  ctx.font = `800 ${Math.round(r * 0.3)}px system-ui, sans-serif`;
  ctx.fillText(String(Math.round(plane.speedKt)), cx, cy + r * 0.3);
  gaugeGlass(ctx, cx, cy, r);
}

function drawAttitude(ctx, cx, cy, r, plane) {
  gaugeFace(ctx, cx, cy, r, 'ATTITUDE');
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.bankDeg * Math.PI / 180);
  const pitchPx = clamp(plane.pitchDeg, -30, 30) * r * 0.028;
  ctx.fillStyle = '#4d8fc2';
  ctx.fillRect(-r, -r + pitchPx, r * 2, r);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-r, pitchPx, r * 2, r);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-r, pitchPx - 1.6, r * 2, 3.2);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * r * 0.028;
    const w = Math.abs(deg) === 20 ? r * 0.3 : r * 0.46;
    ctx.beginPath();
    ctx.moveTo(-w / 2, y);
    ctx.lineTo(w / 2, y);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 4.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.52, cy);
  ctx.lineTo(cx - r * 0.16, cy);
  ctx.lineTo(cx - r * 0.16, cy + r * 0.13);
  ctx.moveTo(cx + r * 0.52, cy);
  ctx.lineTo(cx + r * 0.16, cy);
  ctx.lineTo(cx + r * 0.16, cy + r * 0.13);
  ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();
  gaugeGlass(ctx, cx, cy, r);
}

function drawAltimeter(ctx, cx, cy, r, plane) {
  gaugeFace(ctx, cx, cy, r, 'ALT FT');
  ctx.fillStyle = '#e8edf2';
  ctx.font = `700 ${Math.round(r * 0.22)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i / 10 * Math.PI * 2;
    ctx.fillText(String(i), cx + Math.cos(a) * r * 0.64, cy + Math.sin(a) * r * 0.64);
    ctx.strokeStyle = 'rgba(232,237,242,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84);
    ctx.stroke();
  }
  // Long needle hundreds, short needle thousands, drum readout below.
  const hundreds = (plane.altFt % 1000) / 1000;
  const thousands = (plane.altFt % 10000) / 10000;
  needle(ctx, cx, cy, r * 0.62, -Math.PI / 2 + thousands * Math.PI * 2, '#cfd8e2');
  needle(ctx, cx, cy, r, -Math.PI / 2 + hundreds * Math.PI * 2);
  ctx.fillStyle = '#ffd98a';
  ctx.font = `800 ${Math.round(r * 0.27)}px system-ui, sans-serif`;
  ctx.fillText(String(Math.round(plane.altFt)), cx, cy + r * 0.31);
  gaugeGlass(ctx, cx, cy, r);
}

function drawHeading(ctx, cx, cy, r, plane) {
  gaugeFace(ctx, cx, cy, r, 'HEADING');
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.headingDeg * Math.PI / 180);
  const points = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  points.forEach((label, i) => {
    const a = -Math.PI / 2 + i / 12 * Math.PI * 2;
    ctx.fillStyle = label === 'N' ? '#ff7a6e' : '#e8edf2';
    ctx.font = `800 ${Math.round(r * (label.length === 1 ? 0.3 : 0.21))}px system-ui, sans-serif`;
    ctx.save();
    ctx.translate(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(label, 0, 0);
    ctx.restore();
    ctx.strokeStyle = 'rgba(232,237,242,0.75)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78);
    ctx.lineTo(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85);
    ctx.stroke();
  });
  ctx.restore();
  // Lubber line + little aeroplane.
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.86);
  ctx.lineTo(cx - 7, cy - r * 0.68);
  ctx.lineTo(cx + 7, cy - r * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffd23e';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 0.34);
  ctx.lineTo(cx, cy + r * 0.3);
  ctx.moveTo(cx - r * 0.36, cy - r * 0.02);
  ctx.lineTo(cx + r * 0.36, cy - r * 0.02);
  ctx.moveTo(cx - r * 0.18, cy + r * 0.3);
  ctx.lineTo(cx + r * 0.18, cy + r * 0.3);
  ctx.stroke();
  gaugeGlass(ctx, cx, cy, r);
}

function drawVerticalSpeed(ctx, cx, cy, r, plane) {
  gaugeFace(ctx, cx, cy, r, 'VERT FPM');
  const angleFor = (fpm) => Math.PI + clamp(fpm, -2000, 2000) / 2000 * Math.PI * 0.82;
  ctx.fillStyle = '#e8edf2';
  ctx.font = `700 ${Math.round(r * 0.2)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const fpm of [-2000, -1000, 0, 1000, 2000]) {
    const a = angleFor(fpm);
    ctx.fillText(fpm === 0 ? '0' : String(Math.abs(fpm) / 100), cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6);
  }
  ctx.fillStyle = '#46c26e';
  ctx.fillText('UP', cx, cy - r * 0.34);
  ctx.fillStyle = '#ff7a6e';
  ctx.fillText('DN', cx, cy + r * 0.34);
  needle(ctx, cx, cy, r, angleFor(plane.vsFpm));
  gaugeGlass(ctx, cx, cy, r);
}

function drawFuelFire(ctx, cx, cy, r, plane, fire) {
  gaugeFace(ctx, cx, cy, r, 'FUEL / FIRE');
  // Two arcs sharing one face: fuel left, wing fire right.
  const arc = (frac, start, end, colour, radius) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = r * 0.11;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, end);
    ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, start + (end - start) * clamp(frac, 0, 1));
    ctx.stroke();
  };
  arc(plane.fuelPct / 100, Math.PI * 0.75, Math.PI * 1.45,
    plane.fuelPct < 18 ? '#e5484d' : '#46c26e', r * 0.68);
  arc(fire.intensity, Math.PI * 1.55, Math.PI * 2.25,
    fire.intensity > 0.55 ? '#ff5a2a' : '#f2b33d', r * 0.68);
  ctx.fillStyle = '#e8edf2';
  ctx.font = `800 ${Math.round(r * 0.24)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(plane.fuelPct)}%`, cx - r * 0.34, cy + r * 0.08);
  ctx.fillStyle = fire.intensity > 0.55 ? '#ff8a5e' : '#ffd98a';
  ctx.fillText(`${Math.round(fire.intensity * 100)}%`, cx + r * 0.36, cy + r * 0.08);
  ctx.fillStyle = '#9fb2c4';
  ctx.font = `700 ${Math.round(r * 0.16)}px system-ui, sans-serif`;
  ctx.fillText('FUEL', cx - r * 0.34, cy - r * 0.2);
  ctx.fillText('FIRE', cx + r * 0.36, cy - r * 0.2);
  gaugeGlass(ctx, cx, cy, r);
}

function drawWarningLamps(ctx, plane, fire, time) {
  const lamps = [
    { label: 'FIRE', on: fire.intensity > 0.3, colour: '#ff3b30', blink: fire.intensity > 0.62 },
    { label: 'STALL', on: plane.stalled || plane.speedKt < WARN_KT, colour: '#ff3b30', blink: plane.stalled },
    { label: 'WING DMG', on: fire.wingDamagePct > 42, colour: '#f2b33d', blink: fire.wingDamagePct > 75 },
    { label: 'WATER', on: fire.waterLitres >= 600, colour: '#3fa9d8', blink: false },
    { label: 'SCOOP', on: fire.scooping, colour: '#46c26e', blink: false },
    { label: 'FUEL LO', on: plane.fuelPct < 18, colour: '#f2b33d', blink: plane.fuelPct <= 0 },
  ];
  const startX = 640 - (lamps.length * 92) / 2;
  lamps.forEach((lamp, i) => {
    const x = startX + i * 92;
    const lit = lamp.on && (!lamp.blink || (time % 0.8) < 0.52);
    ctx.fillStyle = lit ? lamp.colour : '#20242c';
    roundRect(ctx, x, 486, 84, 34, 7);
    ctx.fill();
    if (lit) {
      ctx.shadowColor = lamp.colour;
      ctx.shadowBlur = 18;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.strokeStyle = 'rgba(210,218,228,0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = lit ? '#ffffff' : '#6d7885';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lamp.label, x + 42, 504);
  });
}

function drawPlacard(ctx, fire) {
  // The twist, riveted to the panel where the pilot cannot unsee it.
  ctx.fillStyle = '#3d2f16';
  roundRect(ctx, 546, 530, 188, 62, 8);
  ctx.fill();
  ctx.strokeStyle = '#f2b33d';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#ffd98a';
  ctx.font = '800 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DIVE = COOLANT', 640, 546);
  ctx.fillText('CLIMB = FUEL', 640, 566);
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#e8cfa0';
  ctx.fillText(`tank ${Math.round(fire.waterLitres)}L · dmg ${Math.round(fire.wingDamagePct)}%`, 640, 583);
}

function drawYoke(ctx, plane) {
  const cx = 640;
  const cy = 664;
  const push = clamp(plane.pitchDeg, -24, 18) * 1.5;
  ctx.save();
  ctx.translate(cx, cy - push);
  ctx.rotate(plane.bankDeg * Math.PI / 180 * 0.85);
  // Column.
  ctx.fillStyle = '#20242c';
  ctx.fillRect(-13, -6, 26, 74);
  // Ram's-horn yoke.
  ctx.strokeStyle = '#4a5462';
  ctx.lineWidth = 23;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-104, -34);
  ctx.quadraticCurveTo(-108, 12, -52, 14);
  ctx.lineTo(52, 14);
  ctx.quadraticCurveTo(108, 12, 104, -34);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(210,218,228,0.28)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-104, -40);
  ctx.quadraticCurveTo(-108, 4, -52, 7);
  ctx.lineTo(52, 7);
  ctx.quadraticCurveTo(108, 4, 104, -40);
  ctx.stroke();
  // Hub with emblem + drop button under the thumb.
  ctx.fillStyle = '#39404b';
  roundRect(ctx, -42, -18, 84, 46, 11);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,218,228,0.45)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.fillStyle = '#f2b33d';
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.quadraticCurveTo(11, 2, 5, 13);
  ctx.quadraticCurveTo(0, 18, -5, 13);
  ctx.quadraticCurveTo(-11, 2, 0, -12);
  ctx.fill();
  ctx.fillStyle = '#3fa9d8';
  ctx.beginPath();
  ctx.arc(-88, -38, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DROP', -88, -58);
  ctx.restore();
}

function drawLevers(ctx, plane, fire) {
  // Throttle quadrant, right hand.
  const qx = 1216;
  ctx.fillStyle = '#20242c';
  roundRect(ctx, qx - 30, 540, 60, 156, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,218,228,0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.strokeStyle = '#0f1218';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(qx, 560);
  ctx.lineTo(qx, 672);
  ctx.stroke();
  const leverY = 672 - plane.throttle * 112;
  ctx.strokeStyle = '#8d97a5';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(qx, 682);
  ctx.lineTo(qx, leverY);
  ctx.stroke();
  ctx.fillStyle = '#c73e2c';
  ctx.beginPath();
  ctx.ellipse(qx, leverY - 6, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd98a';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('THR', qx, 706);
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(`${Math.round(plane.throttle * 100)}%`, qx, 532);

  // Scoop lever, left hand.
  const sx = 64;
  ctx.fillStyle = '#20242c';
  roundRect(ctx, sx - 30, 540, 60, 156, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,218,228,0.35)';
  ctx.stroke();
  ctx.strokeStyle = '#0f1218';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(sx, 560);
  ctx.lineTo(sx, 672);
  ctx.stroke();
  const scoopY = fire.scoopsArmed ? 648 : 584;
  ctx.strokeStyle = '#8d97a5';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(sx, 682);
  ctx.lineTo(sx, scoopY);
  ctx.stroke();
  ctx.fillStyle = '#3fa9d8';
  ctx.beginPath();
  ctx.ellipse(sx, scoopY - 6, 17, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#bfe6f7';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.fillText('SCOOP', sx, 706);
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(fire.scoopsArmed ? 'DOWN' : 'UP', sx, 532);
}
