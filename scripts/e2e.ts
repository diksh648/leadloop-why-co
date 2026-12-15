// Scripted end-to-end run against a real production build of the app.
//
// It proves:
//   Web chat:    Hi -> one row, Stage New -> repeat message does not duplicate
//                -> need/budget moves to Engaged -> "book" moves to Booked,
//                saves booking details and returns a confirmation with a link.
//   WhatsApp:    GET verification, signed POST webhook, lead creation/update,
//                outbound replies sent through the Graph API (mocked locally).
//
// Usage: npm run test:e2e
// The script builds the app, starts `next start` on a free port with an
// in-memory PGlite database and test-only env values, runs the checks, then
// stops the server. No cloud account, no real secret and no real message.

import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import type { ChatResponse, Lead, LeadStats } from '../lib/types';

const TEST_BOOKING_LINK = 'https://calendly.com/leadloop-e2e/intro-call';
const TEST_VERIFY_TOKEN = 'e2e-verify-token';
const TEST_APP_SECRET = 'e2e-app-secret';
const TEST_WA_TOKEN = 'e2e-access-token';
const TEST_PHONE_NUMBER_ID = '1234567890';

type OutboundCall = {
  url: string;
  authorization: string | undefined;
  body: { to?: string; type?: string; text?: { body?: string } };
};

type ApiResult = { status: number; body: any; text: string };
type LeadsPayload = { leads: Lead[]; stats: LeadStats };

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function ok(label: string) {
  console.log(`  ✓ ${label}`);
}

