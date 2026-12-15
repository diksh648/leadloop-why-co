# LeadLoop — CRM chatbot

LeadLoop is a small, working CRM chatbot built for **The Why Company, Full-Stack / AI Intern, Round 2**.

A visitor sends a message. The bot saves the lead, asks what they need and their budget, moves the lead from **New → Engaged → Booked**, and saves booking details. The same flow works for **web chat** and the **WhatsApp Cloud API**.

- `/` — live chat page
- `/crm` — live CRM dashboard (refreshes every 2 seconds)
- `/api/chat`, `/api/leads`, `/api/whatsapp` — API routes

Reference screenshots from the local demo: [`screenshots/crm-dashboard.png`](screenshots/crm-dashboard.png) and [`screenshots/chat-flow.png`](screenshots/chat-flow.png).

---

## 1. Quick start (no cloud account needed)

Requirements: **Node.js 20.9 or newer** (tested on Node 24) and npm.

```bash
npm install
cp .env.example .env.local   # optional; the app works without it
npm run dev
```

Open **http://localhost:3000** for chat and **http://localhost:3000/crm** for the CRM.

With no `.env.local`:

- The database is **PGlite**, a local Postgres that runs inside the app. Data is saved in `.data/pglite`.
- The bot uses the **rule-based brain** (no API key).
- The booking link is the placeholder `https://calendly.com/your-team/intro-call`.
- Web chat works fully. WhatsApp stays off until its env vars are set.

To reset local data, stop the server and delete the `.data` folder.

### Checks and tests

| Command | What it does |
| --- | --- |
| `npm test` | 16 unit tests for stage rules, need/budget detection, booking detection, IST date/time parsing and reschedule. |
| `npm run typecheck` | TypeScript check with `tsc --noEmit`. |
| `npm run build` | Production build (Next.js App Router). |
| `npm run test:e2e` | Builds, starts the production server on a free port with an **in-memory PGlite** database and test-only env values, then proves the whole flow over real HTTP. No cloud account and no real messages. |

`npm run test:e2e` checks:

- First `"Hi"` creates **one** lead with `stage = New`, first message and created time.
- A second message from the same visitor updates the **same** row and does not duplicate it.
- Sharing a need + budget moves the lead to **Engaged** and the bot asks for a call.
- Asking to book moves the lead to **Booked**, saves the booking time, link and details, and returns a confirmation with the link.
- A later message keeps the booking and does not duplicate the row.
- WhatsApp `GET` verification, a signed `POST` webhook, New → Engaged → Booked over WhatsApp, outbound replies to a local mock Graph API, and ignoring status-only events.

The WhatsApp checks use a local mock server, not Meta. The first run builds the app, so allow about 20–30 seconds.

---

## 2. How it works

```text
Web chat (/)
  POST /api/chat ─────────────┐
                              ▼
WhatsApp Cloud API ──► /api/whatsapp ──► processIncomingMessage()  [lib/leads.ts]
  (GET verify, POST messages)               │
                                            ├─ load existing lead by sender_id
                                            ├─ decideReply()  [lib/chatbot.ts]
                                            ├─ optional AI wording  [lib/ai.ts]
                                            ├─ INSERT ... ON CONFLICT (sender_id) DO UPDATE
                                            └─ return reply + stage + lead
                                                    │
                                                    └─ WhatsApp: sendWhatsAppText()

/crm ── GET /api/leads every 2s ──► listLeads()  [lib/leads.ts] ──► Postgres or PGlite
```

| File | Purpose |
| --- | --- |
| `app/page.tsx`, `components/ChatWidget.tsx` | Chat page, quick suggestions, live stage tracker. |
| `app/crm/page.tsx`, `components/CrmDashboard.tsx` | Stats cards, stage filters, search, lead table, 2-second refresh. |
| `app/api/chat/route.ts` | Web chat endpoint. Validates input, returns `{ reply, stage, lead, booking, ... }`. |
| `app/api/leads/route.ts` | Returns `{ leads, stats }` with `Cache-Control: no-store`. |
| `app/api/whatsapp/route.ts` | GET webhook verification and POST message handling. |
| `lib/chatbot.ts` | **All stage, need, budget and booking rules.** Start here to change the flow. |
| `lib/leads.ts` | Load lead → decide → optional AI wording → upsert. |
| `lib/db.ts` | One database interface: Postgres when `DATABASE_URL` is set, PGlite otherwise. |
| `lib/whatsapp.ts` | Parse webhook payloads, verify `X-Hub-Signature-256`, send Graph API text messages. |
| `lib/ai.ts` | Optional AI wording through an OpenAI-compatible Chat Completions API. |
| `schema.sql` | Postgres schema. `npm run schema:sync` copies it to `lib/schema.ts` for PGlite. |
| `scripts/e2e.ts` | Full HTTP end-to-end proof with a local mock Graph server. |

