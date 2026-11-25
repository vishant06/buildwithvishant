import { createHash, randomBytes } from 'node:crypto';
import User from '../models/User.js';
import { CLCertificate, CLCompetition, CLConfig, CLDailyChallenge, CLPointsTransaction, CLProblem, CLProfile, CLReferral, CLRegistration, CLSolved, CLStats, CLSubmission, CLUserAchievement } from './models.js';
import { evaluateAchievements } from './achievements.js';
import { DEFAULT_CERTIFICATES, DEFAULT_SCORING, limits } from './config.js';
import { advanceStreak, competitionStandings, problemPoints, streakBonuses } from './rules.js';
import { dateKey } from './time.js';

// All state changes that touch points, streaks, badges, certificates and referrals live here, so there is exactly
// one place to audit. The rule everywhere: INSERT A UNIQUE KEY FIRST, and only the request that wins the insert
// may change a total. A retry, a double click or two parallel requests therefore cannot pay twice.

const isDuplicate = (error) => error?.code === 11000;
const unique = async (Model, doc) => {
  try {
    return await Model.create(doc);
  } catch (error) {
    if (isDuplicate(error)) return null;
    throw error;
  }
};

// ---- configuration (editable by admins) ----------------------------------------------------------------------
export const getConfig = async () => {
  const row = await CLConfig.findOne({ key: 'main' });
  return { scoring: { ...DEFAULT_SCORING, ...(row?.scoring || {}) }, certificates: { ...DEFAULT_CERTIFICATES, ...(row?.certificates || {}) } };
};
export const getScoring = async () => (await getConfig()).scoring;

// ---- profile / stats ----------------------------------------------------------------------------------------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const makeReferralCode = () => Array.from(randomBytes(8), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

export const ensureProfile = async (user) => {
  const found = await CLProfile.findOne({ user: user._id });
  if (found) return found;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const created = await unique(CLProfile, { user: user._id, referralCode: makeReferralCode() });
    if (created) return created;
    const raced = await CLProfile.findOne({ user: user._id });
    if (raced) return raced;
  }
  throw new Error('Could not create a Code League profile.');
};

export const ensureStats = async (userId) => {
  const found = await CLStats.findOne({ user: userId });
  if (found) return found;
  return (await unique(CLStats, { user: userId })) || (await CLStats.findOne({ user: userId }));
};

export const collegeKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---- points -------------------------------------------------------------------------------------------------
// Inserts the ledger row, and only if that insert is new adds to the totals. Returns the amount actually paid.
export const grant = async ({ user, key, reason, amount, problem = null, competition = null, meta = null, createdBy = null, now = new Date() }) => {
  if (!amount) return 0;
  const tx = await unique(CLPointsTransaction, { user, key, reason, amount, problem, competition, meta, createdBy, createdAt: now });
  if (!tx) return 0;
  const inc = reason === 'referral' ? { referralPoints: amount } : { totalPoints: amount };
  await ensureStats(user);
  await CLStats.updateOne({ user }, { $inc: inc, ...(reason === 'referral' ? {} : { $set: { lastScoreAt: now } }) });
  return amount;
};

// Called when the judge says ACCEPTED. Safe to call any number of times for the same person and problem.
export const awardAcceptance = async ({ user, problem, competition = null, now = new Date() }) => {
  const scoring = await getScoring();
  const today = dateKey(now);
  const result = { points: 0, bonuses: [], streak: null, badges: [], firstSolve: false };
  await ensureStats(user._id);

  // 1) the problem itself: once per person, ever
  const solved = await unique(CLSolved, { user: user._id, problem: problem._id, firstSolvedAt: now });
  if (solved) {
    result.firstSolve = true;
    const entry = competition?.problems?.find((p) => String(p.problem) === String(problem._id)) || null;
    result.points = await grant({ user: user._id, key: `solve:${user._id}:${problem._id}`, reason: 'problem_solved', amount: problemPoints(problem, scoring, entry), problem: problem._id, competition: competition?._id || null, now });
    const stats = await CLStats.findOne({ user: user._id });
    await CLStats.updateOne({ user: user._id }, { $inc: { solved: 1 } });
    if (stats.lastActiveDate !== today) await CLStats.updateOne({ user: user._id, lastActiveDate: { $ne: today } }, { $inc: { activeDays: 1 }, $set: { lastActiveDate: today } });
  }

  // 2) the daily challenge: only today's problem, only on its own day, once per day
  const daily = await CLDailyChallenge.findOne({ date: today });
  if (daily && String(daily.problem) === String(problem._id)) {
    const stats = await CLStats.findOne({ user: user._id });
    const next = advanceStreak(stats, today);
    if (next.changed) {
      // the conditional update means only ONE of several parallel requests can move the streak
      const moved = await CLStats.updateOne({ user: user._id, lastStreakDate: { $ne: today } }, { $set: { streak: next.streak, longestStreak: next.longestStreak, lastStreakDate: today } });
      if (moved.modifiedCount) {
        result.streak = next.streak;
        const paid = await grant({ user: user._id, key: `daily:${user._id}:${today}`, reason: 'daily_bonus', amount: scoring.dailyBonus, problem: problem._id, now });
        if (paid) result.bonuses.push({ label: 'Daily challenge bonus', amount: paid });
        for (const bonus of streakBonuses(next.streak, scoring)) {
          const amount = await grant({ user: user._id, key: `${bonus.key}:${user._id}`, reason: 'streak_bonus', amount: bonus.amount, now });
          if (amount) result.bonuses.push({ label: bonus.label, amount });
        }
        result.points += result.bonuses.reduce((sum, b) => sum + b.amount, 0);
      }
    }
  }

  result.badges = await grantAchievements(user._id, { now });
  return result;
};

