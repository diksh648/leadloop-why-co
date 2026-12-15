import type { Metadata } from 'next';
import ChatWidget from '@/components/ChatWidget';
import SiteFooter from '@/components/SiteFooter';
import SiteHeader from '@/components/SiteHeader';

export const metadata: Metadata = {
  title: 'Live chat',
  description: 'Message the LeadLoop bot and watch your lead move from New to Booked.',
};

const FLOW_STEPS = [
  {
    number: '01',
    stage: 'New',
    tone: 'new',
    title: 'First message.',
    text: 'A lead is saved once with the first message and the time. Write again and the same row updates.',
  },
  {
    number: '02',
    stage: 'Engaged',
    tone: 'engaged',
    title: 'You share a need or budget.',
    text: 'The bot replies with options and asks for a call. The stage moves to Engaged by itself.',
  },
  {
    number: '03',
    stage: 'Booked',
    tone: 'booked',
    title: 'You ask to book.',
    text: 'The bot confirms a time and link, then saves both on the lead. The stage moves to Booked.',
  },
] as const;

export default function ChatPage() {
  return (
    <div className="site-shell">
      <SiteHeader active="chat" />

      <main className="chat-layout">
        <section className="chat-intro" aria-labelledby="chat-title">
          <span className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            Live demo · Chat → CRM
          </span>
          <h1 id="chat-title" className="chat-title">
            Every chat
            <em>becomes a lead.</em>
          </h1>
          <p className="chat-lead">
            Say hi. The bot saves your lead, asks what you need, and moves it from{' '}
            <strong>New</strong> to <strong>Engaged</strong> to <strong>Booked</strong> — with no one
            touching the CRM.
          </p>
          <ul className="chat-proof" aria-label="Demo facts">
            <li>Real bot replies</li>
            <li>No API keys needed</li>
            <li>WhatsApp-ready</li>
          </ul>
        </section>

        <section className="chat-steps" aria-labelledby="flow-title">
          <h2 id="flow-title" className="flow-heading">
            What happens as you type
          </h2>
          <ol className="flow-list">
            {FLOW_STEPS.map((step) => (
              <li key={step.stage} className="flow-item">
                <span className="flow-num" aria-hidden="true">
                  {step.number}
                </span>
                <span className={`stage-badge stage-badge--${step.tone}`}>{step.stage}</span>
                <p className="flow-text">
                  <strong>{step.title}</strong> {step.text}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <ChatWidget />
      </main>

      <SiteFooter />
    </div>
  );
}
