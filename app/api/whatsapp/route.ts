import { NextResponse } from 'next/server';
import { processIncomingMessage } from '@/lib/leads';
import {
  extractIncomingMessages,
  isWhatsAppConfigured,
  isValidWhatsAppSignature,
  sendWhatsAppText,
} from '@/lib/whatsapp';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TEXT_ONLY_REPLY =
  'I can only read text messages for now. Please type what you need and your budget.';

/**
 * Webhook verification (Meta calls this once when you save the callback URL).
 * GET /api/whatsapp?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim();

  if (mode === 'subscribe' && expected && token === expected && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  return new Response('Forbidden', {
    status: 403,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

/**
 * Incoming WhatsApp messages.
 * Flow for each message: verify signature -> extract text -> save/update lead
 * -> reply through the WhatsApp Cloud API.
 */
export async function POST(request: Request) {
  // Use the raw body so the optional signature check sees the exact bytes Meta signed.
  const rawBody = await request.text();

  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (appSecret && !isValidWhatsAppSignature(rawBody, request.headers.get('x-hub-signature-256'), appSecret)) {
    return new Response('Invalid signature', { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const objectType = payload && typeof payload === 'object' ? (payload as { object?: unknown }).object : undefined;
  if (objectType !== 'whatsapp_business_account') {
    return NextResponse.json({ received: true, ignored: true });
  }

  const messages = extractIncomingMessages(payload);
  // Status updates (sent / delivered / read) and other empty events: acknowledge only.
  if (messages.length === 0) {
    return NextResponse.json({ received: true, ignored: true });
  }

  if (!isWhatsAppConfigured()) {
    console.error('[whatsapp] Webhook received a message, but WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing.');
    return NextResponse.json({ error: 'WhatsApp is not configured on this server.' }, { status: 503 });
  }

  let processed = 0;
  let failed = 0;

  for (const incoming of messages) {
    try {
      if (!incoming.text) {
        await sendWhatsAppText(incoming.from, TEXT_ONLY_REPLY);
        processed += 1;
        continue;
      }

      const result = await processIncomingMessage({
        channel: 'whatsapp',
        senderId: `whatsapp:${incoming.from}`,
        phone: `+${incoming.from}`,
        name: incoming.name,
        message: incoming.text,
      });

      await sendWhatsAppText(incoming.from, result.reply);
      processed += 1;
    } catch (error) {
      failed += 1;
      console.error(
        `[whatsapp] Failed to handle message ${incoming.id || '(no id)'}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }

  // A non-200 response asks Meta to retry. The lead upsert is idempotent.
  if (failed > 0) {
    return NextResponse.json({ received: true, processed, failed }, { status: 500 });
  }
  return NextResponse.json({ received: true, processed });
}
