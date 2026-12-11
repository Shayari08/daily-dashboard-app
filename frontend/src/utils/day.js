// Date helpers. Days are the person's local calendar days, as YYYY-MM-DD.
import { format } from 'date-fns';

export const localDay = (date = new Date()) => format(date, 'yyyy-MM-dd');

// The API returns a DATE either as "YYYY-MM-DD", as UTC midnight (server in UTC),
// or as local midnight written in UTC (server on this machine).
export const toDay = (value) => {
  const text = String(value);
  if (text.length === 10 || text.endsWith('T00:00:00.000Z')) return text.slice(0, 10);
  return localDay(new Date(text));
};

export const fromDay = (day) => new Date(`${day}T12:00:00`);

export const longDay = (date = new Date()) => format(date, 'EEEE, d MMMM');

export const greeting = (date = new Date()) => {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};
