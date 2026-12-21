import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardOverlap, keyboardTopFrom } from '../utils/keyboard.js';

test('keyboardOverlap pads exactly the covered part of the container', () => {
  assert.equal(keyboardOverlap(800, 500), 300); // keyboard covers the bottom 300px of the chat area
  assert.equal(keyboardOverlap(800, 800), 0);
  assert.equal(keyboardOverlap(600, 800), 0, 'window already resized by the system: nothing to add');
  assert.equal(keyboardOverlap(800.4, 500), 300);
  assert.equal(keyboardOverlap(NaN, 500), 0);
  assert.equal(keyboardOverlap(800, undefined), 0);
});

test('keyboardTopFrom reads screenY and falls back to window height - keyboard height', () => {
  assert.equal(keyboardTopFrom({ endCoordinates: { screenY: 520, height: 320 } }, 840), 520);
  assert.equal(keyboardTopFrom({ endCoordinates: { height: 320 } }, 840), 520);
  assert.equal(keyboardTopFrom({}, 840), null);
  assert.equal(keyboardTopFrom(undefined, 840), null);
});
