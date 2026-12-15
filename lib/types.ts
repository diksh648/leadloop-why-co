export const STAGES = ['New', 'Engaged', 'Booked'] as const;
export type Stage = (typeof STAGES)[number];

export type Channel = 'web' | 'whatsapp';

/** A lead as returned by the API (camelCase, dates as ISO strings). */
export type Lead = {
  id: number;
  senderId: string;
  channel: Channel;
  phone: string | null;
  name: string | null;
  firstMessage: string;
  lastReply: string;
  stage: Stage;
  bookingTime: string | null;
  bookingLink: string | null;
  bookingDetails: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

/** The fields the chatbot needs to know about an existing lead. */
export type LeadSnapshot = Pick<
  Lead,
  'stage' | 'bookingTime' | 'bookingLink' | 'bookingDetails' | 'messageCount'
>;

export type Booking = {
  /** ISO timestamp of the appointment. */
  time: string;
  link: string;
  /** Human-readable line saved on the lead and used in messages. */
  details: string;
};

export type LeadStats = {
  total: number;
  new: number;
  engaged: number;
  booked: number;
};

export type ChatResponse = {
  reply: string;
  replySource: 'rules' | 'ai';
  stage: Stage;
  senderId: string;
  lead: Lead;
  booking: Booking | null;
};
