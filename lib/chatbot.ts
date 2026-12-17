// LeadLoop's rule-based chatbot brain.
//
// This file is deliberately small and readable so the flow can be explained
// and changed live. The rules run in this order:
//
//   1. Is the message asking to book / schedule / reschedule?
//        -> Stage = Booked, send a confirmation with a time and link.
//   2. Is the lead already Booked?
//        -> Stay Booked, keep the old booking, answer the new message, and
//           remind them of the booking time and link once.
//   3. Did the message share a need or a budget? (see hasNeed / hasBudget)
//        -> Stage = Engaged, ask them to book a call.
//   4. Otherwise
//        -> Keep the current stage and ask what they need + their budget.
//
// Stages only move forward: New -> Engaged -> Booked.

import type { Booking, LeadSnapshot, Stage } from './types';
import {
  addCalendarDays,
  calendarToUtcMs,
  daysInMonth,
  formatIstDateTime,
  getIstDateParts,
  istLocalToIso,
  weekdayOf,
  type CalendarDate,
} from './time';

export const DEFAULT_BOOKING_LINK = 'https://calendly.com/your-team/intro-call';

const DEFAULT_TIME = { hour: 16, minute: 0 }; // 4:00 PM IST
const ASK_NEED_AND_BUDGET = 'What do you need help with, and what budget do you have in mind?';

// ---------------------------------------------------------------------------
// 1. Intent detection
// ---------------------------------------------------------------------------

// "book", "schedule", "reserve", "reschedule", "appointment", "make a booking",
// or "set up a call / meeting / demo / visit". "booked" and "booking" as a
// plain noun do not match, so "I have a booking question" is not a new booking.
const BOOKING_INTENT_RE =
  /\b(?:book|schedule|reschedule|reserve|appointment)\b|\b(?:make|arrange|confirm|want|need|like)\s+(?:a\s+|an\s+)?booking\b|\b(?:set|fix|line)\s+up\b[^.!?\n]{0,30}\b(?:call|meeting|demo|zoom|slot|visit)\b/i;

export function isBookingRequest(text: string): boolean {
  return BOOKING_INTENT_RE.test(text);
}

// A budget needs a number with a money signal: a currency symbol/code,
// a short unit (k / thousand / lakh / crore), or a word like "budget" next
// to a number. Plain "around 3 pm" is a time, not a budget.
const CURRENCY_BUDGET_PATTERNS = [
  /(?:₹|rs\.?|inr|\$)\s*\d/i,
  /\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lacs?|crores?|cr)\b/i,
];
const BUDGET_WORD_RE =
  /\b(?:budget|price range|afford|spend)\b[^.!?\n]{0,24}\d|\b\d[\d,]*(?:\.\d+)?\s*(?:rupees|rs\.?|inr)\b/i;
