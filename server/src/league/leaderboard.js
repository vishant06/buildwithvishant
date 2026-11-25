import { CLCompetition, CLPointsTransaction, CLProblem, CLProfile, CLRegistration, CLStats, CLSubmission } from './models.js';
import { competitionStandings } from './rules.js';
import { decorateUsers, getScoring } from './service.js';
import { rangeFor } from './time.js';

// Every board is built from trusted server data and ordered by the same deterministic rule:
// points (desc) -> problems solved (desc) -> who reached the score first (asc) -> user id.
const paging = (query) => ({ page: Math.max(1, Number.parseInt(query.page, 10) || 1), limit: Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20)) });
const COMPETITIVE = ['problem_solved', 'daily_bonus', 'streak_bonus', 'admin_adjustment']; // referral points never count here
const ANON = { name: 'Coder', username: '', avatar: '', college: '' };

const shape = (rows, people, offset, streaks = new Map()) =>
  rows.map((row, i) => ({ rank: offset + i + 1, ...(people.get(String(row.user)) || { user: String(row.user), ...ANON }), points: row.points, solved: row.solved, streak: streaks.get(String(row.user)) ?? row.streak ?? 0 }));
const meta = (total, p, limit) => ({ total, page: p, pages: Math.max(1, Math.ceil(total / limit)) });

export const globalBoard = async (query) => {
  const { page: p, limit } = paging(query);
  const filter = { suspended: { $ne: true }, totalPoints: { $gt: 0 } };
  const [rows, total] = await Promise.all([
    CLStats.find(filter).sort({ totalPoints: -1, solved: -1, lastScoreAt: 1, user: 1 }).skip((p - 1) * limit).limit(limit).lean(),
    CLStats.countDocuments(filter)
  ]);
  const people = await decorateUsers(rows.map((r) => r.user));
  return { items: shape(rows.map((r) => ({ user: r.user, points: r.totalPoints, solved: r.solved, streak: r.streak })), people, (p - 1) * limit), ...meta(total, p, limit) };
};

// Position of one person on the global board: 1 + everybody strictly ahead of them under the same ordering.
export const globalRank = async (stats) => {
  if (!stats || !stats.totalPoints || stats.suspended) return null;
  const { totalPoints: points, solved, lastScoreAt, user } = stats;
  const ahead = await CLStats.countDocuments({
    suspended: { $ne: true },
    $or: [
      { totalPoints: { $gt: points } },
      { totalPoints: points, solved: { $gt: solved } },
      { totalPoints: points, solved, lastScoreAt: { $lt: lastScoreAt } },
      { totalPoints: points, solved, lastScoreAt, user: { $lt: user } }
    ]
  });
  return ahead + 1;
};

export const periodBoard = async (period, query, now = new Date()) => {
  const range = rangeFor(period, now);
  const { page: p, limit } = paging(query);
  const suspended = (await CLStats.find({ suspended: true }).select('user').lean()).map((s) => s.user);
  const [out] = await CLPointsTransaction.aggregate([
    { $match: { createdAt: { $gte: range.from, $lte: range.to }, reason: { $in: COMPETITIVE }, ...(suspended.length ? { user: { $nin: suspended } } : {}) } },
    { $group: { _id: '$user', points: { $sum: '$amount' }, solved: { $sum: { $cond: [{ $eq: ['$reason', 'problem_solved'] }, 1, 0] } }, reachedAt: { $max: '$createdAt' } } },
    { $match: { points: { $gt: 0 } } },
    { $sort: { points: -1, solved: -1, reachedAt: 1, _id: 1 } },
    { $facet: { rows: [{ $skip: (p - 1) * limit }, { $limit: limit }], total: [{ $count: 'n' }] } }
  ]);
  const rows = (out?.rows || []).map((r) => ({ user: r._id, points: r.points, solved: r.solved }));
  const total = out?.total?.[0]?.n || 0;
  const [people, streaks] = await Promise.all([decorateUsers(rows.map((r) => r.user)), CLStats.find({ user: { $in: rows.map((r) => r.user) } }).lean()]);
  return { items: shape(rows, people, (p - 1) * limit, new Map(streaks.map((s) => [String(s.user), s.streak]))), ...meta(total, p, limit), range };
};

