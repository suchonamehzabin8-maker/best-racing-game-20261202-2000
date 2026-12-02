// Keyboard + mouse input for Apex Circuit GP. Keys are tracked as a set;
// one-shot actions (confirm, pause, restart, mute, navigation) are queued
// for the main loop to consume. Holding the mouse accelerates and steers
// toward the pointer's side of the screen.

export const ACT = {
  confirm: 1, pause: 2, restart: 4, mute: 8, quit: 16,
  left: 32, right: 64, up: 128, down: 256,
};

export function createInput(canvas, viewW, viewH) {
  const keys = new Set();
  let actions = 0;
  let mouseDown = false;
  let mouseX = viewW / 2;
  let mouseY = viewH / 2;
  let click = null;

  const KEYMAP = {
    Enter: ACT.confirm, Space: ACT.confirm,
    KeyP: ACT.pause, Escape: ACT.pause,
    KeyR: ACT.restart, KeyM: ACT.mute, KeyQ: ACT.quit,
    ArrowLeft: ACT.left, KeyA: ACT.left,
    ArrowRight: ACT.right, KeyD: ACT.right,
    ArrowUp: ACT.up, KeyW: ACT.up,
    ArrowDown: ACT.down, KeyS: ACT.down,
  };

  function onKeyDown(e) {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    const act = KEYMAP[e.code];
    if (act) actions |= act;
  }
  function onKeyUp(e) {
    keys.delete(e.code);
  }
  function toView(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * viewW,
      y: ((e.clientY - rect.top) / rect.height) * viewH,
    };
  }
  function onMouseMove(e) {
    const p = toView(e);
    mouseX = p.x;
    mouseY = p.y;
  }
  function onMouseDown(e) {
    const p = toView(e);
    mouseX = p.x;
    mouseY = p.y;
    mouseDown = true;
    click = p;
  }
  function onMouseUp() {
    mouseDown = false;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mouseup', onMouseUp);

  function driveInput() {
    const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    if (keys.has('KeyW') || keys.has('ArrowUp')) input.throttle = 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) input.brake = 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) input.steer -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) input.steer += 1;
    if (keys.has('Space')) input.handbrake = true;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyE')) input.nitro = true;
    if (mouseDown) {
      input.throttle = 1;
      const rel = (mouseX - viewW / 2) / (viewW / 2);
      input.steer = Math.max(-1, Math.min(1, rel * 1.7));
      if (mouseY > viewH * 0.82) { input.throttle = 0; input.brake = 1; }
    }
    return input;
  }

  return {
    driveInput,
    takeActions() {
      const a = actions;
      actions = 0;
      return a;
    },
    takeClick() {
      const c = click;
      click = null;
      return c;
    },
    get mouseDown() { return mouseDown; },
  };
}

export function inRect(p, r) {
  return p && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}
