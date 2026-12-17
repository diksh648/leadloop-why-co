# LeadLoop: one-page write-up

**Name:** Diksha Sharma · **The Why Company, Full-Stack / AI Intern, Round 2** · 17 December 2026

**Live app:** https://leadloop-why-co.vercel.app · **CRM:** https://leadloop-why-co.vercel.app/crm · **Code:** https://github.com/diksh648/leadloop-why-co

LeadLoop is a Next.js app with a chat page, a live CRM page, and a WhatsApp Cloud API webhook. One Postgres table holds one row per person. Every message is saved, answered, and moved across stages without any person touching the CRM.

## 1. Which tools did you choose, and why?

- **Next.js with TypeScript on Vercel:** chat page, CRM and server code sit in one project. One push makes it live.
- **Postgres on Neon, with one connection URL:** `sender_id` is unique, so one person can never get two rows. One upsert saves the lead on every message.
- **Rules in `lib/chatbot.ts`:** free, fast, and the same reply every time. An optional AI key only rewords replies and can never change a stage or a booking.
- **WhatsApp Cloud API with plain `fetch`:** the webhook checks Meta's signature, saves the lead, and sends the reply. The code is tested with a fake Meta server. A live Meta test number is not connected yet.

## 2. What rule moves a lead from one stage to the next?

The rules run in this order:

- **New:** the first message from a new sender. The bot saves one row and asks what they need and their budget. "Hi" and "I am interested in your product" stay New.
- **Engaged:** the message shares a need or a budget. A need is a real word (CRM, website, 2BHK) or "I need" / "looking for" plus a real word. A budget is a number with a money sign or unit (₹, rs, k, lakh, crore). The bot replies with options and asks for a call.
- **Booked:** the message has a booking verb (book, schedule, reserve, appointment, "set up a call"). The bot picks an IST slot (default tomorrow, 4:00 PM), saves the time and link, and sends a confirmation. A later message keeps the booking and still gets a reply.

Stages only move forward. A first message with a clear booking request can jump straight to Booked.

## 3. What would break if 500 people messaged at the same time?

The webhook saves the lead and sends the WhatsApp reply before it answers Meta. A slow reply makes Meta retry. Many server functions can also use up the database connections. Two messages from one person at the same time can both read an old row, so the later save can move the stage back. A Meta retry can also be handled twice. **Fix:** answer Meta at once, put messages in a queue, handle one person's messages in order, skip repeated message ids, and use a pooled connection.

## 4. Roughly how much would this cost to run per lead or per month?

On free plans it costs ₹0. Paid hosting and database is about ₹1,700 to ₹3,400 a month. WhatsApp in India is about ₹0.115 per service message after 1,000 free per month, plus 18% GST. At 500 leads with 4 replies each, that is about ₹136. Total: about ₹2,000 to ₹3,500 a month, roughly ₹4 to ₹7 per lead. At 100 leads, fixed costs make it about ₹20 to ₹35 per lead.

## 5. Where did you get stuck, and what did you try?

**Dates:** "tomorrow" in UTC is wrong after midnight IST, and "today at 9 am" is past by 3 pm. I moved all date maths to IST, set 4:00 PM as the default, moved past times to the next day, and tested around midnight. **Word matching:** early rules made "interested in your product" Engaged and "booking question" a new booking. I split filler words from real need words, required a booking verb, and added tests. **One live bug:** after a test lead was Booked, every new message got the same booking line. I changed the Booked rule to reply to the new message and keep the booking, and added tests.

## 6. If a real estate broker used this, what is one thing you would change or add?

Add property matching before booking. After Engaged, ask location, size (2BHK / 3BHK), budget and timeline. Match these against a `properties` table and show 2 or 3 listings. Then book a site visit with the property name saved on the lead. For a broker, the site visit is the real sale moment.

## 7. Roughly how many hours did you spend?

**About 5 hours**, including planning, building, testing, the live deploy and this write-up.
