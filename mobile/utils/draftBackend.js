import { File, Paths } from "expo-file-system";

// Where per-account drafts live: small JSON files in the app's private documents folder.
const fileFor = (key) => new File(Paths.document, `${String(key).replace(/[^a-z0-9_.-]/gi, "_")}.json`);

export const draftBackend = {
  get: async (key) => {
    const file = fileFor(key);
    return file.exists ? file.text() : null;
  },
  set: async (key, text) => {
    const file = fileFor(key);
    file.create({ overwrite: true });
    file.write(text);
  },
  remove: async (key) => {
    const file = fileFor(key);
    if (file.exists) file.delete();
  },
};
