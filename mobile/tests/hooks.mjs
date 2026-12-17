import { fileURLToPath, pathToFileURL } from 'node:url';
const stubs = {
  'expo-secure-store': 'secure-store.js', 'expo-constants': 'constants.js', 'react-native': 'react-native.js', 'expo-file-system': 'file-system.js', 'expo-web-browser': 'web-browser.js',
};
export async function resolve(specifier, context, next) {
  if (stubs[specifier]) return next(pathToFileURL(fileURLToPath(new URL(`./stubs/${stubs[specifier]}`, import.meta.url))).href, context);
  return next(specifier, context);
}
