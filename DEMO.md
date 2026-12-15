# Demo script and screenshots

Target: a **3–5 minute** screen recording that shows the flow working **live**, plus **two CRM screenshots** (before and after the same conversation).

Do not pre-create the lead you will use in the recording. The CRM row must appear because you send the message live.

---

## Before you record

1. Deploy the app to Vercel with `DATABASE_URL` and a real `BOOKING_LINK` (see README sections 5–7). Open the live `/` and `/crm` URLs once and check the CRM loads with no error.
2. If you have WhatsApp working, connect the test number webhook (README section 6) and add your phone to the test number's recipient list. Send one test message from a **different** sender/phone first if you want to check, then use a clean sender for the recording.
3. Open two browser tabs/windows side by side or switch between them:
   - Tab A: `https://<your-domain>/`
   - Tab B: `https://<your-domain>/crm`
4. Set browser zoom to **100%** (or 90% if the whole CRM table does not fit) and use a desktop-width window (about 1280–1440 px). All six CRM columns should be visible without scrolling sideways: **Phone / name, First message, Stage, Last reply, Booking details, Created (IST)**.
5. Close notifications, personal tabs, bookmarks bar and any `.env` / terminal window that shows secrets.
6. Keep a terminal ready only for showing `npm test` / the e2e summary if you want to include it. Do not show env values.
7. Do one dry run so the timing is comfortable.

**If WhatsApp is not ready:** do the recording with **web chat open on your phone** (the live `/` URL) and say clearly that the WhatsApp webhook is built and covered by the end-to-end test, but the Meta test number is not connected on this deployment. Do not claim a real WhatsApp message arrived if it did not. If WhatsApp **is** ready, use WhatsApp for the live messages, because it earns the 2 bonus points.

---

## The exact messages to send

| Step | Send this | What should happen |
| --- | --- | --- |
| 1 | `Hi` | Lead saved as **New**; bot asks what you need and your budget. |
| 2 (optional) | `Hiii, I am interested in your product` | Same lead, still **New**. Shows generic interest is not a need yet. |
| 3 | `Looking for something under 50k for my office` | Lead moves to **Engaged**; bot offers options and asks to book a call. |
| 4 | `Yes, book a Zoom call for me tomorrow` | Lead moves to **Booked**; bot confirms date/time + link; booking details saved. |

You can type these or use the quick suggestion chips under the bot reply on the web chat page.

---

## Two CRM screenshots to take

Save as `crm-before.png` and `crm-after.png` (or clear names like `01-crm-before.png`, `02-crm-after.png`). Use the **same browser window size** for both. Do not crop out columns.

### Screenshot 1 — Before the conversation

- Take it **before sending `Hi`**, with `/crm` open at full desktop width.
- Show the full page: header, stats cards, filters and the table. The demo sender should **not** be in the table yet.
- If there are other leads from your tests, that is fine. The point is that no lead for this phone/browser exists yet. If you want a very clean screenshot, filter the table by a stage where the demo sender does not appear, or use a fresh database/demo run.
- Label it mentally as: *"Before: no enquiry from +91 98xxx / this browser yet."*

### Screenshot 2 — After the conversation

- Go back to `/crm` **after step 4** (the booking) and wait for the 2-second refresh. Do not reload the page before taking the screenshot if you want to show live refresh; if you do reload, that is okay too.
- The new row must be visible at the top (newest first) with:
  - **Phone / name:** your WhatsApp number + profile name (or your name + "Web" for web chat)
  - **First message:** `Hi`
  - **Stage:** `Booked` (green)
  - **Last reply:** `Yes, book a Zoom call for me tomorrow`
  - **Booking details:** `Zoom call — <day>, <date> at 4:00 PM IST` and the booking link
  - **Created (IST):** the current date and time
- Also show the stats cards at the top: **Total leads** increased by 1 and **Booked** increased by 1.
- Label it mentally as: *"After: one row, Stage = Booked, booking details saved."*

Optional extra (not one of the required two): a screenshot when the lead is **New** after `Hi`, and another when it is **Engaged**, if you want a three-image progression in the email or doc.

> The screenshots in `screenshots/` are reference examples from the local demo, not a substitute for your own before/after run.

---

## 3–5 minute screen recording script

Aim for **4 minutes**. Speak in your own words; this is a guide, not a script to read word for word.

### 0:00–0:25 — What it is

