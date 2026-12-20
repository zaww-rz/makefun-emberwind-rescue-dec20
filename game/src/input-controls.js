// input-controls.js — hands on the controls.
// One job: turn keyboard + mouse into the pilot-intent object the physics
// reads, and turn one-shot keys (drop, camera, pause) into named events.
// The mapping is printed on the title screen and the help overlay, and it
// is the same mapping test.mjs checks the README against.

export const KEY_HELP = [
  ['W / S', 'throttle up / down'],
  ['Shift / Ctrl', 'throttle slam / chop'],
  ['A D or ← →', 'bank left / right (bank turns you)'],
  ['↑ ↓', 'climb / dive — dive starves the wing fire'],
  ['Mouse', 'steer: move to bank and pitch'],
  ['Space', 'drop the water tank'],
  ['F', 'scoops down / up (scoop low over Mirror Lake)'],
  ['C', 'cockpit / chase camera'],
  ['T', 'cycle weather (6 skies)'],
  ['1–4', 'choose sortie on title / debrief'],
  ['P', 'pause'], ['M', 'mute'], ['H', 'help'], ['Enter', 'start / next'],
  ['R', 'restart sortie'],
];

export function createInput(canvas) {
  const keys = new Set();
  const events = [];
  const mouse = { x: 0.5, y: 0.5, active: false, down: false };

  function onKeyDown(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
      e.preventDefault();
    }
    if (!e.repeat) {
      if (k === ' ' || k === 'Spacebar') events.push('drop');
      else if (k === 'f') events.push('scoops');
      else if (k === 'c') events.push('camera');
      else if (k === 'p' || k === 'Escape') events.push('pause');
      else if (k === 'm') events.push('mute');
      else if (k === 'h') events.push('help');
      else if (k === 't') events.push('weather');
      else if (k === 'r') events.push('restart');
      else if (k === 'Enter') events.push('confirm');
      else if (['1', '2', '3', '4'].includes(k)) events.push(`sortie-${k}`);
    }
    keys.add(k);
    if (e.key === 'Shift') keys.add('shift');
    if (e.key === 'Control') keys.add('control');
  }
  function onKeyUp(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    keys.delete(k);
    if (e.key === 'Shift') keys.delete('shift');
    if (e.key === 'Control') keys.delete('control');
  }
  function onMouseMove(e) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) / Math.max(1, rect.width);
    mouse.y = (e.clientY - rect.top) / Math.max(1, rect.height);
    mouse.active = true;
  }
  function onMouseDown(e) {
    mouse.down = true;
    if (e.button === 0) events.push('confirm');
    if (e.button === 2) events.push('drop');
  }
  function onMouseUp() { mouse.down = false; }
  function onContextMenu(e) { e.preventDefault(); }
  function onBlur() { keys.clear(); mouse.down = false; }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onBlur);

  return {
    keys,
    mouse,
    // Drain one-shot events since the last frame.
    takeEvents() {
      const out = events.slice();
      events.length = 0;
      return out;
    },
    // Continuous pilot intent for one physics step. Mouse steer is a
    // gentle aim (dead-zone in the middle), keys are authority; both sum,
    // so a keyboard pilot and a mouse pilot fly the same aeroplane.
    intent() {
      let throttleDelta = 0;
      if (keys.has('w')) throttleDelta += 0.55;
      if (keys.has('s')) throttleDelta -= 0.55;
      if (keys.has('shift')) throttleDelta += 1.5;
      if (keys.has('control')) throttleDelta -= 1.5;

      let bankInput = 0;
      if (keys.has('a') || keys.has('ArrowLeft')) bankInput -= 1;
      if (keys.has('d') || keys.has('ArrowRight')) bankInput += 1;

      let pitchInput = 0;
      if (keys.has('ArrowUp')) pitchInput += 1;
      if (keys.has('ArrowDown')) pitchInput -= 1;

      let mouseBank = 0;
      let mousePitch = 0;
      if (mouse.active) {
        const dx = (mouse.x - 0.5) * 2;
        const dy = (mouse.y - 0.5) * 2;
        if (Math.abs(dx) > 0.14) mouseBank = Math.sign(dx) * Math.min(1, (Math.abs(dx) - 0.14) / 0.7);
        if (Math.abs(dy) > 0.14) mousePitch = -Math.sign(dy) * Math.min(1, (Math.abs(dy) - 0.14) / 0.7);
      }
      return { throttleDelta, bankInput, pitchInput, mouseBank, mousePitch };
    },
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('blur', onBlur);
    },
  };
}
