// Badge catalogue. To add a badge later, add ONE entry here: `check` receives what the user has accomplished
// (their stats row plus optional event context) and says whether the badge is earned. Storage, "earned only once",
// display and the API all work from this list.
export const ACHIEVEMENTS = [
  { key: 'first_solve', title: 'First Solve', description: 'Solve your first problem.', icon: 'spark', check: ({ stats }) => stats.solved >= 1 },
  { key: 'solved_10', title: '10 Problems Solved', description: 'Solve 10 different problems.', icon: 'ten', check: ({ stats }) => stats.solved >= 10 },
  { key: 'solved_50', title: '50 Problems Solved', description: 'Solve 50 different problems.', icon: 'fifty', check: ({ stats }) => stats.solved >= 50 },
  { key: 'solved_100', title: '100 Problems Solved', description: 'Solve 100 different problems.', icon: 'hundred', check: ({ stats }) => stats.solved >= 100 },
  { key: 'streak_7', title: '7-Day Streak', description: 'Solve the daily challenge 7 days in a row.', icon: 'flame', check: ({ stats }) => (stats.longestStreak || 0) >= 7 },
  { key: 'streak_30', title: '30-Day Streak', description: 'Solve the daily challenge 30 days in a row.', icon: 'flame-gold', check: ({ stats }) => (stats.longestStreak || 0) >= 30 },
  { key: 'consistent_coder', title: 'Consistent Coder', description: 'Solve at least one problem on 14 different days.', icon: 'calendar', check: ({ stats }) => (stats.activeDays || 0) >= 14 },
  // awarded when a competition is finalised (see service.finalizeCompetition)
  { key: 'competition_winner', title: 'Competition Winner', description: 'Finish first in a competition.', icon: 'trophy', check: ({ event }) => event?.type === 'competition' && event.rank === 1 },
  { key: 'top_10', title: 'Top 10 Performer', description: 'Finish in the top 10 of a competition.', icon: 'medal', check: ({ event }) => event?.type === 'competition' && event.rank >= 1 && event.rank <= 10 }
];

export const achievementByKey = (key) => ACHIEVEMENTS.find((a) => a.key === key);
export const presentAchievement = ({ key, title, description, icon }, earnedAt = null) => ({ key, title, description, icon, earned: Boolean(earnedAt), earnedAt });

export const evaluateAchievements = ({ stats, event = null, owned = [] }) => {
  const have = new Set(owned);
  return ACHIEVEMENTS.filter((a) => !have.has(a.key) && a.check({ stats, event })).map((a) => a.key);
};