async function main() {
  const port = await freePort();
  const mockPort = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const runId = Date.now().toString(36);
  const webSender = `web:e2e-${runId}`;
  const waPhone = `9198${String(Date.now()).slice(-8)}`;
  const waSender = `whatsapp:${waPhone}`;

  const outbound: OutboundCall[] = [];
  const mockGraph = http.createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => {
      raw += chunk.toString();
    });
    request.on('end', () => {
      let parsed: OutboundCall['body'] = {};
      try {
        parsed = JSON.parse(raw || '{}') as OutboundCall['body'];
      } catch {
        // Keep the empty body; the assertions below will show it.
      }
      outbound.push({ url: request.url ?? '', authorization: request.headers.authorization, body: parsed });
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: `wamid.mock.${outbound.length}` }] }));
    });
  });

  let mockListening = false;
  let server: ChildProcess | null = null;
  let serverLog = '';

  try {
    console.log('Building the app...');
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
      cwd: process.cwd(),
      stdio: 'inherit',
    });

    await new Promise<void>((resolve, reject) => {
      mockGraph.once('error', reject);
      mockGraph.listen(mockPort, '127.0.0.1', () => resolve());
    });
    mockListening = true;

    const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
    server = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        // Force the local PGlite fallback, in memory, for an isolated run.
        DATABASE_URL: '',
        PGLITE_DATA_DIR: 'memory',
        AI_API_KEY: '',
        BOOKING_LINK: TEST_BOOKING_LINK,
        // Fake WhatsApp credentials; Graph API calls go to the local mock.
        WHATSAPP_ACCESS_TOKEN: TEST_WA_TOKEN,
        WHATSAPP_PHONE_NUMBER_ID: TEST_PHONE_NUMBER_ID,
        WHATSAPP_VERIFY_TOKEN: TEST_VERIFY_TOKEN,
        WHATSAPP_APP_SECRET: TEST_APP_SECRET,
        WHATSAPP_API_VERSION: 'v99.0',
        WHATSAPP_GRAPH_BASE_URL: `http://127.0.0.1:${mockPort}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout?.on('data', (chunk) => {
      serverLog += chunk.toString();
    });
    server.stderr?.on('data', (chunk) => {
      serverLog += chunk.toString();
    });

    const request = async (pathname: string, init?: RequestInit): Promise<ApiResult> => {
      const response = await fetch(`${base}${pathname}`, init);
      const text = await response.text();
      let body: any = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      return { status: response.status, body, text };
    };

    // Wait until the production server answers.
    const deadline = Date.now() + 60_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) {
        throw new Error(`Next server exited early (code ${server.exitCode}).`);
      }
      try {
        const probe = await fetch(`${base}/api/leads`);
        if (probe.ok) {
          ready = true;
          break;
        }
      } catch {
        // Server is still starting.
      }
      await delay(400);
    }
    if (!ready) throw new Error('Timed out waiting for the Next server.');

    const getLeads = async (): Promise<LeadsPayload> => {
      const result = await request('/api/leads');
      assert.equal(result.status, 200, `GET /api/leads failed: ${result.text}`);
      return result.body as LeadsPayload;
    };

    const chat = async (senderId: string, message: string, name?: string): Promise<ApiResult> =>
      request('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senderId, message, ...(name ? { name } : {}) }),
      });

    const leadsFor = (payload: LeadsPayload, senderId: string): Lead[] =>
      payload.leads.filter((lead) => lead.senderId === senderId);

    // ----------------------------------------------------------------------
    console.log('\nPages');
    // ----------------------------------------------------------------------
    const home = await request('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /LeadLoop/);
    const crmPage = await request('/crm');
    assert.equal(crmPage.status, 200);
    assert.match(crmPage.text, /CRM dashboard/);
    ok('Chat page (/) and CRM page (/crm) load');

    // ----------------------------------------------------------------------
    console.log('\nWeb chat flow');
    // ----------------------------------------------------------------------
    const first = await chat(webSender, 'Hi', 'E2E Tester');
    assert.equal(first.status, 200, first.text);
    const firstBody = first.body as ChatResponse;
    assert.equal(firstBody.stage, 'New');
    assert.match(firstBody.reply, /What do you need help with/);
    assert.match(firstBody.reply, /budget/);
    assert.equal(firstBody.replySource, 'rules');
    assert.equal(firstBody.senderId, webSender);
    assert.equal(firstBody.booking, null);
    assert.equal(firstBody.lead.name, 'E2E Tester');
    assert.equal(firstBody.lead.channel, 'web');
    assert.equal(firstBody.lead.firstMessage, 'Hi');
    assert.equal(firstBody.lead.lastReply, 'Hi');
    assert.equal(firstBody.lead.messageCount, 1);
    assert.ok(Number.isFinite(Date.parse(firstBody.lead.createdAt)), 'createdAt should be a valid date');

    let state = await getLeads();
    let mine = leadsFor(state, webSender);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].stage, 'New');
    assert.equal(mine[0].firstMessage, 'Hi');
    assert.ok(state.stats.total === state.leads.length);
    assert.ok(state.stats.new + state.stats.engaged + state.stats.booked === state.stats.total);
    ok('First "Hi" created one CRM row with Stage = New, name, first message and created time');

    const second = await chat(webSender, 'Hiii, I am interested in your product', 'E2E Tester');
    assert.equal(second.status, 200, second.text);
    assert.equal((second.body as ChatResponse).stage, 'New');
    state = await getLeads();
    mine = leadsFor(state, webSender);
    assert.equal(mine.length, 1, 'the same browser must not create a second row');
    assert.equal(mine[0].firstMessage, 'Hi', 'first message must not be overwritten');
    assert.equal(mine[0].lastReply, 'Hiii, I am interested in your product');
    assert.equal(mine[0].messageCount, 2);
    ok('Second message from the same person updated the same row (still one row, Stage = New)');

    const third = await chat(webSender, 'Looking for something under 50k for my office', 'E2E Tester');
    assert.equal(third.status, 200, third.text);
    const thirdBody = third.body as ChatResponse;
    assert.equal(thirdBody.stage, 'Engaged');
    assert.match(thirdBody.reply, /options in that range/);
    assert.match(thirdBody.reply, /Would you like to book/);
    assert.equal(thirdBody.booking, null);
    state = await getLeads();
    mine = leadsFor(state, webSender);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].stage, 'Engaged');
    assert.equal(mine[0].firstMessage, 'Hi');
    assert.equal(mine[0].messageCount, 3);
    assert.equal(mine[0].bookingDetails, null);
    ok('Sharing a need + budget moved the lead to Engaged and the bot asked for a call');

    const fourth = await chat(webSender, 'Yes, book a Zoom call for me tomorrow', 'E2E Tester');
    assert.equal(fourth.status, 200, fourth.text);
    const fourthBody = fourth.body as ChatResponse;
    assert.equal(fourthBody.stage, 'Booked');
    assert.match(fourthBody.reply, /^Done! Your Zoom call is booked for /);
    assert.match(fourthBody.reply, /4:00 PM IST/);
    assert.ok(fourthBody.reply.includes(TEST_BOOKING_LINK), 'confirmation must include the booking link');
    assert.ok(fourthBody.booking, 'booking object should be returned');
    assert.equal(fourthBody.booking.link, TEST_BOOKING_LINK);
    assert.ok(Date.parse(fourthBody.booking.time) > Date.now(), 'booked time should be in the future');
    assert.match(fourthBody.booking.details, /^Zoom call — /);
    state = await getLeads();
    mine = leadsFor(state, webSender);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].stage, 'Booked');
    assert.equal(mine[0].bookingLink, TEST_BOOKING_LINK);
    assert.equal(mine[0].bookingDetails, fourthBody.booking.details);
    assert.equal(mine[0].bookingTime, fourthBody.booking.time);
    assert.equal(mine[0].firstMessage, 'Hi');
    assert.equal(mine[0].lastReply, 'Yes, book a Zoom call for me tomorrow');
    assert.equal(mine[0].messageCount, 4);
    ok('Asking to book moved the lead to Booked, saved booking time/link/details, and sent a confirmation');

    const fifth = await chat(webSender, 'Thanks!', 'E2E Tester');
    assert.equal(fifth.status, 200, fifth.text);
    const fifthBody = fifth.body as ChatResponse;
    assert.equal(fifthBody.stage, 'Booked');
    assert.equal(fifthBody.lead.bookingDetails, mine[0].bookingDetails, 'booking must stay saved');
    assert.ok(fifthBody.reply.includes(TEST_BOOKING_LINK));
    state = await getLeads();
    mine = leadsFor(state, webSender);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].messageCount, 5);
    ok('A later message kept the lead Booked, kept the booking details and did not duplicate the row');

    const badMessage = await chat(webSender, '   ');
    assert.equal(badMessage.status, 400, 'empty message should be rejected cleanly');
    ok('Empty message returns HTTP 400 instead of crashing');

    // ----------------------------------------------------------------------
    console.log('\nWhatsApp Cloud API webhook');
    // ----------------------------------------------------------------------
    const challenge = `challenge-${runId}`;
    const verify = await request(
      `/api/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(TEST_VERIFY_TOKEN)}&hub.challenge=${challenge}`,
    );
    assert.equal(verify.status, 200);
    assert.equal(verify.text, challenge);
    const badVerify = await request('/api/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=nope');
    assert.equal(badVerify.status, 403);
    ok('GET verification returns the challenge for the right token and 403 for a wrong token');

    const whatsappPayload = (text: string, messageId: string) => ({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA_TEST',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '15550001111', phone_number_id: TEST_PHONE_NUMBER_ID },
                contacts: [{ profile: { name: 'Asha Verma' }, wa_id: waPhone }],
                messages: [
                  {
                    from: waPhone,
                    id: messageId,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const postWebhook = async (payload: unknown, signature?: string): Promise<ApiResult> => {
      const raw = JSON.stringify(payload);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (signature) headers['X-Hub-Signature-256'] = signature;
      const response = await fetch(`${base}/api/whatsapp`, { method: 'POST', headers, body: raw });
      const text = await response.text();
      let body: any = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text;
      }
      return { status: response.status, body, text };
    };

    const sign = (payload: unknown) =>
      `sha256=${createHmac('sha256', TEST_APP_SECRET).update(JSON.stringify(payload)).digest('hex')}`;

    const waFirstPayload = whatsappPayload('Hi', 'wamid.e2e.1');
    const badSignature = await postWebhook(waFirstPayload, 'sha256=' + '0'.repeat(64));
    assert.equal(badSignature.status, 403, 'a bad signature must be rejected');
    assert.equal(outbound.length, 0, 'a rejected webhook must not send a reply');

    const waFirst = await postWebhook(waFirstPayload, sign(waFirstPayload));
    assert.equal(waFirst.status, 200, waFirst.text);
    assert.equal(waFirst.body.processed, 1);
    assert.equal(outbound.length, 1);
    assert.equal(outbound[0].url, `/v99.0/${TEST_PHONE_NUMBER_ID}/messages`);
    assert.equal(outbound[0].authorization, `Bearer ${TEST_WA_TOKEN}`);
    assert.equal(outbound[0].body.to, waPhone);
    assert.equal(outbound[0].body.type, 'text');
    assert.match(outbound[0].body.text?.body ?? '', /What do you need help with/);

    state = await getLeads();
    let waLead = leadsFor(state, waSender);
    assert.equal(waLead.length, 1);
    assert.equal(waLead[0].channel, 'whatsapp');
    assert.equal(waLead[0].phone, `+${waPhone}`);
    assert.equal(waLead[0].name, 'Asha Verma');
    assert.equal(waLead[0].stage, 'New');
    assert.equal(waLead[0].firstMessage, 'Hi');
    ok('Signed POST webhook saved a New WhatsApp lead with phone + profile name and sent the bot reply');

    const waSecondPayload = whatsappPayload('Looking for a 3BHK in Noida under 2 crore', 'wamid.e2e.2');
    const waSecond = await postWebhook(waSecondPayload, sign(waSecondPayload));
    assert.equal(waSecond.status, 200, waSecond.text);
    assert.equal(outbound.length, 2);
    const waSecondReply = outbound[1].body.text?.body ?? '';
    assert.match(waSecondReply, /options in that range/);
    assert.match(waSecondReply, /Would you like to book/);

    state = await getLeads();
    waLead = leadsFor(state, waSender);
    assert.equal(waLead.length, 1);
    assert.equal(waLead[0].stage, 'Engaged');
    assert.equal(waLead[0].firstMessage, 'Hi');
    assert.equal(waLead[0].lastReply, 'Looking for a 3BHK in Noida under 2 crore');
    assert.equal(waLead[0].messageCount, 2);
    ok('Second WhatsApp message updated the same lead to Engaged and the reply was sent');

    const waThirdPayload = whatsappPayload('Book a site visit tomorrow at 11 am', 'wamid.e2e.3');
    const waThird = await postWebhook(waThirdPayload, sign(waThirdPayload));
    assert.equal(waThird.status, 200, waThird.text);
    assert.equal(outbound.length, 3);
    const waThirdReply = outbound[2].body.text?.body ?? '';
    assert.match(waThirdReply, /^Done! Your site visit is booked for /);
    assert.match(waThirdReply, /11:00 AM IST/);
    assert.ok(waThirdReply.includes(TEST_BOOKING_LINK));

    state = await getLeads();
    waLead = leadsFor(state, waSender);
    assert.equal(waLead.length, 1);
    assert.equal(waLead[0].stage, 'Booked');
    assert.equal(waLead[0].firstMessage, 'Hi');
    assert.equal(waLead[0].messageCount, 3);
    assert.equal(waLead[0].bookingLink, TEST_BOOKING_LINK);
    assert.match(waLead[0].bookingDetails ?? '', /^Site visit — .*11:00 AM IST$/);
    assert.ok(waLead[0].bookingTime && Date.parse(waLead[0].bookingTime) > Date.now());
    ok('Asking to book on WhatsApp moved the lead to Booked, saved details, and sent the confirmation');

    const statusPayload = {
      object: 'whatsapp_business_account',
      entry: [{ id: 'WABA_TEST', changes: [{ field: 'messages', value: { statuses: [{ id: 'wamid.e2e.3', status: 'read' }] } }] }],
    };
    const statusOnly = await postWebhook(statusPayload, sign(statusPayload));
    assert.equal(statusOnly.status, 200, statusOnly.text);
    assert.equal(statusOnly.body.ignored, true);
    assert.equal(outbound.length, 3, 'status events must not trigger another reply');
    ok('Status-only webhook events are acknowledged and ignored');

    // ----------------------------------------------------------------------
    console.log('\nAll end-to-end checks passed.');
    console.log('Proved: one row per person, New -> Engaged -> Booked, booking saved, confirmation sent,');
    console.log('and WhatsApp GET verification + signed POST webhook + outbound replies all work.');
  } catch (error) {
    console.error('\nE2E FAILED:', error instanceof Error ? error.message : error);
    if (serverLog) {
      console.error('\n--- Next server log (tail) ---\n' + serverLog.slice(-3000));
    }
    process.exitCode = 1;
  } finally {
    if (server && server.exitCode === null) {
      server.kill('SIGTERM');
      await Promise.race([new Promise<void>((resolve) => server?.once('exit', () => resolve())), delay(3000)]);
      if (server.exitCode === null) server.kill('SIGKILL');
    }
    if (mockListening) {
      await new Promise<void>((resolve) => mockGraph.close(() => resolve()));
    }
  }
}

void main();
