
import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  email: { type: String, required: true },
  purpose: { type: String, enum: ['signup', 'reset', 'reset-grant'], required: true },
  digest: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  sentAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
  pending: { type: mongoose.Schema.Types.Mixed, select: false }
});
schema.index({ email: 1, purpose: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model('EmailChallenge', schema);
