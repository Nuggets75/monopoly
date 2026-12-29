/** Was that a click or was something dragged? One answer for the whole page: a hand is never quite still, so a short press
 *  is a click even when the mouse moves a little. Loaded before anything else listens. */
export const press = { x: 0, y: 0, at: 0, drag: false, down: new Set<number>() };
addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') press.down.clear();
  press.down.add(e.pointerId);
  if (press.down.size > 1) { press.drag = true; return; } // two fingers never click
  Object.assign(press, { x: e.clientX, y: e.clientY, at: performance.now(), drag: false });
}, true);
addEventListener('pointermove', (e) => {
  if (press.drag || !press.down.has(e.pointerId)) return;
  const d = Math.hypot(e.clientX - press.x, e.clientY - press.y), finger = e.pointerType !== 'mouse';
  if (d > (finger ? 18 : 14) || (d > (finger ? 10 : 8) && performance.now() - press.at > 220)) press.drag = true;
}, true);
for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, (e) => { press.down.delete(e.pointerId); }, true);
