// Code League: defaults and limits. Scoring values are only DEFAULTS: the live values are stored in the
// database (CLConfig) and edited from the admin panel; this file is what a fresh install starts with.
export const TIMEZONE = process.env.LEAGUE_TIMEZONE || 'Asia/Kolkata'; // one fixed zone for every "day"

export const DEFAULT_SCORING = Object.freeze({
  easy: 10,
  medium: 20,
  hard: 30,
  dailyBonus: 5,
  streak7Bonus: 25,
  streak30Bonus: 100,
  referralReward: 10 // referral points are kept apart from competition points
});

export const DEFAULT_CERTIFICATES = Object.freeze({ winnerCount: 3, topCount: 10, minSolvedForParticipation: 1 });

export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const COMPETITION_TYPES = ['daily', 'weekly', 'seven_day', 'monthly', 'special'];
export const COMPETITION_STORED_STATUS = ['draft', 'published', 'cancelled'];
export const VERDICTS = ['accepted', 'wrong_answer', 'compile_error', 'runtime_error', 'time_limit', 'memory_limit', 'internal_error'];

export const limits = () => ({
  maxCodeChars: 50_000,
  maxTestCases: 40,
  maxTestChars: 100_000,
  submissionsPerMinute: 6,
  samplesRunsPerMinute: 10,
  perProblemCooldownMs: 4_000,
  judgeConcurrency: Number.parseInt(process.env.LEAGUE_JUDGE_CONCURRENCY, 10) || 3,
  referralClaimMaxAccountAgeDays: 7,
  referralClaimsPerHourPerIp: 10
});
