import { File, Paths } from "expo-file-system";

// Small adapter with the shape services/documents.js `downloadDocument` expects, built on the same
// `File` / `Paths` API that services/notes.js already uses (so no extra Expo subpath is needed).
export const cacheFs = {
  get cacheDirectory() { return Paths.cache.uri; },
  downloadAsync: async (url, target, { headers } = {}) => {
    let response;
    try {
      response = await fetch(url, { headers });
    } catch {
      throw new Error("Network error — please check your connection and try again.");
    }
    if (!response.ok) return { status: response.status, uri: target };
    const bytes = new Uint8Array(await response.arrayBuffer());
    const file = new File(target);
    file.create({ overwrite: true });
    file.write(bytes);
    return { status: 200, uri: file.uri };
  },
};
