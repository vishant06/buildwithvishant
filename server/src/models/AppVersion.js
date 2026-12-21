import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  version: { type: String, required: true, unique: true, match: /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/ },
  releaseTitle: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: '', maxlength: 5000 },
  releaseType: { type: String, enum: ['stable', 'beta'], default: 'stable' },
  releaseDate: { type: Date, default: Date.now },
  githubReleaseId: { type: Number, required: true },
  githubTag: { type: String, required: true },
  githubAssetId: { type: Number, required: true },
  downloadUrl: { type: String, required: true },
  fileSize: Number,
  sha256: String,
  managed: { type: Boolean, default: true }, // false = imported; its GitHub release is never deleted
  isLatest: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ isLatest: 1 }, { unique: true, partialFilterExpression: { isLatest: true } });

export default mongoose.model('AppVersion', schema);
