# LeadLoop — one-page write-up

**Name:** [Your name] · **The Why Company, Full-Stack / AI Intern (Round 2)** · 15 December 2026

I built LeadLoop: a Next.js (App Router, TypeScript) app with a chat page, a live CRM at `/crm`, and a WhatsApp Cloud API webhook. One Postgres table holds one row per person. With no database URL, local dev and tests run the same SQL on PGlite.

## 1. Tools I chose, and why

- **Next.js + TypeScript:** one codebase for chat, CRM and API routes; easy Vercel deploy.
- **Postgres via one `DATABASE_URL` (Neon/Supabase) with `pg`:** a unique `sender_id` and atomic upsert prevent duplicate leads; PGlite is the local fallback.
- **Rules in `lib/chatbot.ts`:** free, predictable, easy to change live. Optional AI only rewords non-booking replies; it cannot change a stage or invent a booking.
- **WhatsApp Cloud API via plain `fetch`:** GET verification, signed POST, save lead, send reply. No extra SDK.

## 2. What moves a lead between stages

- **New:** first message from a new sender; one row saved with first message and time. Generic messages ("Hi", "I am interested in your product") stay New; the bot asks what they need and their budget.
- **Engaged:** the message shares a need or budget. A need is a concrete offering word (CRM, website, 2BHK) or a need phrase ("I need", "looking for", "interested in") plus a concrete non-filler word. A budget is a number with a money signal (₹, rs, k, lakh, crore) or "budget" near a number. The bot offers options and asks for a call.
- **Booked:** the message has a booking verb ("book", "schedule", "reserve", "reschedule", "appointment", "set up a call/demo/visit"). The bot picks an IST slot (default tomorrow, 4:00 PM), saves `booking_time`, `booking_link` from `BOOKING_LINK` and `booking_details`, then confirms with the link.

Stages never move backwards; a first message with a clear need or booking request can land on Engaged or Booked immediately.

## 3. What would break at 500 simultaneous messages?

The POST handler does DB work, optional AI and the WhatsApp send before replying; Meta wants a fast 200, so slowness causes retries. Serverless instances can exhaust Postgres connections without a pooled URL. The read-then-upsert is not a per-sender lock: the unique key stops duplicate rows, but "book" and "hi" together can share a stale row, and the older write can move the stage backwards or replace a booking. A Meta retry can also be processed twice without message-id dedupe.

**Fix:** return 200 at once, enqueue events, process per sender in order, dedupe by message id, pool connections.

## 4. Rough cost per lead or per month

Demo: ₹0 (Vercel Hobby + free Neon/Supabase). Paid hosting and database: roughly $20–$40 per month (₹1,700–₹3,400). WhatsApp India (Meta rate card, 1 October 2026): about ₹0.115 per delivered service message after 1,000 free per number each month, plus 18% GST; 500 leads × 4 replies = 2,000 messages ≈ ₹136 with GST (marketing templates at ~₹0.86 each are avoided). **Rules-only at 500 leads per month: about ₹2,000–₹3,500 total, roughly ₹4–₹7 per lead.** At 100 leads, fixed costs make it ₹20–₹35 per lead. AI is optional and adds a small per-lead amount.

## 5. Where I got stuck, and what I tried

**Dates:** "tomorrow" in UTC is wrong after midnight IST, and "today at 9 am" is past at 3 pm. I moved all date math to the IST calendar, defaulted to 4:00 PM IST, moved past times to the next day, and tested around midnight IST. **Word matching:** early regexes made "I am interested in your product" Engaged and "I have a booking question" a new booking. I separated filler from concrete need words, required a booking verb, and added regression tests. A status-event webhook test then got 403 with signature checks on; the app was right, so I signed the test payload.

## 6. One change for a real estate broker

**Add property matching before booking.** After Engaged, collect location, configuration (2BHK/3BHK), budget and timeline, match against a `properties` table, and reply with 2–3 listings plus "book a site visit". The booking would save the property and visit slot, not a generic call; for a broker, the site visit is the real conversion event.

## 7. Rough hours spent

**Roughly [your number] hours**, including planning, coding, tests, screenshots and this write-up. Replace this with your real time before submitting.
