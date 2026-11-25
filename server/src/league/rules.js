import { DEFAULT_SCORING } from './config.js';
import { addDays } from './time.js';

// ---- competition status: derived from the dates, never typed in --------------------------------------------
export const effectiveStatus = (competition, now = new Date()) => {
  if (competition.status === 'draft') return 'draft';
  if (competition.status === 'cancelled') return 'cancelled';
  const t = now.getTime();
  if (t >= new Date(competition.endAt).getTime()) return 'completed';
  if (t >= new Date(competition.startAt).getTime()) return 'live';
  const opens = competition.registrationStartAt ? new Date(competition.registrationStartAt).getTime() : 0;
  const closes = new Date(competition.registrationDeadline).getTime();
  return t >= opens && t <= closes ? 'registration_open' : 'upcoming';
};

// Can this person register right now? Every rule is checked on the server, at the moment of the request.
export const registrationCheck = (competition, { now = new Date(), registered = false, participants = 0 } = {}) => {
  const status = effectiveStatus(competition, now);
  if (status === 'draft' || status === 'cancelled') return { ok: false, code: 'unavailable', message: 'This competition is not available.' };
  if (registered) return { ok: false, code: 'already_registered', message: 'You are already registered.' };
  if (status === 'completed') return { ok: false, code: 'ended', message: 'This competition has ended.' };
  if (now.getTime() > new Date(competition.registrationDeadline).getTime()) return { ok: false, code: 'deadline_passed', message: 'The registration deadline has passed.' };
  if (status === 'upcoming') return { ok: false, code: 'not_open', message: 'Registration has not opened yet.' };
  if (competition.maxParticipants && participants >= competition.maxParticipants) return { ok: false, code: 'full', message: 'This competition is full.' };
  return { ok: true, status };
};

export const problemPoints = (problem, scoring = DEFAULT_SCORING, competitionEntry = null) => {
  if (competitionEntry && Number.isFinite(competitionEntry.points) && competitionEntry.points !== null) return competitionEntry.points;
  if (Number.isFinite(problem.points) && problem.points !== null) return problem.points;
  return scoring[problem.difficulty] ?? DEFAULT_SCORING[problem.difficulty] ?? 0;
};

// ---- daily streak ------------------------------------------------------------------------------------------
// The streak only moves when today's daily challenge is solved ON its own day.
export const advanceStreak = ({ lastStreakDate = '', streak = 0, longestStreak = 0 }, today) => {
  if (lastStreakDate === today) return { streak, longestStreak, lastStreakDate, changed: false };
  const next = lastStreakDate === addDays(today, -1) ? streak + 1 : 1;
  return { streak: next, longestStreak: Math.max(longestStreak, next), lastStreakDate: today, changed: true };
};

// A bonus is paid every time the count reaches a multiple of 7 (7, 14, 21...); 30 gets its own.
export const streakBonuses = (streak, scoring = DEFAULT_SCORING) => {
  const out = [];
  if (streak > 0 && streak % 7 === 0) out.push({ key: `streak7:${streak}`, amount: scoring.streak7Bonus, label: `${streak}-day streak` });
  if (streak > 0 && streak % 30 === 0) out.push({ key: `streak30:${streak}`, amount: scoring.streak30Bonus, label: `${streak}-day streak` });
  return out.filter((bonus) => bonus.amount > 0);
};

// ---- ranking -----------------------------------------------------------------------------------------------
// ONE deterministic rule for every board: points desc, solved desc, earlier achievement first, then user id.
export const compareStanding = (a, b) =>
  b.points - a.points ||
  b.solved - a.solved ||
  (new Date(a.reachedAt || 8.64e15).getTime() - new Date(b.reachedAt || 8.64e15).getTime()) ||
  String(a.user).localeCompare(String(b.user));

// Competition standings (ICPC-style): score desc, solved desc, time of the LAST counted solve (earlier wins), id.
export const compareCompetition = (a, b) =>
  b.score - a.score || b.solved - a.solved || new Date(a.lastAcceptedAt || 8.64e15).getTime() - new Date(b.lastAcceptedAt || 8.64e15).getTime() || String(a.user).localeCompare(String(b.user));

export const rankRows = (rows, comparator) => [...rows].sort(comparator).map((row, index) => ({ ...row, rank: index + 1 }));

// Standings from ACCEPTED submissions made inside the window, for the competition's own problems, by registered
// users. Only each person's FIRST accepted submission per problem counts.
export const competitionStandings = (competition, submissions, registeredIds, scoring = DEFAULT_SCORING, problemsById = new Map()) => {
  const start = new Date(competition.startAt).getTime();
  const end = new Date(competition.endAt).getTime();
  const entries = new Map((competition.problems || []).map((entry) => [String(entry.problem), entry]));
  const registered = new Set(registeredIds.map(String));
  const first = new Map();
  for (const submission of [...submissions].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))) {
    const at = new Date(submission.createdAt).getTime();
    if (submission.verdict !== 'accepted' || at < start || at > end) continue;
    const problemId = String(submission.problem);
    if (!entries.has(problemId) || !registered.has(String(submission.user))) continue;
    const key = `${submission.user}:${problemId}`;
    if (!first.has(key)) first.set(key, submission);
  }
  const byUser = new Map();
  for (const [key, submission] of first) {
    const problemId = key.split(':')[1];
    const entry = entries.get(problemId);
    const problem = problemsById.get(problemId) || { difficulty: 'easy' };
    const row = byUser.get(String(submission.user)) || { user: String(submission.user), score: 0, solved: 0, lastAcceptedAt: null };
    row.score += problemPoints(problem, scoring, entry);
    row.solved += 1;
    if (!row.lastAcceptedAt || new Date(submission.createdAt) > new Date(row.lastAcceptedAt)) row.lastAcceptedAt = submission.createdAt;
    byUser.set(row.user, row);
  }
  return rankRows([...byUser.values()], compareCompetition);
};
