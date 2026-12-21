import { unlink } from 'fs/promises';
import AppVersion from '../models/AppVersion.js';
import * as github from '../services/githubReleases.js';
import { compareDesc, inspectApk } from '../utils/apk.js';

const busy = new Set();
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') error.status = 400;
    if (error.code === 11000) Object.assign(error, { status: 409, message: 'That version or Latest selection conflicts with an existing record. Refresh and retry.' });
    next(error);
  } finally {
    if (req.file) await unlink(req.file.path).catch(() => {});
  }
};
const find = async (id) => {
  const doc = await AppVersion.findById(id);
  if (!doc) throw fail('Version not found', 404);
  return doc;
};
const makeLatest = async (doc) => {
  await AppVersion.updateMany({ _id: { $ne: doc._id }, isLatest: true }, { isLatest: false });
  doc.isLatest = true;
  await doc.save();
};

const publicFields = ['_id', 'version', 'releaseTitle', 'description', 'releaseType', 'releaseDate', 'downloadUrl', 'fileSize', 'sha256'];
const toPublic = (doc) => Object.fromEntries(publicFields.map((k) => [k, doc[k]]));

async function activeList() {
  const all = (await AppVersion.find({ isActive: true }).lean()).sort(compareDesc);
  const latest = all.find((v) => v.isLatest) || all.find((v) => v.releaseType === 'stable') || all[0];
  return latest ? [latest, ...all.filter((v) => v !== latest)] : [];
}

export const listPublic = handle(async (_req, res) => res.json((await activeList()).map(toPublic)));
export const latestPublic = handle(async (_req, res) => {
  const [latest] = await activeList();
  if (!latest) throw fail('No release published yet', 404);
  res.json(toPublic(latest));
});
export const download = handle(async (req, res) => {
  const doc = await find(req.params.id);
  if (!doc.isActive) throw fail('Version not found', 404);
  res.redirect(302, doc.downloadUrl);
});
export const listAdmin = handle(async (_req, res) => res.json((await AppVersion.find().lean()).sort(compareDesc)));

// With a file: publish a new release. Without one: import an existing GitHub release (kept untouched).
export const publish = handle(async (req, res) => {
  const { releaseTitle, description = '', releaseType = 'stable', releaseDate, setLatest } = req.body;
  const version = String(req.body.version || '').trim().replace(/^v/i, '');
  const tag = `v${version}`;
  const data = { version, releaseTitle, description, releaseType, releaseDate: releaseDate || new Date(), githubTag: tag };

  // Validate metadata before anything is sent to GitHub.
  await new AppVersion({ ...data, githubReleaseId: 1, githubAssetId: 1, downloadUrl: 'pending' }).validate();
  if (busy.has(version)) throw fail('This version is already being published.', 409);
  busy.add(version);
  let draft;
  try {
    if (await AppVersion.exists({ version })) throw fail(`Version ${version} already exists.`, 409);
    let release = await github.findByTag(tag);
    let asset;
    let info;
    if (req.file) {
      if (!/\.apk$/i.test(req.file.originalname)) throw fail('Only .apk files are allowed.');
      info = await inspectApk(req.file.path);
      if (!info) throw fail('This file is not a valid Android APK.');
      if (release) throw fail(`GitHub release ${tag} already exists. Use a new version, or import it without a file.`, 409);
      draft = await github.createDraft({ tag_name: tag, name: releaseTitle, body: description, prerelease: releaseType === 'beta' });
      asset = await github.uploadAsset(draft.id, `BuildWithVishant-${tag}.apk`, req.file.path, info.size);
      if (asset.state !== 'uploaded' || asset.size !== info.size) throw fail('GitHub did not receive the complete APK.', 502);
      release = await github.updateRelease(draft.id, { draft: false });
      // The draft asset URL changes on publish, so read it again.
      asset = (await github.getRelease(draft.id)).assets.find((a) => a.id === asset.id);
    } else {
      if (!release) throw fail('Choose an APK file (no existing GitHub release has this version).');
      asset = release.assets.find((a) => a.name.toLowerCase().endsWith('.apk'));
      if (!asset) throw fail('That GitHub release has no APK asset.');
      info = { size: asset.size, sha256: asset.digest?.replace('sha256:', '') };
    }
    if (!asset?.browser_download_url) throw fail('GitHub did not return the APK download link.', 502);

    const doc = await AppVersion.create({ ...data, githubReleaseId: release.id, githubAssetId: asset.id, downloadUrl: asset.browser_download_url, fileSize: info.size, sha256: info.sha256, managed: Boolean(req.file) });
    draft = null; // saved: nothing to roll back from here on
    let warning;
    if (setLatest === 'true') await makeLatest(doc).catch(() => { warning = 'Published, but it could not be marked Latest. Use "Make latest".'; });
    res.status(201).json({ version: doc, warning });
  } catch (error) {
    if (draft) {
      await github.deleteRelease(draft.id, tag).catch((cleanup) => {
        console.error('Orphaned GitHub release, remove manually:', tag, cleanup.message);
        error.message += ` Cleanup also failed: delete release ${tag} on GitHub manually.`;
      });
    }
    throw error;
  } finally {
    busy.delete(version);
  }
});

export const update = handle(async (req, res) => {
  const doc = await find(req.params.id);
  for (const key of ['releaseTitle', 'description', 'releaseType', 'releaseDate', 'isActive']) {
    if (req.body[key] !== undefined && req.body[key] !== '') doc[key] = req.body[key];
  }
  if (req.body.description === '') doc.description = '';
  if (!doc.isActive) doc.isLatest = false;
  await doc.validate();
  if (doc.managed && ['releaseTitle', 'description', 'releaseType'].some((k) => doc.isModified(k))) {
    await github.updateRelease(doc.githubReleaseId, { name: doc.releaseTitle, body: doc.description, prerelease: doc.releaseType === 'beta' });
  }
  await doc.save();
  res.json(doc);
});

export const setLatest = handle(async (req, res) => {
  const doc = await find(req.params.id);
  if (!doc.isActive) throw fail('Activate this version before marking it Latest.');
  await makeLatest(doc);
  res.json(doc);
});

// GitHub first: if it fails, the record stays and delete can be retried.
export const remove = handle(async (req, res) => {
  const doc = await find(req.params.id);
  if (req.query.confirm !== doc.version) throw fail('Type the exact version number to confirm deletion.');
  if (doc.managed) await github.deleteRelease(doc.githubReleaseId, doc.githubTag);
  await doc.deleteOne();
  res.json({ message: 'Release deleted' });
});