export const grantAchievements = async (userId, { event = null, now = new Date() } = {}) => {
  const stats = (await CLStats.findOne({ user: userId })) || {};
  const owned = (await CLUserAchievement.find({ user: userId })).map((row) => row.key);
  const earned = [];
  for (const key of evaluateAchievements({ stats, event, owned })) {
    if (await unique(CLUserAchievement, { user: userId, key, earnedAt: now, meta: event ? { competition: String(event.competition || ''), rank: event.rank } : undefined })) earned.push(key);
  }
  return earned;
};

// Rebuilds the cached totals from the ledger (the ledger is the truth). Admin tool.
export const recalculateStats = async (userId) => {
  const txs = await CLPointsTransaction.find({ user: userId });
  const total = txs.filter((t) => t.reason !== 'referral').reduce((sum, t) => sum + t.amount, 0);
  const referral = txs.filter((t) => t.reason === 'referral').reduce((sum, t) => sum + t.amount, 0);
  const solved = await CLSolved.countDocuments({ user: userId });
  const [totalSubmissions, acceptedSubmissions] = await Promise.all([CLSubmission.countDocuments({ user: userId }), CLSubmission.countDocuments({ user: userId, verdict: 'accepted' })]);
  const last = [...txs].filter((t) => t.reason !== 'referral').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  await ensureStats(userId);
  await CLStats.updateOne({ user: userId }, { $set: { totalPoints: total, referralPoints: referral, solved, totalSubmissions, acceptedSubmissions, lastScoreAt: last?.createdAt || null } });
  return CLStats.findOne({ user: userId });
};

// ---- people -------------------------------------------------------------------------------------------------
// Public identity of a participant. Never includes email or anything private.
export const decorateUsers = async (ids) => {
  const list = [...new Set(ids.map(String))];
  if (!list.length) return new Map();
  const [users, profiles] = await Promise.all([User.find({ _id: { $in: list } }).select('name username avatar'), CLProfile.find({ user: { $in: list } })]);
  const college = new Map(profiles.map((p) => [String(p.user), p.college || '']));
  return new Map(users.map((u) => [String(u._id), { user: String(u._id), name: u.name || u.username || 'Coder', username: u.username || '', avatar: u.avatar?.url || '', college: college.get(String(u._id)) || '' }]));
};