### No duplicate leads

`sender_id` is `UNIQUE` in `schema.sql`:

- Web chat: `web:<random browser id>` stored in `localStorage`. The same browser updates the same row.
- WhatsApp: `whatsapp:<digits>` from the sender's phone number.

Saving uses **upsert, not insert**:

```sql
INSERT INTO leads (...) VALUES (...)
ON CONFLICT (sender_id) DO UPDATE SET
  last_reply = EXCLUDED.last_reply,
  stage = EXCLUDED.stage,
  ...
```

`first_message`, `created_at` and `message_count` are preserved/incremented on conflict. A lead's serial `id` can have gaps because Postgres consumes sequence values on conflict; this is normal.

---

## 3. Stage rules and booking rules

Stages only move **forward**: New → Engaged → Booked. A later message never moves a lead back.

| Stage | Rule | What the bot does |
| --- | --- | --- |
| **New** | First message from a sender not seen before. Generic messages ("Hi", "I am interested in your product") stay New. | Saves one row and asks: "What do you need help with, and what budget do you have in mind?" |
| **Engaged** | The message shares a **need** or a **budget**. | Says it has options, asks the lead to book a call, and saves the last message. |
| **Booked** | The message contains a **booking request**. A first message can book directly. | Picks a date/time in IST, saves `booking_time`, `booking_link` and `booking_details`, and replies with a confirmation and the link. |

**Need** (`hasNeed` in `lib/chatbot.ts`): a concrete offering word such as `website`, `app`, `CRM`, `software`, `chatbot`, `automation`, `property`, `flat`, `2BHK`, `plot`, `office space`, or a need phrase (`need`, `want`, `looking for`, `interested in`, `would like`, ...) followed by at least one concrete non-filler word. Filler words include "your product", "more info", "the price" and "help", so **"I am interested in your product" stays New**.

**Budget** (`hasBudget`): a number with a money signal — `₹`, `rs`, `inr`, `$`, `k`, `thousand`, `lakh`, `lac`, `crore`, or a word like `budget` / `afford` / `spend` next to a number. "under 50k", "around 1 lakh" and "budget 50000" match. "around 3 pm" is ignored as a time.

**Booking request** (`isBookingRequest`): `book`, `schedule`, `reserve`, `reschedule`, `appointment`, `make a booking`, or `set up a call/meeting/demo/visit`. "I booked a ticket" and "I have a booking question" do **not** match.

**Booking details:**

- The date/time is always **IST (Asia/Kolkata)**. Supported: today, tonight, tomorrow, day after tomorrow, weekday names, dates like `20 Dec` / `20 December 2026`, and times like `4 pm`, `11:30 am`, `16:00`, or "at 4" (read as 4 PM in business hours).
- Default if no date/time is given: **tomorrow at 4:00 PM IST**.
- A time already past today ("today at 9 am" at 3 pm) moves to the next day.
- `BOOKING_LINK` (or the placeholder) is saved as `booking_link` and included in the confirmation.
- `booking_details` is human-readable, for example: `Zoom call — Wed, 16 Dec 2026 at 4:00 PM IST`.
- If a Booked lead asks to book again ("Reschedule to Friday at 5 pm"), the new slot replaces the old one and the stage stays Booked.
- A Booked lead who sends a normal message keeps the saved booking and gets a reminder with the link.

### Example conversation

| Who | Message | CRM result |
| --- | --- | --- |
| Lead | `Hi` | New row: Stage = **New**, first message = "Hi", created time saved. Reply asks need + budget. |
| Lead | `Hiii, I am interested in your product` | Same row, Stage stays **New**. Reply asks need + budget again. |
| Lead | `Looking for something under 50k for my office` | Stage = **Engaged**. Reply offers options and asks to book a call. |
| Lead | `Yes, book a Zoom call for me tomorrow` | Stage = **Booked**. Booking details + link saved. Reply: "Done! Your Zoom call is booked for Wed, 16 Dec 2026 at 4:00 PM IST. …" |

