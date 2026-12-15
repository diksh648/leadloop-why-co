// Lead service: load a lead, ask the chatbot what to do, optionally improve the
// wording with AI, then save with one UPSERT keyed on sender_id.

import { generateAiReply } from './ai';
import { decideReply, DEFAULT_BOOKING_LINK } from './chatbot';
import { getDb } from './db';
import type { Booking, Channel, ChatResponse, Lead, LeadStats, Stage } from './types';

export type IncomingMessage = {
  channel: Channel;
  /** Unique per person: "web:<browser id>" or "whatsapp:<digits>". */
  senderId: string;
  phone?: string | null;
  name?: string | null;
  message: string;
};

/** Raw row shape returned by Postgres (snake_case, timestamps as Date or string). */
type LeadRow = {
  id: number;
  sender_id: string;
  channel: Channel;
  phone: string | null;
  name: string | null;
  first_message: string;
  last_reply: string;
  stage: Stage;
  booking_time: Date | string | null;
  booking_link: string | null;
  booking_details: string | null;
  message_count: number;
  created_at: Date | string;
  updated_at: Date | string;
};

const LEAD_COLUMNS = `
  id, sender_id, channel, phone, name, first_message, last_reply, stage,
  booking_time, booking_link, booking_details, message_count, created_at, updated_at
`;

const UPSERT_LEAD = `
  INSERT INTO leads (
    sender_id, channel, phone, name, first_message, last_reply,
    stage, booking_time, booking_link, booking_details
  )
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  ON CONFLICT (sender_id) DO UPDATE SET
    phone           = COALESCE(EXCLUDED.phone, leads.phone),
    name            = COALESCE(EXCLUDED.name, leads.name),
    last_reply      = EXCLUDED.last_reply,
    stage           = EXCLUDED.stage,
    booking_time    = COALESCE(EXCLUDED.booking_time, leads.booking_time),
    booking_link    = COALESCE(EXCLUDED.booking_link, leads.booking_link),
    booking_details = COALESCE(EXCLUDED.booking_details, leads.booking_details),
    message_count   = leads.message_count + 1,
    updated_at      = NOW()
  RETURNING ${LEAD_COLUMNS}
`;

function toIso(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toLead(row: LeadRow): Lead {
  return {
    id: row.id,
    senderId: row.sender_id,
    channel: row.channel,
    phone: row.phone,
    name: row.name,
    firstMessage: row.first_message,
    lastReply: row.last_reply,
    stage: row.stage,
    bookingTime: toIso(row.booking_time),
    bookingLink: row.booking_link,
    bookingDetails: row.booking_details,
    messageCount: row.message_count,
    createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: toIso(row.updated_at) ?? new Date(0).toISOString(),
  };
}

export function getBookingLink(): string {
  return process.env.BOOKING_LINK?.trim() || DEFAULT_BOOKING_LINK;
}

export function cleanName(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, 80);
  return cleaned || null;
}

export function statsOf(leads: Lead[]): LeadStats {
  return {
    total: leads.length,
    new: leads.filter((lead) => lead.stage === 'New').length,
    engaged: leads.filter((lead) => lead.stage === 'Engaged').length,
    booked: leads.filter((lead) => lead.stage === 'Booked').length,
  };
}

export async function listLeads(): Promise<Lead[]> {
  const db = await getDb();
  const { rows } = await db.query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM leads ORDER BY created_at DESC, id DESC`,
  );
  return rows.map(toLead);
}

export async function getLeadBySender(senderId: string): Promise<Lead | null> {
  const db = await getDb();
  const { rows } = await db.query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM leads WHERE sender_id = $1`,
    [senderId],
  );
  return rows[0] ? toLead(rows[0]) : null;
}

/**
 * The whole flow for one incoming message:
 *   load existing lead -> decide next stage/reply -> optional AI wording -> upsert.
 */
export async function processIncomingMessage(input: IncomingMessage): Promise<ChatResponse> {
  const message = input.message.trim();
  if (!message) throw new Error('Message cannot be empty.');
  if (message.length > 4000) throw new Error('Message is too long.');

  const db = await getDb();
  const existing = await getLeadBySender(input.senderId);
  const name = cleanName(input.name) ?? existing?.name ?? null;
  const bookingLink = getBookingLink();

  const decision = decideReply({
    message,
    existing: existing
      ? {
          stage: existing.stage,
          bookingTime: existing.bookingTime,
          bookingLink: existing.bookingLink,
          bookingDetails: existing.bookingDetails,
          messageCount: existing.messageCount,
        }
      : null,
    name,
    bookingLink,
  });

  let reply = decision.reply;
  let replySource: 'rules' | 'ai' = 'rules';

  // AI only changes the wording of non-booking replies. Bookings and stage
  // moves always use the deterministic rules above.
  if (process.env.AI_API_KEY?.trim() && (decision.intent === 'engaged' || decision.intent === 'qualify')) {
    const aiReply = await generateAiReply({
      message,
      leadName: name,
      stage: decision.stage,
      booking: decision.booking,
    });
    if (aiReply) {
      reply = aiReply;
      replySource = 'ai';
    }
  }

  const { rows } = await db.query<LeadRow>(UPSERT_LEAD, [
    input.senderId,
    input.channel,
    input.phone?.trim() || null,
    name,
    message, // first_message: kept as-is on conflict
    message, // last_reply: overwritten on conflict
    decision.stage,
    decision.booking?.time ?? null,
    decision.booking?.link ?? null,
    decision.booking?.details ?? null,
  ]);

  const lead = toLead(rows[0]);
  const booking: Booking | null =
    lead.bookingTime && lead.bookingLink && lead.bookingDetails
      ? { time: lead.bookingTime, link: lead.bookingLink, details: lead.bookingDetails }
      : null;

  return {
    reply,
    replySource,
    stage: lead.stage,
    senderId: input.senderId,
    lead,
    booking,
  };
}
