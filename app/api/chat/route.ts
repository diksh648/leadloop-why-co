import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cleanName, processIncomingMessage } from '@/lib/leads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SENDER_ID_RE = /^web:[a-zA-Z0-9_-]{8,80}$/;
const MAX_MESSAGE_LENGTH = 4000;

type ChatBody = {
  message?: unknown;
  senderId?: unknown;
  name?: unknown;
};

export async function POST(request: Request) {
  let body: ChatBody;
  try {
    body = (await request.json()) as ChatBody;
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  if (typeof body?.message !== 'string' || !body.message.trim()) {
    return NextResponse.json({ error: 'Message is required.' }, { status: 400 });
  }

  const message = body.message.trim();
  if (message.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json(
      { error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` },
      { status: 400 },
    );
  }

  // The browser creates and stores a random "web:<uuid>" id. If a caller
  // (for example curl) omits it, the server creates one and returns it.
  let senderId: string;
  if (body.senderId === undefined || body.senderId === null || body.senderId === '') {
    senderId = `web:${randomUUID()}`;
  } else if (typeof body.senderId === 'string' && SENDER_ID_RE.test(body.senderId)) {
    senderId = body.senderId;
  } else {
    return NextResponse.json(
      { error: 'senderId must look like "web:" followed by 8-80 letters, digits, hyphens or underscores.' },
      { status: 400 },
    );
  }

  if (body.name !== undefined && body.name !== null && typeof body.name !== 'string') {
    return NextResponse.json({ error: 'name must be a string.' }, { status: 400 });
  }
  const name = cleanName(typeof body.name === 'string' ? body.name : null);

  try {
    const result = await processIncomingMessage({
      channel: 'web',
      senderId,
      name,
      message,
    });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[chat] Could not process message:', error);
    return NextResponse.json(
      { error: 'The message could not be saved right now. Please try again.' },
      { status: 500 },
    );
  }
}