A first message with a clear need or a booking request is evaluated immediately, so it lands on Engaged or Booked in one turn.

---

## 4. Environment variables

Put local values in `.env.local`. On Vercel, add them in **Project → Settings → Environment Variables**. Never commit real secrets.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | For live deployment | empty → PGlite | Postgres connection string (Neon, Supabase, local Postgres). Use a **pooled** URL on Vercel. |
| `PGLITE_DATA_DIR` | No | dev: `.data/pglite`; production without `DATABASE_URL`: in-memory | Local PGlite folder. `memory` forces an in-memory database. |
| `BOOKING_LINK` | Recommended | `https://calendly.com/your-team/intro-call` | Link saved on the lead and sent in confirmations. Replace with your Calendly / Zoom / Google Meet link. |
| `AI_API_KEY` | No | empty | Enables optional AI wording for non-booking replies. Rules work without it. |
| `AI_MODEL` | No | `gpt-4o-mini` | Model name for an OpenAI-compatible API. |
| `AI_BASE_URL` | No | `https://api.openai.com/v1` | Base URL of the Chat Completions API. |
| `WHATSAPP_ACCESS_TOKEN` | For WhatsApp | empty | Meta access token (temporary test token or system user token). |
| `WHATSAPP_PHONE_NUMBER_ID` | For WhatsApp | empty | Phone number ID from the Meta app's WhatsApp API Setup. |
| `WHATSAPP_VERIFY_TOKEN` | For WhatsApp | empty | A random string you choose. Must match the value entered in Meta's webhook form. |
| `WHATSAPP_APP_SECRET` | Recommended for WhatsApp | empty | Meta app secret. When set, POST webhooks must carry a valid `X-Hub-Signature-256`. |
| `WHATSAPP_API_VERSION` | No | `v27.0` | Graph API version in the send URL. |
| `WHATSAPP_GRAPH_BASE_URL` | Tests only | `https://graph.facebook.com` | Used by `npm run test:e2e` to point sends at a local mock. Do not set in production. |
| `ALLOWED_DEV_ORIGINS` | Dev preview only | empty | Comma-separated hostnames (no `https://`) that may load Next.js dev resources, for example a Cloud preview host. Not needed on localhost or Vercel. |

### Optional AI replies

- With `AI_API_KEY` set, the bot calls `POST {AI_BASE_URL}/chat/completions` to reword replies for `New` and `Engaged` messages.
- **Stages and bookings are never decided by AI.** Booking confirmations, reschedules and Booked follow-ups always use the deterministic rule reply.
- If the AI call fails, times out (6 seconds) or returns nothing, the rule reply is used.
- The module uses `fetch`, so any OpenAI-compatible provider works. The rule path is what the unit and end-to-end tests exercise; the AI path was not run against a live provider in this repo because no key was available.

---

## 5. Database setup (Postgres)

`schema.sql` creates one table:

```sql
leads (
  id SERIAL PRIMARY KEY,
  sender_id TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp')),
  phone TEXT,
  name TEXT,
  first_message TEXT NOT NULL,
  last_reply TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'New' CHECK (stage IN ('New', 'Engaged', 'Booked')),
  booking_time TIMESTAMPTZ,
  booking_link TEXT,
  booking_details TEXT,
  message_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
```

1. Create a Postgres database on **Neon**, **Supabase**, or any Postgres host.
2. Copy a pooled connection string (it should include `sslmode=require`).
3. Apply the schema in one of these ways:
   - Paste `schema.sql` into the Neon SQL Editor or Supabase SQL Editor and run it, **or**
   - Run `DATABASE_URL="postgresql://..." npm run db:init` locally.
4. Set `DATABASE_URL` as a Vercel environment variable (Production, Preview and Development as needed).

If `DATABASE_URL` is set, the app uses Postgres. If it is empty, it uses PGlite. **Do not rely on PGlite on Vercel:** the filesystem is read-only/ephemeral, so the fallback runs in memory and data is lost when the instance stops.

When you change `schema.sql`, `npm run dev` and `npm run build` automatically run `npm run schema:sync` to regenerate `lib/schema.ts` for PGlite. Apply the changed SQL to your cloud database yourself.

