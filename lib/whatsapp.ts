// WhatsApp Cloud API helpers: parse incoming webhooks, verify signatures and
// send text replies through the Graph API. No SDK is needed.

import { createHmac, timingSafeEqual } from 'node:crypto';

export type WhatsAppIncomingMessage = {
  id: string;
  /** Sender's phone number in international format, digits only. */
  from: string;
  name: string | null;
  /** Text to process, or null for media / unsupported message types. */
  text: string | null;
  type: string;
};

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function extractText(message: JsonObject, type: string): string | null {
  if (type === 'text') {
    const text = asObject(message.text);
    return typeof text?.body === 'string' && text.body.trim() ? text.body : null;
  }
  if (type === 'button') {
    const button = asObject(message.button);
    return typeof button?.text === 'string' && button.text.trim() ? button.text : null;
  }
  if (type === 'interactive') {
    const interactive = asObject(message.interactive);
    const buttonReply = asObject(interactive?.button_reply);
    const listReply = asObject(interactive?.list_reply);
    const title = buttonReply?.title ?? listReply?.title;
    return typeof title === 'string' && title.trim() ? title : null;
  }
  return null;
}

/**
 * Extracts user messages from a WhatsApp webhook body. Status updates and
 * other event types produce an empty list. Contacts are matched by wa_id so
 * the lead's name can be saved from their WhatsApp profile.
 */
export function extractIncomingMessages(payload: unknown): WhatsAppIncomingMessage[] {
  const body = asObject(payload);
  if (!body || body.object !== 'whatsapp_business_account') return [];

  const incoming: WhatsAppIncomingMessage[] = [];

  for (const entry of asArray(body.entry)) {
    const entryObject = asObject(entry);
    for (const change of asArray(entryObject?.changes)) {
      const changeObject = asObject(change);
      const value = asObject(changeObject?.value);
      if (!value) continue;

      const names = new Map<string, string>();
      for (const contact of asArray(value.contacts)) {
        const contactObject = asObject(contact);
        const waId = typeof contactObject?.wa_id === 'string' ? contactObject.wa_id.replace(/\D/g, '') : '';
        const profile = asObject(contactObject?.profile);
        const profileName = typeof profile?.name === 'string' ? profile.name.trim() : '';
        if (waId && profileName) names.set(waId, profileName);
      }

      for (const rawMessage of asArray(value.messages)) {
        const message = asObject(rawMessage);
        if (!message || typeof message.from !== 'string') continue;
        const from = message.from.replace(/\D/g, '');
        if (!from) continue;

        const type = typeof message.type === 'string' ? message.type : 'unknown';
        incoming.push({
          id: typeof message.id === 'string' ? message.id : '',
          from,
          name: names.get(from) ?? null,
          text: extractText(message, type),
          type,
        });
      }
    }
  }

  return incoming;
}

/** Checks Meta's X-Hub-Signature-256 header against the raw request body. */
export function isValidWhatsAppSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const received = header.slice('sha256='.length).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(received)) return false;

  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
}

/**
 * Sends a free-form text message inside the 24-hour customer service window.
 * Env: WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, optional
 * WHATSAPP_API_VERSION (default v27.0) and WHATSAPP_GRAPH_BASE_URL (tests).
 */
export async function sendWhatsAppText(to: string, body: string): Promise<void> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) {
    throw new Error('WhatsApp is not configured (missing access token or phone number ID).');
  }

  const version = process.env.WHATSAPP_API_VERSION?.trim() || 'v27.0';
  const baseUrl = (process.env.WHATSAPP_GRAPH_BASE_URL?.trim() || 'https://graph.facebook.com').replace(/\/+$/, '');
  const url = `${baseUrl}/${version}/${encodeURIComponent(phoneNumberId)}/messages`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { preview_url: true, body },
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`WhatsApp send failed (HTTP ${response.status}): ${detail.slice(0, 300)}`);
  }
}
