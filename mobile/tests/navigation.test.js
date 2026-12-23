// Structure checks for the mobile navigation: the Projects section is gone from the app (the website keeps it),
// the remaining tabs are the five expected ones, and nothing still points at a removed route.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const walk = (dir) => readdirSync(join(root, dir)).flatMap((name) => {
  const path = `${dir}/${name}`;
  return statSync(join(root, path)).isDirectory() ? walk(path) : [path];
});

test('Projects is removed from the mobile app', () => {
  assert.equal(existsSync(join(root, 'app/(tabs)/projects.jsx')), false);
  assert.equal(existsSync(join(root, 'app/projects.jsx')), false);
  assert.equal(existsSync(join(root, 'services/projects.js')), false);
  const layout = read('app/(tabs)/_layout.jsx');
  assert.doesNotMatch(layout, /name="projects"/);
  const offenders = ['app', 'components', 'services', 'context', 'hooks', 'utils'].flatMap(walk)
    .filter((file) => /\.(jsx?|mjs)$/.test(file) && /["']\/projects["']|services\/projects|listProjects/.test(read(file)));
  assert.deepEqual(offenders, []);
});

test('the tab bar has the five expected tabs, with the profile photo as the Profile icon', () => {
  const layout = read('app/(tabs)/_layout.jsx');
  const tabs = [...layout.matchAll(/<Tabs\.Screen name="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['index', 'notes', 'playground', 'ai', 'profile']);
  for (const name of tabs) assert.ok(existsSync(join(root, `app/(tabs)/${name}.jsx`)), `${name}.jsx exists`);
  assert.match(layout, /TabAvatar/);
  const avatar = read('components/TabAvatar.jsx');
  assert.match(avatar, /user\?\.avatar\?\.url/, 'reads the signed-in user\'s own avatar');
  assert.doesNotMatch(avatar, /https?:\/\//, 'no hardcoded image URL');
});

test('Expo Router has exactly five bottom routes and no nested tab navigator', () => {
  const layout = read('app/(tabs)/_layout.jsx');
  // Expo Router also registers files in the tab directory automatically.
  assert.deepEqual(readdirSync(join(root, 'app/(tabs)')).sort(), [
    '_layout.jsx', 'ai.jsx', 'index.jsx', 'notes.jsx', 'playground.jsx', 'profile.jsx',
  ]);
  const screens = [...layout.matchAll(/<Tabs\.Screen name="(\w+)" options=\{\{ title: "([^"]+)"/g)]
    .map(([, name, title]) => [name, title]);
  assert.deepEqual(screens, [
    ['index', 'Home'], ['notes', 'Notes'], ['playground', 'Playground'],
    ['ai', 'AI'], ['profile', 'Profile'],
  ]);
  const icons = layout.match(/const ICONS = \{([\s\S]*?)\};/)[1];
  assert.deepEqual([...icons.matchAll(/(\w+):\s*"([^"]+)"/g)].map(([, key]) => key),
    ['index', 'notes', 'playground', 'ai']);
  const navigators = walk('app').filter(file => /\.(jsx?|tsx?)$/.test(file) &&
    /<Tabs\b|createBottomTabNavigator|<NativeTabs\b|<TabList\b|<TabTrigger\b/.test(read(file)));
  assert.deepEqual(navigators, ['app/(tabs)/_layout.jsx']);
});

test('the upload screen is registered and reachable from Community Notes', () => {
  assert.ok(existsSync(join(root, 'app/upload-notes.jsx')));
  assert.match(read('app/_layout.jsx'), /name="upload-notes"/);
  assert.match(read('components/notes/CommunityTab.jsx'), /\/upload-notes/);
});

test('the AI chat uses the keyboard-overlap hook instead of a hard-coded KeyboardAvoidingView offset', () => {
  const ai = read('app/(tabs)/ai.jsx');
  assert.match(ai, /useKeyboardOverlap/);
  assert.doesNotMatch(ai, /KeyboardAvoidingView/);
});

test('app and splash image assets: the splash logo is a real transparent PNG', () => {
  const png = readFileSync(join(root, 'assets/logo-splash.png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png[25], 6, 'colour type 6 = RGBA (has an alpha channel)');
});

test('Playground can browse saved projects and open one', () => {
  const ide = read('components/playground/Ide.jsx');
  assert.match(ide, /label: "Saved projects"/);
  assert.match(ide, /<ProjectsSheet [^\n]*onOpen=\{openProject\}/);
  assert.match(ide, /onProjects=/);
  assert.match(read('components/playground/FileExplorer.jsx'), /accessibilityLabel="Saved projects"/);
});

test('a late save or sync reply is ignored after another project was opened', () => {
  const ide = read('components/playground/Ide.jsx');
  assert.equal(ide.match(/opened !== generation\.current/g).length, 4);
});

test('Back returns to the previous tab, and closes the Playground explorer first', () => {
  assert.match(read('app/(tabs)/_layout.jsx'), /backBehavior="history"/);
  const ide = read('components/playground/Ide.jsx');
  assert.match(ide, /if \(!drawer\) return undefined;\s+const sub = BackHandler\.addEventListener/);
});