---

## 6. Connect the WhatsApp test number webhook

Web chat works without any of this. WhatsApp needs a public HTTPS URL, so deploy to Vercel first (or use a tunnel).

1. Go to **developers.facebook.com → My Apps → Create App**, choose the **Business** type, and add the **WhatsApp** product.
2. In **WhatsApp → API Setup**, note the **Phone number ID** and send a test message to your own phone. Add your phone to the recipient list of the test number.
3. Get an access token:
   - Quick test: use the temporary token from API Setup (valid for about 24 hours).
   - Longer demo: create a **System User** in Business Settings, give it access to the app, and generate a token with `whatsapp_business_messaging`.
4. Set these Vercel environment variables and redeploy:
   - `WHATSAPP_ACCESS_TOKEN` = your token
   - `WHATSAPP_PHONE_NUMBER_ID` = the Phone number ID
   - `WHATSAPP_VERIFY_TOKEN` = any random string you choose (for example `leadloop-verify-2026`)
   - `WHATSAPP_APP_SECRET` = App Settings → Basic → App Secret (recommended, enables signature checks)
   - `WHATSAPP_API_VERSION` = `v27.0` (optional)
5. In the Meta app: **WhatsApp → Configuration → Webhook → Edit**.
   - **Callback URL:** `https://<your-vercel-domain>/api/whatsapp`
   - **Verify token:** the same value as `WHATSAPP_VERIFY_TOKEN`
   - Click **Verify and save**. Meta calls `GET /api/whatsapp`; the route returns `hub.challenge` only when the mode and token match.
6. Under **Webhook fields**, subscribe to **messages**.
7. From a phone on the test number's recipient list, send `Hi` on WhatsApp. The flow is:
   - Meta sends a POST to `/api/whatsapp`.
   - The route checks the optional signature, extracts the text, gets the sender's profile name, and calls the same lead flow as web chat.
   - The lead is upserted with `sender_id = "whatsapp:<digits>"` and `phone = "+<digits>"`.
   - The bot reply is sent with `POST https://graph.facebook.com/<version>/<phone-number-id>/messages`.

**What was tested here:** the webhook is proven end-to-end against a local mock Graph API (`npm run test:e2e`), including GET verification, signed POST, booking over WhatsApp, and outbound replies. It was **not** run against a real Meta test number in this repo because no WhatsApp credentials were available. Use the checklist below if a live message does not arrive.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Meta says verification failed / 403 | `WHATSAPP_VERIFY_TOKEN` on Vercel matches the Meta form exactly; redeploy after changing env vars. |
| Webhook POST returns 503 | `WHATSAPP_ACCESS_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set on the deployed environment. |
| Webhook POST returns 403 | `WHATSAPP_APP_SECRET` is wrong. Remove it temporarily or copy the correct App Secret. |
| Lead saved but no WhatsApp reply | Token expired, recipient phone is not on the test number's allowed list, or Graph API returned an error. Check Vercel logs for `[whatsapp] Failed ...`. |
| No POST arrives at all | Subscribe to the **messages** field and confirm the callback URL is your deployed HTTPS `/api/whatsapp`, not localhost. |
| Media messages | Non-text messages get a short "I can only read text messages" reply; no lead is saved for them. |

The integration uses Graph API **v27.0** by default (current at the time of writing) and the endpoint `POST /{version}/{phone-number-id}/messages`. You can change the version with `WHATSAPP_API_VERSION`.

---

## 7. Deploy to Vercel

1. Push this folder to a GitHub repository. `.env*` and `.data/` are ignored; no secrets are in the repo.
2. In Vercel: **Add New → Project → Import** the repository. Framework preset: **Next.js**. Build command: `npm run build`. Output: default.
3. Add environment variables for Production (and Preview if needed):
   - `DATABASE_URL` (required for persistence)
   - `BOOKING_LINK` (your real link)
   - optional: `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`
   - optional: WhatsApp variables from section 6
4. Apply `schema.sql` to your Postgres database (before or right after the first deploy).
5. Deploy and open `https://<your-domain>/` and `https://<your-domain>/crm`.
6. Send a test message in web chat. The CRM row should appear within two seconds. Then configure the WhatsApp webhook with your live domain.

If you deploy **without** `DATABASE_URL`, the app still runs, but the PGlite fallback is in memory on Vercel and each serverless instance has its own data. Use Postgres for the live demo.

