import { TIMEZONE } from './config.js';

// "Today" is always decided on the server, in ONE configured time zone (default Asia/Kolkata), never from
// anything the browser sends. Date keys look like "2026-10-30".
export const dateKey = (date = new Date(), timeZone = TIMEZONE) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

export const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

// calendar arithmetic on date keys (no time zone involved)
export const addDays = (key, days) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

// Start (as a real instant) of the league day / week (Monday) / month that contains `now`.
const zoned = (key, timeZone = TIMEZONE) => {
  let guess = Date.parse(`${key}T00:00:00Z`);
  for (let i = 0; i < 3; i += 1) {
    const seen = dateKey(new Date(guess), timeZone);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(guess)));
    const minute = Number(new Intl.DateTimeFormat('en-GB', { timeZone, minute: '2-digit' }).format(new Date(guess)));
    const offsetMs = ((daysBetween(key, seen) * 24 + hour) * 60 + minute) * 60_000;
    if (offsetMs === 0) break;
    guess -= offsetMs;
  }
  return new Date(guess);
};
export const startOfDay = (now = new Date(), timeZone = TIMEZONE) => zoned(dateKey(now, timeZone), timeZone);
export const startOfWeek = (now = new Date(), timeZone = TIMEZONE) => {
  const key = dateKey(now, timeZone);
  const weekday = new Date(`${key}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return zoned(addDays(key, -((weekday + 6) % 7)), timeZone);
};
export const startOfMonth = (now = new Date(), timeZone = TIMEZONE) => zoned(`${dateKey(now, timeZone).slice(0, 8)}01`, timeZone);

export const rangeFor = (period, now = new Date()) => {
  if (period === 'weekly') return { from: startOfWeek(now), to: now };
  if (period === 'monthly') return { from: startOfMonth(now), to: now };
  return null;
};
