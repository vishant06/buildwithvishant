import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyboardOverlap, keyboardTopFrom, scrollTargetFor } from '../utils/keyboard.js';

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

test('scrollTargetFor scrolls a covered field into view on small and large screens', () => {
  const at = (inputTop, extra) => scrollTargetFor({ offset: 0, viewTop: 80, viewBottom: 500, inputTop, inputBottom: inputTop + 50, ...extra });
  assert.equal(at(200), null, 'already visible');
  assert.equal(at(480), 102, 'covered: field plus room for the next control');
  assert.equal(at(40, { offset: 100 }), 48, 'above the top: scroll back');
  assert.equal(scrollTargetFor({ offset: 0, viewTop: 80, viewBottom: 180, inputTop: 150, inputBottom: 200 }), 58, 'tiny viewport: the field never leaves the top');
  assert.equal(at(NaN), null);
});

test('every authentication screen uses the keyboard-aware form for its inputs', async () => {
  const { readFileSync } = await import('node:fs');
  for (const name of ['login', 'signup', 'forgot-password']) {
    const source = readFileSync(new URL(`../app/${name}.jsx`, import.meta.url), 'utf8');
    assert.match(source, /<KeyboardForm /, name);
    assert.doesNotMatch(source, /<TextInput/, name);
  }
});
