import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decideReply,
  hasBudget,
  hasNeed,
  isBookingRequest,
  parseBookingRequest,
} from '../lib/chatbot';
import type { LeadSnapshot } from '../lib/types';

// Tuesday, 15 December 2026, 3:10 PM IST.
const NOW = new Date('2026-12-15T09:40:00.000Z');
const LINK = 'https://calendly.com/leadloop-test/intro-call';

function existing(overrides: Partial<LeadSnapshot> = {}): LeadSnapshot {
  return {
    stage: 'New',
    bookingTime: null,
    bookingLink: null,
    bookingDetails: null,
    messageCount: 1,
    ...overrides,
  };
}

test('first "Hi" creates a New stage and asks for need + budget', () => {
  const decision = decideReply({ message: 'Hi', existing: null, name: null, bookingLink: LINK, now: NOW });
  assert.equal(decision.stage, 'New');
  assert.equal(decision.intent, 'qualify');
  assert.match(decision.reply, /What do you need help with/);
  assert.match(decision.reply, /budget/);
  assert.equal(decision.booking, null);
});

test('uses the lead first name in the first greeting', () => {
  const decision = decideReply({ message: 'Hi', existing: null, name: 'Asha Verma', bookingLink: LINK, now: NOW });
  assert.match(decision.reply, /^Hi Asha! Thanks for messaging The Why Company\./);
});

