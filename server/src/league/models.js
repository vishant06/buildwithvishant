import mongoose from 'mongoose';
import { COMPETITION_STORED_STATUS, COMPETITION_TYPES, DIFFICULTIES, VERDICTS } from './config.js';

const { Schema } = mongoose;
const ref = (name, extra = {}) => ({ type: Schema.Types.ObjectId, ref: name, ...extra });

// ---- problems --------------------------------------------------------------------------------------------
// `testCases` hold the HIDDEN tests (select: false). No public query selects them; only the judge does.
const sampleSchema = new Schema({ input: { type: String, default: '', maxlength: 5000 }, output: { type: String, default: '', maxlength: 5000 }, explanation: { type: String, default: '', maxlength: 2000 } }, { _id: false });
const testSchema = new Schema({ input: { type: String, default: '', maxlength: 100000 }, output: { type: String, default: '', maxlength: 100000 }, label: { type: String, default: '', maxlength: 60 } }, { _id: false });

const problemSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  difficulty: { type: String, enum: DIFFICULTIES, required: true },
  description: { type: String, required: true, maxlength: 20000 },
  constraints: { type: String, default: '', maxlength: 5000 },
  inputFormat: { type: String, default: '', maxlength: 3000 },
  outputFormat: { type: String, default: '', maxlength: 3000 },
  explanation: { type: String, default: '', maxlength: 5000 },
  tags: { type: [{ type: String, lowercase: true, trim: true, maxlength: 30 }], default: [] },
  languages: { type: [String], default: [] }, // empty = every language the Playground supports
  timeLimitMs: { type: Number, default: 2000, min: 200, max: 10000 },
  memoryLimitMb: { type: Number, default: 128, min: 16, max: 512 },
  points: { type: Number, default: null, min: 0, max: 1000 }, // null = the configured default for the difficulty
  checker: { type: String, enum: ['exact', 'tokens', 'float'], default: 'exact' },
  floatTolerance: { type: Number, default: 1e-6 },
  samples: { type: [sampleSchema], default: [] },
  testCases: { type: [testSchema], default: [], select: false },
  visibility: { type: String, enum: ['practice', 'competition'], default: 'practice' },
  status: { type: String, enum: ['draft', 'published'], default: 'draft' },
  createdBy: ref('User'),
  stats: { submissions: { type: Number, default: 0 }, accepted: { type: Number, default: 0 } }
}, { timestamps: true });
problemSchema.index({ status: 1, visibility: 1, difficulty: 1 });
problemSchema.index({ title: 'text', tags: 'text' });
export const CLProblem = mongoose.model('CLProblem', problemSchema);

// ---- competitions -----------------------------------------------------------------------------------------
// `status` is only the administrator's decision (draft / published / cancelled). "Upcoming / Registration open /
// Live / Completed" is computed from the dates (league/rules.js).
const competitionSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 140 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  description: { type: String, required: true, maxlength: 10000 },
  banner: { type: String, default: '', maxlength: 500 },
  type: { type: String, enum: COMPETITION_TYPES, default: 'weekly' },
  difficulty: { type: String, enum: [...DIFFICULTIES, 'mixed'], default: 'mixed' },
  rules: { type: String, default: '', maxlength: 10000 },
  prize: { type: String, default: '', maxlength: 1000 },
  registrationStartAt: { type: Date },
  registrationDeadline: { type: Date, required: true },
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  maxParticipants: { type: Number, default: null, min: 1 },
  problems: { type: [{ _id: false, problem: ref('CLProblem', { required: true }), order: Number, points: { type: Number, default: null } }], default: [] },
  status: { type: String, enum: COMPETITION_STORED_STATUS, default: 'draft' },
  participants: { type: Number, default: 0 },
  certificates: { winnerCount: { type: Number, default: 3 }, topCount: { type: Number, default: 10 }, minSolvedForParticipation: { type: Number, default: 1 } },
  finalizedAt: { type: Date },
  results: { type: [{ _id: false, rank: Number, user: ref('User'), score: Number, solved: Number, lastAcceptedAt: Date }], default: [], select: false },
  createdBy: ref('User')
}, { timestamps: true });
competitionSchema.index({ status: 1, startAt: -1 });
competitionSchema.index({ endAt: 1, finalizedAt: 1 });
export const CLCompetition = mongoose.model('CLCompetition', competitionSchema);

const registrationSchema = new Schema({ competition: ref('CLCompetition', { required: true }), user: ref('User', { required: true }) }, { timestamps: { createdAt: 'registeredAt', updatedAt: false } });
registrationSchema.index({ competition: 1, user: 1 }, { unique: true }); // no duplicate registrations, enforced by the database
registrationSchema.index({ user: 1, registeredAt: -1 });
export const CLRegistration = mongoose.model('CLRegistration', registrationSchema);

const dailySchema = new Schema({ date: { type: String, required: true, unique: true }, problem: ref('CLProblem', { required: true }), createdBy: ref('User') }, { timestamps: true });
export const CLDailyChallenge = mongoose.model('CLDailyChallenge', dailySchema);