---

## 8. API reference

### `POST /api/chat`

```bash
curl -s -X POST http://localhost:3000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"senderId":"web:demo-0001","name":"Asha","message":"Hi"}'
```

- `message` is required (1–4000 characters after trimming).
- `senderId` is optional for the first call. If omitted, the server creates `web:<uuid>` and returns it. Send that same id on later calls to keep one lead.
- `name` is optional. It is saved on the lead and used in the first greeting on WhatsApp or when the visitor types it in the chat page.

The response contains:

```json
{
  "reply": "Hi Asha! Thanks for messaging The Why Company. What do you need help with, and what budget do you have in mind?",
  "replySource": "rules",
  "stage": "New",
  "senderId": "web:demo-0001",
  "lead": { "id": 1, "stage": "New", "firstMessage": "Hi", "...": "..." },
  "booking": null
}
```

### `GET /api/leads`

Returns `{ "leads": [...], "stats": { "total": 5, "new": 1, "engaged": 1, "booked": 3 } }`, newest first, with `Cache-Control: no-store`.

### `GET /api/whatsapp`

Meta verification endpoint: `?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`. Returns the challenge as plain text on success, otherwise 403.

### `POST /api/whatsapp`

Receives Meta's webhook JSON. Returns 200 after processing (or 200 `{ ignored: true }` for status-only payloads). Returns 503 when WhatsApp credentials are missing. Multiple messages in one payload are processed in order.

---

## 9. Project structure

```text
app/
  api/chat/route.ts        web chat endpoint
  api/leads/route.ts       CRM data endpoint
  api/whatsapp/route.ts    WhatsApp GET verification + POST webhook
  crm/page.tsx             /crm page
  globals.css              all styles, responsive
  layout.tsx               fonts, metadata, viewport
  page.tsx                 / chat page
components/
  ChatWidget.tsx           client chat UI + stage tracker
  CrmDashboard.tsx         client CRM table, filters, search, polling
  LogoMark.tsx, SiteHeader.tsx, SiteFooter.tsx
lib/
  ai.ts                    optional AI wording
  chatbot.ts               rule-based brain (stages, need, budget, booking, IST time parsing)
  db.ts                    Postgres / PGlite switch
  leads.ts                 load -> decide -> upsert, list, stats
  schema.ts                generated from schema.sql
  time.ts                  IST date/time helpers
  types.ts                 shared TypeScript types
  whatsapp.ts              webhook parsing, signature, send
scripts/
  e2e.ts                   end-to-end proof
  init-db.ts               apply schema to DATABASE_URL
  sync-schema.mjs          schema.sql -> lib/schema.ts
tests/
  chatbot.test.ts          unit tests
schema.sql                 Postgres schema
screenshots/               reference screenshots from the local demo
WRITE-UP.md                one-page answers to the task questions
DEMO.md                    3-5 minute recording script and screenshot list
```

---

## 10. Limits and honest notes

- The default bot is **rule-based**, not a general assistant. Unusual phrasing can miss a need or a budget; it will ask again rather than guess. The optional AI path improves wording only.
- Booking means the bot has **recorded a requested slot and a link** on the lead. It does not create an event in Google Calendar or Zoom. Replace `BOOKING_LINK` with a real Calendly link to make the link usable.
- Times are in **IST** only.
- Webhook handling is **synchronous** in the request. It is fine for a demo and small volumes, but 500 simultaneous messages would need a queue, idempotency by message id, and per-sender ordering. See `WRITE-UP.md`.
- PGlite is single-process and for local development/tests only.
- No email is sent. No real secrets are in the repo.

---

## 11. Submission pack

- **One-page write-up:** [`WRITE-UP.md`](WRITE-UP.md) — fill in your name and real hours before converting to Google Doc/PDF.
- **Demo recording script + screenshot list:** [`DEMO.md`](DEMO.md).
- **Reference screenshots:** [`screenshots/crm-dashboard.png`](screenshots/crm-dashboard.png) and [`screenshots/chat-flow.png`](screenshots/chat-flow.png). These were taken from the local demo with example leads. For the submission, take your own **before** and **after** CRM screenshots from the live conversation.
- **Code:** this repository. Include your live Vercel URL and GitHub link in the email reply. Do not send passwords, tokens or `.env` files.