test('"interested in your product" is not a need yet and stays New', () => {
  const first = decideReply({
    message: 'Hiii, I am interested in your product',
    existing: null,
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(first.stage, 'New');
  assert.equal(first.intent, 'qualify');

  const second = decideReply({
    message: 'I want to know more about your product',
    existing: existing({ stage: 'New', messageCount: 1 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(second.stage, 'New');
  assert.match(second.reply, /budget/);
});

test('sharing a need or budget moves New -> Engaged and asks to book', () => {
  const fromLead = decideReply({
    message: 'Looking for something under 50k for my office',
    existing: existing({ stage: 'New', messageCount: 1 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(fromLead.stage, 'Engaged');
  assert.equal(fromLead.intent, 'engaged');
  assert.equal(fromLead.booking, null);
  assert.match(fromLead.reply, /options in that range/);
  assert.match(fromLead.reply, /Would you like to book/);

  const direct = decideReply({
    message: 'I need a website for my bakery',
    existing: existing({ stage: 'New', messageCount: 1 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(direct.stage, 'Engaged');
  assert.match(direct.reply, /thanks for sharing that/);

  const answerWithoutNeedPhrase = decideReply({
    message: 'A CRM for my sales team',
    existing: existing({ stage: 'New', messageCount: 1 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(answerWithoutNeedPhrase.stage, 'Engaged');
});

test('Engaged never moves back to New on a greeting', () => {
  const decision = decideReply({
    message: 'Hi',
    existing: existing({ stage: 'Engaged', messageCount: 3 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Engaged');
  assert.match(decision.reply, /Would you like to book a call/);
});

test('"Yes, book a Zoom call for me tomorrow" moves Engaged -> Booked with a real confirmation', () => {
  const decision = decideReply({
    message: 'Yes, book a Zoom call for me tomorrow',
    existing: existing({ stage: 'Engaged', messageCount: 3 }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });

  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'booking');
  assert.ok(decision.booking);
  assert.equal(decision.booking.time, '2026-12-16T10:30:00.000Z'); // 16 Dec, 4:00 PM IST
  assert.equal(decision.booking.link, LINK);
  assert.equal(decision.booking.details, 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST');
  assert.match(decision.reply, /^Done! Your Zoom call is booked for Wed, 16 Dec 2026 at 4:00 PM IST\./);
  assert.ok(decision.reply.includes(LINK));
});

test('a first message can book directly from New', () => {
  const decision = decideReply({
    message: 'Book the product for me',
    existing: null,
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'booking');
  assert.equal(decision.booking?.details, 'Call — Wed, 16 Dec 2026 at 4:00 PM IST');
  assert.match(decision.reply, /^Done! Your call is booked/);
});

test('contact after booking keeps Booked and keeps the saved booking', () => {
  const booking = {
    stage: 'Booked' as const,
    bookingTime: '2026-12-16T10:30:00.000Z',
    bookingLink: LINK,
    bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
    messageCount: 5,
  };
  const decision = decideReply({
    message: 'Thanks!',
    existing: existing(booking),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'booked_followup');
  assert.deepEqual(decision.booking, {
    time: booking.bookingTime,
    link: LINK,
    details: booking.bookingDetails,
  });
  assert.ok(decision.reply.includes(LINK));
  assert.match(decision.reply, /anything you'd like us to prepare/);
});

test('a Booked lead who sends "hi" keeps the booking and gets a short greeting', () => {
  const booking = {
    stage: 'Booked' as const,
    bookingTime: '2026-12-16T10:30:00.000Z',
    bookingLink: LINK,
    bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
    messageCount: 5,
  };
  const decision = decideReply({
    message: 'hi',
    existing: existing(booking),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'booked_followup');
  assert.deepEqual(decision.booking, {
    time: booking.bookingTime,
    link: LINK,
    details: booking.bookingDetails,
  });
  assert.match(decision.reply, /^Hi! Thanks for your message\./);
  assert.match(decision.reply, /Your booking is still: Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST\./);
  assert.ok(decision.reply.includes(LINK));
  assert.ok(!decision.reply.includes("You're all set"));
});

test('a Booked lead who shares a new need stays Booked and replies about it', () => {
  const booking = {
    stage: 'Booked' as const,
    bookingTime: '2026-12-16T10:30:00.000Z',
    bookingLink: LINK,
    bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
    messageCount: 5,
  };
  const decision = decideReply({
    message: 'i need a 3BHK in Pune',
    existing: existing(booking),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'booked_followup');
  assert.deepEqual(decision.booking, {
    time: booking.bookingTime,
    link: LINK,
    details: booking.bookingDetails,
  });
  assert.match(decision.reply, /Thanks for the update\. I've noted that for your team\./);
  assert.match(decision.reply, /Your booking is still: Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST\./);
  assert.ok(decision.reply.includes(LINK));
  assert.match(decision.reply, /need anything else for it/);
  assert.ok(!decision.reply.includes("You're all set"));
});

test('a new booking request from a Booked lead updates the time', () => {
  const booking = {
    stage: 'Booked' as const,
    bookingTime: '2026-12-16T10:30:00.000Z',
    bookingLink: LINK,
    bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
    messageCount: 5,
  };
  const decision = decideReply({
    message: 'Book a call for Friday at 11 am',
    existing: existing(booking),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'rebooked');
  assert.equal(decision.booking?.time, '2026-12-18T05:30:00.000Z'); // Fri 18 Dec, 11:00 AM IST
  assert.equal(decision.booking?.details, 'Call — Fri, 18 Dec 2026 at 11:00 AM IST');
  assert.notEqual(decision.booking?.time, booking.bookingTime);
  assert.match(decision.reply, /booking is updated/);
});

test('"I have a booking question" does not overwrite an existing booking', () => {
  const booking = {
    stage: 'Booked' as const,
    bookingTime: '2026-12-16T10:30:00.000Z',
    bookingLink: LINK,
    bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
    messageCount: 5,
  };
  const decision = decideReply({
    message: 'I have a booking question',
    existing: existing(booking),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.intent, 'booked_followup');
  assert.equal(decision.booking?.time, booking.bookingTime);
});

test('rescheduling updates the booking details and stays Booked', () => {
  const decision = decideReply({
    message: 'Reschedule to Friday at 5 pm',
    existing: existing({
      stage: 'Booked',
      bookingTime: '2026-12-16T10:30:00.000Z',
      bookingLink: LINK,
      bookingDetails: 'Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST',
      messageCount: 5,
    }),
    name: null,
    bookingLink: LINK,
    now: NOW,
  });
  assert.equal(decision.stage, 'Booked');
  assert.equal(decision.intent, 'rebooked');
  assert.equal(decision.booking?.time, '2026-12-18T11:30:00.000Z'); // Fri 18 Dec, 5:00 PM IST
  assert.equal(decision.booking?.details, 'Call — Fri, 18 Dec 2026 at 5:00 PM IST');
  assert.match(decision.reply, /booking is updated/);
});

test('booking date and time parsing in IST', () => {
  const meet = parseBookingRequest('Book a Google Meet on 20 Dec at 11:30 am', NOW);
  assert.equal(meet.kind, 'Google Meet call');
  assert.equal(meet.time, '2026-12-20T06:00:00.000Z');
  assert.equal(meet.timeText, 'Sun, 20 Dec 2026 at 11:30 AM IST');

  const monday = parseBookingRequest('book a call next Monday at 10 am', NOW);
  assert.equal(monday.time, '2026-12-21T04:30:00.000Z');
  assert.equal(monday.timeText, 'Mon, 21 Dec 2026 at 10:00 AM IST');

  const siteVisit = parseBookingRequest('book a site visit day after tomorrow at 3:45 pm', NOW);
  assert.equal(siteVisit.kind, 'Site visit');
  assert.equal(siteVisit.time, '2026-12-17T10:15:00.000Z');
  assert.equal(siteVisit.timeText, 'Thu, 17 Dec 2026 at 3:45 PM IST');

  const twelveHour = parseBookingRequest('schedule it tomorrow at 4', NOW);
  assert.equal(twelveHour.time, '2026-12-16T10:30:00.000Z'); // "at 4" in business hours = 4 PM

  const noDate = parseBookingRequest('book a demo', NOW);
  assert.equal(noDate.kind, 'Product demo');
  assert.equal(noDate.timeText, 'Wed, 16 Dec 2026 at 4:00 PM IST');
});

test('a time already past today moves to the next day', () => {
  const decision = decideReply({
    message: 'Book a call today at 9 am',
    existing: null,
    name: null,
    bookingLink: LINK,
    now: NOW, // 3:10 PM IST
  });
  assert.equal(decision.booking?.time, '2026-12-16T03:30:00.000Z'); // 16 Dec, 9:00 AM IST
  assert.equal(decision.booking?.details, 'Call — Wed, 16 Dec 2026 at 9:00 AM IST');
});

test('tomorrow is calculated on the Indian calendar, not the UTC calendar', () => {
  const justAfterMidnightIst = new Date('2026-12-15T20:00:00.000Z'); // 16 Dec, 1:30 AM IST
  const parsed = parseBookingRequest('book a call tomorrow at 4 pm', justAfterMidnightIst);
  assert.equal(parsed.timeText, 'Thu, 17 Dec 2026 at 4:00 PM IST');
});

test('hasBudget recognises money signals and ignores times', () => {
  for (const text of ['under 50k', 'my budget is 2 lakh', '₹75,000', 'around 40,000 rupees', 'budget 50000']) {
    assert.equal(hasBudget(text), true, `expected budget in: ${text}`);
  }
  for (const text of ['Hi', 'tomorrow around 3 pm', 'I am interested in your product', 'call me at 4']) {
    assert.equal(hasBudget(text), false, `did not expect budget in: ${text}`);
  }
});

test('hasNeed needs a concrete word, not just filler', () => {
  for (const text of ['I need a website', 'Looking for a 2BHK in Noida', 'I want a CRM', 'We need a new booking system']) {
    assert.equal(hasNeed(text), true, `expected need in: ${text}`);
  }
  for (const text of ['Hi', 'I am interested in your product', 'I need help', 'I want to know more', 'Can you share pricing?']) {
    assert.equal(hasNeed(text), false, `did not expect need in: ${text}`);
  }
});

test('booking intent detection is narrow enough for follow-up messages', () => {
  for (const text of [
    'book a Zoom call tomorrow',
    'Yes, book a Zoom call for me tomorrow',
    'Book the product for me',
    'Can we schedule a demo?',
    'I need an appointment',
    'Please set up a call for Friday',
    'I want to make a booking',
  ]) {
    assert.equal(isBookingRequest(text), true, `expected booking intent in: ${text}`);
  }
  for (const text of ['I booked a ticket', 'I have a booking question', 'Hi', 'I need a website']) {
    assert.equal(isBookingRequest(text), false, `did not expect booking intent in: ${text}`);
  }
});
