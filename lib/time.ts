// All booking times are shown in India Standard Time (Asia/Kolkata, UTC+05:30).
// India has no daylight saving, so a fixed offset is safe and easy to explain.

export const IST_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60 * 1000;

export type CalendarDate = {
  year: number;
  /** 1 = January, 12 = December */
  month: number;
  /** 1 - 31 */
  day: number;
};

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIME_ZONE,
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const clockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function partsOf(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) result[part.type] = part.value;
  return result;
}

/** The calendar date of an instant, as seen in India. */
export function getIstDateParts(date: Date): CalendarDate {
  const p = partsOf(dateFormatter, date);
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day) };
}

/** UTC milliseconds for a calendar date at midnight. Used only for date math. */
export function calendarToUtcMs(date: CalendarDate): number {
  return Date.UTC(date.year, date.month - 1, date.day);
}

export function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** 0 = Sunday, 1 = Monday, ... 6 = Saturday */
export function weekdayOf(date: CalendarDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Converts an Indian local date and time to the correct UTC instant (ISO string). */
export function istLocalToIso(date: CalendarDate, hour: number, minute: number): string {
  const utcMs = Date.UTC(date.year, date.month - 1, date.day, hour, minute) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

function to12Hour(hour24: number, minute: string | number, second?: string | number): string {
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  const mm = String(minute).padStart(2, '0');
  if (second === undefined) return `${hour12}:${mm} ${suffix}`;
  return `${hour12}:${mm}:${String(second).padStart(2, '0')} ${suffix}`;
}

function asDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "Wed, 16 Dec 2026 at 4:00 PM IST" — used in bot confirmations. */
export function formatIstDateTime(value: string | Date): string {
  const date = asDate(value);
  if (!date) return 'the selected time';
  const p = partsOf(dateTimeFormatter, date);
  return `${p.weekday}, ${p.day} ${p.month} ${p.year} at ${to12Hour(Number(p.hour), p.minute)} IST`;
}

/** "16 Dec 2026, 4:00 PM IST" — used in the CRM table. */
export function formatIstCompact(value: string | Date): string {
  const date = asDate(value);
  if (!date) return '—';
  const p = partsOf(dateTimeFormatter, date);
  return `${p.day} ${p.month} ${p.year}, ${to12Hour(Number(p.hour), p.minute)} IST`;
}

/** "4:02:11 PM IST" — used for the "last updated" label on the CRM page. */
export function formatIstClock(value: Date): string {
  const date = asDate(value);
  if (!date) return '—';
  const p = partsOf(clockFormatter, date);
  return `${to12Hour(Number(p.hour), p.minute, p.second)} IST`;
}
