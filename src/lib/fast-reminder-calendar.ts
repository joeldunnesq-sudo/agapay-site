import { addDaysToIso, liturgicalFeastsForYear } from '../liturgical-calendar.js';
import { parishCalendarDate } from './fund-report-period.js';
import { zonedTimeToUtc } from './sacrament-availability.js';

export const FAST_NAMES = {
  'clean-monday': 'Great Lent',
  'apostles-fast-start': 'The Apostles’ Fast',
  'dormition-fast-begins': 'The Dormition Fast',
  'nativity-fast-begins': 'The Nativity Fast',
} as const;

export type FastId = keyof typeof FAST_NAMES;
export const FAST_IDS = Object.keys(FAST_NAMES) as FastId[];
export const FAST_NOTIFICATION_BODY = 'See this week’s services and how our parish is giving alms during the fast.';
export const FAST_REPORT_WINDOW = 7 * 86_400_000;

export function fastReminderOccurrence(fastId: FastId, calendar: string, timezone: string, hour: number, now: number) {
  const year = Number(parishCalendarDate(now, timezone).slice(0, 4));
  for (const civilYear of [year, year + 1, year + 2]) {
    const dates = liturgicalFeastsForYear(civilYear, calendar);
    const start = dates.find(({ id }) => id === fastId);
    if (!start) continue;
    if (fastId === 'apostles-fast-start') {
      const feast = dates.find(({ id }) => id === 'apostles-peter-paul');
      if (feast && start.date >= feast.date) continue;
    }
    const evening = addDaysToIso(start.date, -1);
    const scheduledAt = zonedTimeToUtc(evening, String(hour).padStart(2, '0') + ':00', timezone).getTime();
    const sendUntil = zonedTimeToUtc(start.date, '00:00', timezone).getTime();
    if (now < sendUntil) return { fastDate: start.date, scheduledAt, sendUntil };
  }
  return null;
}
