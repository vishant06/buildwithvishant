// Pure helpers for keeping inputs above the on-screen keyboard (unit-tested in tests/keyboard.test.js).

// How many pixels of a container are covered by the keyboard. `containerBottom` is the container's bottom edge
// and `keyboardTop` the keyboard's top edge, both in the same (window/screen) coordinate space.
// Returns 0 when the keyboard is hidden, or when the system already resized the window so nothing is covered.
export const keyboardOverlap = (containerBottom, keyboardTop) => {
  if (!Number.isFinite(containerBottom) || !Number.isFinite(keyboardTop)) return 0;
  return Math.max(0, Math.round(containerBottom - keyboardTop));
};

// Keyboard top edge from a React Native keyboard event. Falls back to window height - keyboard height
// when the platform does not report screenY.
export const keyboardTopFrom = (event, windowHeight) => {
  const end = event?.endCoordinates;
  if (!end) return null;
  if (Number.isFinite(end.screenY)) return end.screenY;
  if (Number.isFinite(end.height) && Number.isFinite(windowHeight)) return windowHeight - end.height;
  return null;
};

// Where a form should scroll so the focused field is visible, leaving `below` pixels under it for the next control.
// All positions are window coordinates. Returns null when no scrolling is needed.
export const scrollTargetFor = ({ offset, viewTop, viewBottom, inputTop, inputBottom, above = 12, below = 72 }) => {
  if (![offset, viewTop, viewBottom, inputTop, inputBottom].every(Number.isFinite)) return null;
  const headroom = inputTop - viewTop - above; // how far up the field can move before it leaves the top
  const hidden = inputBottom + below - viewBottom;
  const delta = hidden > 0 ? Math.min(hidden, headroom) : Math.min(0, headroom);
  const next = Math.max(0, Math.round(offset + delta));
  return next === Math.round(offset) ? null : next;
};