// ---- competitions: finishing, results, certificates -----------------------------------------------------------
export const newVerificationId = () => {
  const raw = Array.from(randomBytes(12), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `BWV-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
};

export const certificateKind = (rank, solved, rules) => {
  if (rank === 1) return 'winner';
  if (rank && rank <= rules.winnerCount) return 'runner_up';
  if (rank && rank <= rules.topCount) return 'top';
  return solved >= rules.minSolvedForParticipation ? 'participation' : null;
};

export const issueCertificate = async ({ competition, userId, kind, rank, score, solved, holderName, now = new Date() }) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await CLCertificate.create({ verificationId: newVerificationId(), competition: competition._id, user: userId, holderName, kind, rank, score, solved, issuedAt: now });
    } catch (error) {
      if (!isDuplicate(error)) throw error;
      const existing = await CLCertificate.findOne({ competition: competition._id, user: userId });
      if (existing) return existing; // (competition, user) is unique: one certificate each
    }
  }
  return null;
};

// Ends a competition: freezes the results, awards winner / top-10 badges, issues certificates. Runs once.
export const finalizeCompetition = async (competitionId, { now = new Date(), force = false } = {}) => {
  const competition = await CLCompetition.findById(competitionId);
  if (!competition) return { ok: false, message: 'Competition not found.' };
  if (competition.status !== 'published') return { ok: false, message: 'Only a published competition can be finalised.' };
  if (!force && now.getTime() < new Date(competition.endAt).getTime()) return { ok: false, message: 'The competition has not ended yet.' };
  if (competition.finalizedAt && !force) return { ok: false, message: 'Already finalised.' };

  const ids = competition.problems.map((p) => p.problem);
  const [config, regs, subs, problems] = await Promise.all([getConfig(), CLRegistration.find({ competition: competition._id }), CLSubmission.find({ verdict: 'accepted', problem: { $in: ids } }), CLProblem.find({ _id: { $in: ids } })]);
  const rows = competitionStandings(competition, subs, regs.map((r) => r.user), config.scoring, new Map(problems.map((p) => [String(p._id), p])));

  if (!force) {
    // claim the finalisation atomically: only one caller gets to issue certificates
    const claimed = await CLCompetition.updateOne({ _id: competition._id, finalizedAt: { $in: [null, undefined] } }, { $set: { finalizedAt: now } });
    if (!claimed.modifiedCount) return { ok: false, message: 'Already finalised.' };
  } else {
    await CLCompetition.updateOne({ _id: competition._id }, { $set: { finalizedAt: now } });
  }
  await CLCompetition.updateOne({ _id: competition._id }, { $set: { results: rows.map((r) => ({ rank: r.rank, user: r.user, score: r.score, solved: r.solved, lastAcceptedAt: r.lastAcceptedAt })) } });

  const rules = { ...config.certificates, ...(competition.certificates || {}) };
  const people = await decorateUsers(regs.map((r) => r.user));
  const ranked = new Map(rows.map((r) => [r.user, r]));
  let issued = 0;
  for (const reg of regs) {
    const row = ranked.get(String(reg.user));
    const kind = certificateKind(row?.rank, row?.solved || 0, rules);
    if (row) await grantAchievements(reg.user, { event: { type: 'competition', rank: row.rank, competition: competition._id }, now });
    if (!kind) continue;
    if (await issueCertificate({ competition, userId: reg.user, kind, rank: row?.rank, score: row?.score || 0, solved: row?.solved || 0, holderName: people.get(String(reg.user))?.name || 'Participant', now })) issued += 1;
  }
  return { ok: true, ranked: rows.length, participants: regs.length, certificates: issued };
};

// ---- referrals ---------------------------------------------------------------------------------------------------
export const hashIp = (ip) => createHash('sha256').update(`${process.env.JWT_SECRET || 'league'}:${ip || ''}`).digest('hex').slice(0, 24);

// Rewards the referrer only after the NEW person has verified their email, and never twice for the same person.
export const claimReferral = async ({ user, code, ip, now = new Date() }) => {
  const fail = (status, message, reason) => ({ ok: false, status, message, reason });
  const cfg = limits();
  if (!user.isEmailVerified) return fail(403, 'Verify your email address first, then your friend will be rewarded.', 'unverified');
  const ageDays = (now.getTime() - new Date(user.createdAt || now).getTime()) / 86_400_000;
  if (ageDays > cfg.referralClaimMaxAccountAgeDays) return fail(400, 'Referral codes can only be used by new accounts.', 'account_too_old');
  const mine = await CLProfile.findOne({ user: user._id });
  if (mine?.suspended) return fail(403, 'This account cannot use referrals.', 'suspended');

  const normalized = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,16}$/.test(normalized)) return fail(400, 'That referral code is not valid.', 'invalid');
  const owner = await CLProfile.findOne({ referralCode: normalized });
  if (!owner) return fail(404, 'That referral code is not valid.', 'invalid');
  if (String(owner.user) === String(user._id)) return fail(400, 'You cannot use your own referral code.', 'self');
  if (owner.suspended) return fail(400, 'That referral code is not valid.', 'invalid');
  if (await CLReferral.findOne({ referred: user._id })) return fail(409, 'You have already used a referral code.', 'duplicate');

  const ipHash = hashIp(ip);
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const sameIp = await CLReferral.countDocuments({ ipHash, createdAt: { $gte: dayAgo } });
  const referrerToday = await CLReferral.countDocuments({ referrer: owner.user, status: 'rewarded', createdAt: { $gte: dayAgo } });
  const suspicious = sameIp >= 3 || referrerToday >= 20;
  const record = await unique(CLReferral, { referrer: owner.user, referred: user._id, code: normalized, status: suspicious ? 'rejected' : 'rewarded', rejectReason: suspicious ? (sameIp >= 3 ? 'same_ip' : 'daily_cap') : '', ipHash, createdAt: now });
  if (!record) return fail(409, 'You have already used a referral code.', 'duplicate');
  if (suspicious) return { ok: true, rewarded: false, message: 'Thanks! Your referral is under review.' };

  const { scoring } = await getConfig();
  const key = `referral:${user._id}`;
  const paid = await grant({ user: owner.user, key, reason: 'referral', amount: scoring.referralReward, meta: { referred: String(user._id) }, now });
  await CLReferral.updateOne({ _id: record._id }, { $set: { rewardKey: key } });
  return { ok: true, rewarded: paid > 0, message: 'Referral applied. Welcome to Code League!' };
};