const RANGE_BUDGET_RE =
  /\b(?:under|below|upto|up to|within|max(?:imum)?|around|approx(?:imately)?|less than)\s+(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lacs?|crores?|cr)?\b(?!\s*(?:am|pm|a\.m\.|p\.m\.|o'?clock|:\d))/i;

export function hasBudget(text: string): boolean {
  return (
    CURRENCY_BUDGET_PATTERNS.some((pattern) => pattern.test(text)) ||
    BUDGET_WORD_RE.test(text) ||
    RANGE_BUDGET_RE.test(text)
  );
}

// A need is either:
//   a) a concrete offering word ("CRM", "website", "2BHK", "property"), or
//   b) a need phrase ("I need", "looking for", "interested in") followed by at
//      least one concrete word. Filler like "your product" or "more info" does
//      not count, so "I'm interested in your product" stays New.
const OFFERING_RE =
  /\b(?:website|landing page|web app|mobile app|web application|mobile application|application|software|crm|chatbot|chat bot|automation|workflow|ai assistant|ai agent|lead management|real estate|property|properties|flat|apartment|villa|plot|land|1\s?bhk|2\s?bhk|3\s?bhk|4\s?bhk|office space|commercial space|booking system|e-?commerce|online store|inventory|erp|accounting|marketing|seo|branding|logo|portal|dashboard|custom software|sales software)\b/i;

const NEED_PHRASE_RE =
  /\b(?:need|needs|want|wants|require|requires|looking for|searching for|interested in|would like|i'd like|id like|planning|hoping for|keen on)\b/i;

const FILLER_WORDS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'it', 'its', 'is', 'are', 'am', 'be',
  'to', 'for', 'of', 'in', 'on', 'at', 'with', 'and', 'or', 'but', 'from', 'by', 'about', 'as',
  'if', 'so', 'then', 'than', 'too', 'very', 'just', 'some', 'any', 'something', 'anything',
  'everything', 'nothing', 'someone', 'anyone', 'your', 'you', 'yours', 'my', 'me', 'our', 'us',
  'we', 'i', 'please', 'pls', 'plz', 'hi', 'hello', 'hey', 'there', 'thanks', 'thank', 'ok',
  'okay', 'sure', 'yes', 'no', 'more', 'info', 'information', 'detail', 'details', 'know',
  'knowing', 'learn', 'learning', 'see', 'seeing', 'understand', 'hear', 'ask', 'talk', 'speak',
  'tell', 'share', 'send', 'give', 'get', 'getting', 'find', 'check', 'help', 'support',
  'assistance', 'thing', 'things', 'stuff', 'product', 'products', 'service', 'services',
  'offering', 'offerings', 'solution', 'solutions', 'company', 'team', 'price', 'prices',
  'pricing', 'cost', 'costs', 'quote', 'quotation', 'rate', 'rates', 'charges', 'fees', 'fee',
  'call', 'calling', 'email', 'mail', 'message', 'chat', 'reply', 'response', 'today',
  'tomorrow', 'tonight', 'soon', 'asap', 'now', 'later', 'next', 'week', 'weekend', 'month',
  'morning', 'afternoon', 'evening', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday',
  'saturday', 'sunday', 'before', 'after', 'when', 'can', 'could', 'would', 'should', 'will',
  'do', 'does', 'did', 'have', 'has', 'had', 'possible', 'maybe', 'really', 'actually',
  'simply', 'only', 'also', 'still', 'yet', 'first', 'need', 'needs', 'want', 'wants',
  'require', 'requires', 'looking', 'searching', 'interested', 'planning', 'hoping', 'like',
  'love', 'prefer', 'trying', 'start', 'started', 'starting', 'use', 'using', 'work',
  'working', 'works', 'way', 'ways', 'idea', 'ideas', 'question', 'questions', 'query',
  'queries',
]);

export function hasNeed(text: string): boolean {
  if (OFFERING_RE.test(text)) return true;

  const phrase = NEED_PHRASE_RE.exec(text);
  if (!phrase) return false;

  const rest = text.slice(phrase.index + phrase[0].length).toLowerCase();
  const words = rest.match(/[a-z]+/g) ?? [];
  return words.some((word) => !FILLER_WORDS.has(word));
}

// ---------------------------------------------------------------------------
// 2. Booking date, time and type (always in IST)
// ---------------------------------------------------------------------------

const MONTH_PATTERN =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const MONTH_INDEX: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function monthNumber(name: string): number {
  return MONTH_INDEX[name.toLowerCase()] ?? 0;
}

/** Returns a valid, not-yet-past calendar date, or null if the date is invalid. */
function explicitDate(day: number, month: number, yearText: string | undefined, today: CalendarDate): CalendarDate | null {
  if (!month || day < 1) return null;
  let year = yearText ? Number(yearText) : today.year;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  if (day > daysInMonth(year, month)) return null;

  let date: CalendarDate = { year, month, day };
  // If that date already passed this year, use next year (e.g. "5 Jan" in December).
  if (calendarToUtcMs(date) < calendarToUtcMs(today)) {
    year += 1;
    if (day > daysInMonth(year, month)) return null;
    date = { year, month, day };
  }
  return date;
}

/** Picks the calendar date the lead asked for. Default: tomorrow. */
function parseBookingDate(text: string, now: Date): CalendarDate {
  const lower = text.toLowerCase();
  const today = getIstDateParts(now);

  const dayMonth = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_PATTERN}\\b(?:,?\\s*(\\d{4}))?`, 'i').exec(lower);
  if (dayMonth) {
    const date = explicitDate(Number(dayMonth[1]), monthNumber(dayMonth[2]), dayMonth[3], today);
    if (date) return date;
  }

  const monthDay = new RegExp(`\\b${MONTH_PATTERN}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`, 'i').exec(lower);
  if (monthDay) {
    const date = explicitDate(Number(monthDay[2]), monthNumber(monthDay[1]), monthDay[3], today);
    if (date) return date;
  }

  if (/\bday\s+after\s+tomorrow\b/.test(lower)) return addCalendarDays(today, 2);
  if (/\btomorrow\b/.test(lower)) return addCalendarDays(today, 1);
  if (/\b(?:today|tonight)\b/.test(lower)) return today;

  const weekdayMatch = /\b(?:(?:next|this|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.exec(lower);
  if (weekdayMatch) {
    const target = WEEKDAY_NAMES.indexOf(weekdayMatch[1]);
    const delta = (target - weekdayOf(today) + 7) % 7 || 7; // same weekday means next week
    return addCalendarDays(today, delta);
  }

  return addCalendarDays(today, 1);
}

/** Picks the time the lead asked for. Default: 4:00 PM. */
function parseBookingTime(text: string): { hour: number; minute: number } {
  const lower = text.toLowerCase();

  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/.exec(lower);
  if (ampm) {
    const rawHour = Number(ampm[1]);
    const minute = ampm[2] ? Number(ampm[2]) : 0;
    if (rawHour >= 1 && rawHour <= 12 && minute <= 59) {
      const hour = (rawHour % 12) + (ampm[3].startsWith('p') ? 12 : 0);
      return { hour, minute };
    }
  }

  const colon = /\b(\d{1,2}):(\d{2})\b/.exec(lower);
  if (colon) {
    const rawHour = Number(colon[1]);
    const minute = Number(colon[2]);
    if (rawHour <= 23 && minute <= 59) {
      // "at 4:30" (business hours) reads as 4:30 PM; "16:30" stays 24-hour.
      const hour = rawHour >= 1 && rawHour <= 7 ? rawHour + 12 : rawHour;
      return { hour, minute };
    }
  }

  const atHour = /\bat\s+(\d{1,2})\b/.exec(lower);
  if (atHour) {
    const rawHour = Number(atHour[1]);
    if (rawHour >= 0 && rawHour <= 23) {
      const hour = rawHour >= 1 && rawHour <= 7 ? rawHour + 12 : rawHour;
      return { hour, minute: 0 };
    }
  }

  if (/\b(?:tonight|evening)\b/.test(lower)) return { hour: 19, minute: 0 };
  if (/\bafternoon\b/.test(lower)) return { hour: 15, minute: 0 };
  if (/\bmorning\b/.test(lower)) return { hour: 11, minute: 0 };

  return { ...DEFAULT_TIME };
}

function detectBookingKind(text: string): string {
  if (/\bzoom\b/i.test(text)) return 'Zoom call';
  if (/\bgoogle\s+meet\b/i.test(text)) return 'Google Meet call';
  if (/\bsite\s+visit\b|\bvisit\b/i.test(text)) return 'Site visit';
  if (/\bdemo\b/i.test(text)) return 'Product demo';
  return 'Call';
}

export type ParsedBooking = {
  /** ISO timestamp in UTC */
  time: string;
  /** e.g. "Wed, 16 Dec 2026 at 4:00 PM IST" */
  timeText: string;
  /** e.g. "Zoom call" */
  kind: string;
};

export function parseBookingRequest(text: string, now: Date = new Date()): ParsedBooking {
  const date = parseBookingDate(text, now);
  const time = parseBookingTime(text);
  let iso = istLocalToIso(date, time.hour, time.minute);

  // A time that is already past ("today at 9 am" at 3 pm) moves to the next day.
  if (new Date(iso).getTime() <= now.getTime() + 60_000) {
    iso = new Date(new Date(iso).getTime() + 86_400_000).toISOString();
  }

  return { time: iso, timeText: formatIstDateTime(iso), kind: detectBookingKind(text) };
}

// ---------------------------------------------------------------------------
// 3. The decision: next stage + reply + booking to save
// ---------------------------------------------------------------------------

export type BotIntent = 'booking' | 'rebooked' | 'booked_followup' | 'engaged' | 'qualify';

export type BotDecision = {
  stage: Stage;
  reply: string;
  /** The booking that should be saved on the lead (null when not booked). */
  booking: Booking | null;
  intent: BotIntent;
};

export type DecideInput = {
  message: string;
  existing: LeadSnapshot | null;
  name: string | null;
  bookingLink: string;
  now?: Date;
};

function bookingNoun(kind: string): string {
  if (kind === 'Call') return 'call';
  if (kind === 'Site visit') return 'site visit';
  if (kind === 'Product demo') return 'product demo';
  return kind; // Zoom call, Google Meet call
}

function firstName(name: string | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}'.-]/gu, '') ?? '';
  return first.slice(0, 30);
}

function existingBookingOf(existing: LeadSnapshot | null): Booking | null {
  if (existing?.bookingTime && existing.bookingLink && existing.bookingDetails) {
    return { time: existing.bookingTime, link: existing.bookingLink, details: existing.bookingDetails };
  }
  return null;
}

export function decideReply({ message, existing, name, bookingLink, now = new Date() }: DecideInput): BotDecision {
  const text = message.trim();
  const currentStage: Stage = existing?.stage ?? 'New';

  // Rule 1: the lead asks to book. A first message can do this too.
  if (isBookingRequest(text)) {
    const parsed = parseBookingRequest(text, now);
    const booking: Booking = {
      time: parsed.time,
      link: bookingLink,
      details: `${parsed.kind} — ${parsed.timeText}`,
    };

    if (currentStage === 'Booked') {
      return {
        stage: 'Booked',
        booking,
        intent: 'rebooked',
        reply:
          `Done! Your booking is updated.\n` +
          `New details: ${booking.details}\n` +
          `Here is your link: ${booking.link}\n` +
          `Reply here if you need another time.`,
      };
    }

    return {
      stage: 'Booked',
      booking,
      intent: 'booking',
      reply:
        `Done! Your ${bookingNoun(parsed.kind)} is booked for ${parsed.timeText}.\n` +
        `Here is your link: ${booking.link}\n` +
        `Reply here if you need a different time.`,
    };
  }

  // Rule 2: already booked and not asking for a new booking. Keep the old
  // booking and stay in Booked. Reply to the new message, then remind them of
  // the booking once.
  if (currentStage === 'Booked') {
    const booking = existingBookingOf(existing);
    const budgetShared = hasBudget(text);
    const needShared = hasNeed(text) || budgetShared;

    if (needShared) {
      if (booking) {
        return {
          stage: 'Booked',
          booking,
          intent: 'booked_followup',
          reply:
            `Thanks for the update. I've noted that for your team.\n` +
            `Your booking is still: ${booking.details}.\n` +
            `Here is your link: ${booking.link}\n` +
            `Let me know if you need anything else for it.`,
        };
      }
      return {
        stage: 'Booked',
        booking: null,
        intent: 'booked_followup',
        reply:
          `Thanks for the update. I've noted that for your team.\n` +
          `Your booking is still confirmed. Reply with a day and time if you need to change it.`,
      };
    }

    if (booking) {
      return {
        stage: 'Booked',
        booking,
        intent: 'booked_followup',
        reply:
          `Hi! Thanks for your message.\n` +
          `Your booking is still: ${booking.details}.\n` +
          `Here is your link: ${booking.link}\n` +
          `Is there anything you'd like us to prepare before then?`,
      };
    }
    return {
      stage: 'Booked',
      booking: null,
      intent: 'booked_followup',
      reply:
        `Hi! Thanks for your message. Your booking is still confirmed. ` +
        `Reply with a day and time if you need to change it.`,
    };
  }

  // Rule 3: the lead shared a need or a budget -> Engaged.
  const budgetShared = hasBudget(text);
  const needShared = hasNeed(text) || budgetShared;

  if (needShared) {
    if (currentStage === 'Engaged') {
      return {
        stage: 'Engaged',
        booking: null,
        intent: 'engaged',
        reply:
          'Thanks for sharing more. The next step is a quick call so we can walk you through the options. ' +
          'Would you like to book a call? Tell me a day and time that works.',
      };
    }
    const opener = budgetShared ? 'Great, we have options in that range.' : 'Great, thanks for sharing that.';
    return {
      stage: 'Engaged',
      booking: null,
      intent: 'engaged',
      reply: `${opener} Would you like to book a quick call with our team? Tell me a day and time that works.`,
    };
  }

  // Rule 4: no booking, need or budget yet. Keep the stage and ask a useful question.
  if (currentStage === 'Engaged') {
    return {
      stage: 'Engaged',
      booking: null,
      intent: 'engaged',
      reply:
        'Thanks for the update. The next step is a quick call so we can walk you through the options. ' +
        'Would you like to book a call? A day and time is all I need.',
    };
  }

  if (existing) {
    return {
      stage: 'New',
      booking: null,
      intent: 'qualify',
      reply: `Thanks for your message. ${ASK_NEED_AND_BUDGET}`,
    };
  }

  const who = firstName(name);
  return {
    stage: 'New',
    booking: null,
    intent: 'qualify',
    reply: `${who ? `Hi ${who}` : 'Hi'}! Thanks for messaging The Why Company. ${ASK_NEED_AND_BUDGET}`,
  };
}