- Show the chat page at `/`.
- "This is LeadLoop, a CRM chatbot I built with Next.js and Postgres. A message creates a lead, the bot asks what the person needs and their budget, and the lead moves from New to Engaged to Booked automatically. I'll show it live and then show the code."

### 0:25–1:15 — Step 1: first message creates a lead (New)

- Send `Hi` from your **phone** (WhatsApp if connected; otherwise web chat on the phone). If you are recording on one device, use the chat input.
- Show the bot reply: "Hi! Thanks for messaging The Why Company. What do you need help with, and what budget do you have in mind?"
- Switch to the `/crm` tab. Within two seconds the new row appears at the top: **Stage = New**, first message `Hi`, your name/number, created time.
- "The row is saved once on the first message. The unique key is the phone number on WhatsApp, or a random browser id for web chat."

### 1:15–1:50 — No duplicate, still New

- Send `Hiii, I am interested in your product`.
- Show the bot asks the same qualifying question again (it is generic interest, not a concrete need yet).
- Switch to CRM: still **one** row for this person, Stage still **New**, last reply updated, first message and created time unchanged.

### 1:50–2:30 — Step 2: need + budget moves to Engaged

- Send `Looking for something under 50k for my office`.
- Show the reply: "Great, we have options in that range. Would you like to book a quick call with our team? ..."
- Switch to CRM: the **same row** is now **Engaged**, last reply updated, stats show Engaged +1.

### 2:30–3:20 — Step 3: booking moves to Booked

- Send `Yes, book a Zoom call for me tomorrow`.
- Show the confirmation: "Done! Your Zoom call is booked for Wed, 16 Dec 2026 at 4:00 PM IST. Here is your link: ... Reply here if you need a different time."
- Click the link once to show it is a real clickable link (optional).
- Switch to CRM: **Stage = Booked**, booking details show the type, date and time, the booking link is saved, last reply is the booking message, Created time unchanged. Wait for the live refresh instead of reloading.
- Say: "The time parser works in IST. If someone asks to reschedule, the same row updates to the new slot and stays Booked."

### 3:20–4:10 — Under the hood (keep it short)

- Open the code and show three things:
  1. `lib/chatbot.ts` — the rule order at the top of the file: booking request → already Booked → need/budget → ask again. Stages only move forward.
  2. `lib/leads.ts` or `schema.sql` — `sender_id` is unique, and saving is `INSERT ... ON CONFLICT DO UPDATE`, so duplicate rows are impossible.
  3. `app/api/whatsapp/route.ts` — GET verification, signed POST, same lead flow, reply through the Graph API.
- Mention: "The default brain is rule-based, so it works with no API key. An optional AI key can reword replies, but AI never decides a stage or a booking."
- Optional 5 seconds: show the end of `npm run test:e2e` with all checks passing. Do not show env values.

### 4:10–4:35 — Close

- "If I had more time, the first thing for scale would be a queue and message-id dedupe; right now the webhook does the work inside the request. For a real estate broker, I would add property matching before booking, so the bot asks location and configuration and offers listings before a site visit."
- "Screenshots of the CRM before and after, the code and the one-page write-up are in the submission. Thank you."

---

## If WhatsApp is connected: what to show

- Show the WhatsApp chat on your phone next to the `/crm` tab.
- Send the same four messages from WhatsApp. Each bot reply should arrive in WhatsApp, and the same row should appear/update in the CRM with a **WHATSAPP** badge, your phone number and your WhatsApp profile name.
- Briefly show the Meta webhook configuration page (callback URL and subscribed `messages` field) if it does not reveal any token or secret. Never show the access token.

## If WhatsApp is not connected

- Say: "The webhook is implemented and tested end-to-end against a mock Graph API; I did not connect a live Meta test number for this recording." That is honest and still shows the working web flow.

---

## Final checks before you submit

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Then confirm:

- [ ] Recording is 3–5 minutes and shows the messages being sent live (not edited-in replies).
- [ ] The CRM row is created live and moves New → Engaged → Booked.
- [ ] Screenshot 1 is before the first message; Screenshot 2 is after the booking, from the same conversation, with all six columns visible.
- [ ] `WRITE-UP.md` has your real name and actual hours, and fits one page as a PDF/Google Doc.
- [ ] No token, password or `.env` content appears in the video, screenshots, repo or shared links.
- [ ] Links are set to "anyone with the link can view".