// College board: the points of everyone who entered the same (normalised) college name, added together.
export const collegeBoard = async (query) => {
  const { page: p, limit } = paging(query);
  const [out] = await CLProfile.aggregate([
    { $match: { collegeKey: { $ne: '' }, suspended: { $ne: true } } },
    { $lookup: { from: CLStats.collection.name, localField: 'user', foreignField: 'user', as: 's' } },
    { $unwind: '$s' },
    { $group: { _id: '$collegeKey', college: { $first: '$college' }, points: { $sum: '$s.totalPoints' }, solved: { $sum: '$s.solved' }, members: { $sum: 1 } } },
    { $match: { points: { $gt: 0 } } },
    { $sort: { points: -1, solved: -1, members: -1, _id: 1 } },
    { $facet: { rows: [{ $skip: (p - 1) * limit }, { $limit: limit }], total: [{ $count: 'n' }] } }
  ]);
  const total = out?.total?.[0]?.n || 0;
  return { items: (out?.rows || []).map((r, i) => ({ rank: (p - 1) * limit + i + 1, college: r.college, points: r.points, solved: r.solved, members: r.members })), ...meta(total, p, limit) };
};

export const referralBoard = async (query) => {
  const { page: p, limit } = paging(query);
  const filter = { suspended: { $ne: true }, referralPoints: { $gt: 0 } };
  const [rows, total] = await Promise.all([CLStats.find(filter).sort({ referralPoints: -1, user: 1 }).skip((p - 1) * limit).limit(limit).lean(), CLStats.countDocuments(filter)]);
  const people = await decorateUsers(rows.map((r) => r.user));
  return { items: rows.map((r, i) => ({ rank: (p - 1) * limit + i + 1, ...(people.get(String(r.user)) || ANON), points: r.referralPoints })), ...meta(total, p, limit) };
};

// Competition board: frozen results once the competition is finalised, otherwise computed live from accepted submissions.
export const competitionBoard = async (competition, query) => {
  const { page: p, limit } = paging(query);
  let rows;
  if (competition.finalizedAt) {
    const full = await CLCompetition.findById(competition._id).select('+results');
    rows = (full.results || []).map((r) => ({ user: String(r.user), score: r.score, solved: r.solved, rank: r.rank, lastAcceptedAt: r.lastAcceptedAt }));
  } else {
    const ids = competition.problems.map((e) => e.problem);
    const [regs, subs, problems, scoring] = await Promise.all([
      CLRegistration.find({ competition: competition._id }).select('user').lean(),
      CLSubmission.find({ verdict: 'accepted', problem: { $in: ids }, createdAt: { $gte: competition.startAt, $lte: competition.endAt } }).select('user problem verdict createdAt').lean(),
      CLProblem.find({ _id: { $in: ids } }).select('difficulty points').lean(),
      getScoring()
    ]);
    const suspended = new Set((await CLStats.find({ suspended: true }).select('user').lean()).map((s) => String(s.user)));
    rows = competitionStandings(competition, subs, regs.map((r) => r.user).filter((id) => !suspended.has(String(id))), scoring, new Map(problems.map((x) => [String(x._id), x])));
  }
  const slice = rows.slice((p - 1) * limit, p * limit);
  const people = await decorateUsers(slice.map((r) => r.user));
  return { items: slice.map((r) => ({ rank: r.rank, ...(people.get(String(r.user)) || ANON), points: r.score, solved: r.solved, finishedAt: r.lastAcceptedAt })), ...meta(rows.length, p, limit), final: Boolean(competition.finalizedAt) };
};