const submissionSchema = new Schema({
  user: ref('User', { required: true }),
  problem: ref('CLProblem', { required: true }),
  competition: ref('CLCompetition'),
  language: { type: String, required: true },
  code: { type: String, required: true, maxlength: 50000, select: false },
  codeHash: { type: String, index: true },
  verdict: { type: String, enum: [...VERDICTS, 'judging'], default: 'judging' },
  testsPassed: { type: Number, default: 0 },
  testsTotal: { type: Number, default: 0 },
  failedTest: { type: Number, default: null }, // index only; hidden test content is never stored here
  timeMs: { type: Number, default: null },
  memoryKb: { type: Number, default: null },
  message: { type: String, default: '', maxlength: 2000 },
  awarded: { type: Number, default: 0 },
  flagged: { type: Boolean, default: false }
}, { timestamps: true });
submissionSchema.index({ user: 1, createdAt: -1 });
submissionSchema.index({ user: 1, problem: 1, createdAt: -1 });
submissionSchema.index({ competition: 1, verdict: 1, user: 1, problem: 1, createdAt: 1 });
submissionSchema.index({ problem: 1, verdict: 1 });
export const CLSubmission = mongoose.model('CLSubmission', submissionSchema);

// Append-only ledger. `key` is unique: the same reward can only ever be inserted once.
const txSchema = new Schema({
  user: ref('User', { required: true }),
  key: { type: String, required: true, unique: true },
  reason: { type: String, enum: ['problem_solved', 'daily_bonus', 'streak_bonus', 'referral', 'admin_adjustment'], required: true },
  amount: { type: Number, required: true },
  problem: ref('CLProblem'),
  competition: ref('CLCompetition'),
  meta: { type: Schema.Types.Mixed },
  createdBy: ref('User')
}, { timestamps: { createdAt: true, updatedAt: false } });
txSchema.index({ user: 1, createdAt: -1 });
txSchema.index({ createdAt: 1, reason: 1, user: 1 });
export const CLPointsTransaction = mongoose.model('CLPointsTransaction', txSchema);

// Per-user totals (a cache of the ledger; admins can rebuild it from the ledger at any time).
const statsSchema = new Schema({
  user: ref('User', { required: true, unique: true }),
  totalPoints: { type: Number, default: 0 },
  referralPoints: { type: Number, default: 0 },
  solved: { type: Number, default: 0 },
  attempted: { type: Number, default: 0 },
  acceptedSubmissions: { type: Number, default: 0 },
  totalSubmissions: { type: Number, default: 0 },
  streak: { type: Number, default: 0 },
  longestStreak: { type: Number, default: 0 },
  lastStreakDate: { type: String, default: '' },
  activeDays: { type: Number, default: 0 },
  lastActiveDate: { type: String, default: '' },
  lastScoreAt: { type: Date, default: null },
  suspended: { type: Boolean, default: false }
}, { timestamps: true });
statsSchema.index({ totalPoints: -1, solved: -1, lastScoreAt: 1, user: 1 });
statsSchema.index({ suspended: 1, totalPoints: -1, solved: -1, lastScoreAt: 1, user: 1 });
statsSchema.index({ referralPoints: -1, user: 1 });
export const CLStats = mongoose.model('CLStats', statsSchema);

const solvedSchema = new Schema({ user: ref('User', { required: true }), problem: ref('CLProblem', { required: true }), firstSolvedAt: { type: Date, default: Date.now } });
solvedSchema.index({ user: 1, problem: 1 }, { unique: true });
export const CLSolved = mongoose.model('CLSolved', solvedSchema);

const userAchievementSchema = new Schema({ user: ref('User', { required: true }), key: { type: String, required: true }, earnedAt: { type: Date, default: Date.now }, meta: Schema.Types.Mixed });
userAchievementSchema.index({ user: 1, key: 1 }, { unique: true });
export const CLUserAchievement = mongoose.model('CLUserAchievement', userAchievementSchema);

const certificateSchema = new Schema({
  verificationId: { type: String, required: true, unique: true },
  competition: ref('CLCompetition', { required: true }),
  user: ref('User', { required: true }),
  holderName: { type: String, required: true, maxlength: 120 },
  kind: { type: String, enum: ['winner', 'runner_up', 'top', 'participation'], required: true },
  rank: Number,
  score: Number,
  solved: Number,
  issuedAt: { type: Date, default: Date.now },
  revokedAt: Date,
  revokedReason: { type: String, default: '' }
}, { timestamps: true });
certificateSchema.index({ competition: 1, user: 1 }, { unique: true });
certificateSchema.index({ user: 1, issuedAt: -1 });
export const CLCertificate = mongoose.model('CLCertificate', certificateSchema);

const referralSchema = new Schema({
  referrer: ref('User', { required: true }),
  referred: ref('User', { required: true, unique: true }), // a person can only ever be referred once
  code: { type: String, required: true },
  status: { type: String, enum: ['rewarded', 'rejected'], required: true },
  rejectReason: { type: String, default: '' },
  ipHash: { type: String, default: '' },
  rewardKey: { type: String, default: '' }
}, { timestamps: true });
referralSchema.index({ referrer: 1, createdAt: -1 });
referralSchema.index({ ipHash: 1, createdAt: -1 });
export const CLReferral = mongoose.model('CLReferral', referralSchema);

const profileSchema = new Schema({
  user: ref('User', { required: true, unique: true }),
  referralCode: { type: String, required: true, unique: true },
  college: { type: String, default: '', trim: true, maxlength: 100 },
  collegeKey: { type: String, default: '', index: true },
  suspended: { type: Boolean, default: false },
  suspendedReason: { type: String, default: '' },
  suspendedAt: Date
}, { timestamps: true });
export const CLProfile = mongoose.model('CLProfile', profileSchema);

const configSchema = new Schema({ key: { type: String, default: 'main', unique: true }, scoring: { type: Schema.Types.Mixed }, certificates: { type: Schema.Types.Mixed } }, { timestamps: true });
export const CLConfig = mongoose.model('CLConfig', configSchema);
