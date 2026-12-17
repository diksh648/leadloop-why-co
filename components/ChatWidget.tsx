'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { STAGES, type ChatResponse, type Stage } from '@/lib/types';
import LogoMark from './LogoMark';

type ChatMessage = {
  id: number;
  role: 'user' | 'bot';
  text: string;
};

const SENDER_KEY = 'leadloop.senderId';
const NAME_KEY = 'leadloop.name';
const SENDER_RE = /^web:[a-zA-Z0-9_-]{8,80}$/;
const MAX_MESSAGE_LENGTH = 4000;

// Suggestions are messages the visitor can send. They are not bot replies.
const SUGGESTIONS: Record<Stage, string[]> = {
  New: ['I need a website for my office, budget 50k', "I'm just checking your product"],
  Engaged: ['Book a Zoom call tomorrow', 'Book a call for me tomorrow at 4 pm'],
  Booked: [],
};

let nextMessageId = 1;
function messageId(): number {
  nextMessageId += 1;
  return nextMessageId;
}

function createSenderId(): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `web:${random}`;
}

function Linkified({ text }: { text: string }): ReactNode {
  // Split on http(s) links so booking links are clickable. Trailing punctuation
  // stays outside the anchor.
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (!part.startsWith('http')) return part;
        const match = part.match(/^(https?:\/\/[^\s]*?)([.,!?)]*)$/);
        if (!match) return part;
        return (
          <span key={index}>
            <a href={match[1]} target="_blank" rel="noopener noreferrer">
              {match[1]}
            </a>
            {match[2]}
          </span>
        );
      })}
    </>
  );
}

export default function ChatWidget() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [name, setName] = useState('');
  const [senderId, setSenderId] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // One stable browser id per visitor, so repeat messages update the same lead.
  useEffect(() => {
    let id = '';
    try {
      id = window.localStorage.getItem(SENDER_KEY) ?? '';
    } catch {
      // Storage can be blocked. The chat still works; the lead resets on reload.
    }
    if (!SENDER_RE.test(id)) {
      id = createSenderId();
      try {
        window.localStorage.setItem(SENDER_KEY, id);
      } catch {
        // Ignore storage errors.
      }
    }
    setSenderId(id);

    try {
      setName(window.localStorage.getItem(NAME_KEY) ?? '');
    } catch {
      // Ignore storage errors.
    }
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, sending, error]);

  // Start over with a new sender id, so the next message creates a new lead.
  function startNewChat() {
    if (sending) return;
    const id = createSenderId();
    try {
      window.localStorage.setItem(SENDER_KEY, id);
    } catch {
      // Ignore storage errors.
    }
    setSenderId(id);
    setMessages([]);
    setStage(null);
    setInput('');
    setError(null);
  }

  function handleNameChange(value: string) {
    setName(value);
    try {
      if (value.trim()) window.localStorage.setItem(NAME_KEY, value);
      else window.localStorage.removeItem(NAME_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  async function sendMessage(raw: string) {
    const text = raw.trim();
    if (!text || sending || !senderId) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      setError(`Please keep the message under ${MAX_MESSAGE_LENGTH.toLocaleString('en-IN')} characters.`);
      return;
    }

    const optimisticId = messageId();
    setInput('');
    setError(null);
    setSending(true);
    setMessages((previous) => [...previous, { id: optimisticId, role: 'user', text }]);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          senderId,
          name: name.trim() || undefined,
          message: text,
        }),
      });

      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const serverMessage =
          data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error
            : 'Something went wrong. Please try again.';
        throw new Error(serverMessage);
      }

      const payload = data as ChatResponse;
      if (!payload || typeof payload.reply !== 'string' || !payload.lead) {
        throw new Error('The server sent an unexpected reply. Please try again.');
      }

      const botId = messageId();
      setStage(payload.stage);
      setMessages((previous) => [...previous, { id: botId, role: 'bot', text: payload.reply }]);
    } catch (caught) {
      // Remove the unsent bubble and put the text back, so the visitor can retry.
      setMessages((previous) => previous.filter((message) => message.id !== optimisticId));
      setInput(text);
      setError(caught instanceof Error ? caught.message : 'Could not reach the server. Please try again.');
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  const stageIndex = stage ? STAGES.indexOf(stage) : -1;
  const quickReplies = stage && messages.length > 0 && !sending ? SUGGESTIONS[stage] : [];

  return (
    <section className="chat-shell" aria-label="LeadLoop chat">
      <header className="chat-head">
        <span className="bot-avatar">
          <LogoMark size={40} />
        </span>
        <div className="chat-head-copy">
          <div className="chat-head-title">LeadLoop Assistant</div>
          <div className="chat-head-status">
            <span className="status-dot" aria-hidden="true" />
            Online · replies instantly
          </div>
        </div>
        <button
          type="button"
          onClick={startNewChat}
          disabled={sending || !senderId}
          title="Clear this chat and start a new lead"
          style={{
            flex: 'none',
            padding: '6px 10px',
            border: '1px solid var(--line)',
            borderRadius: 999,
            background: 'rgba(255, 253, 248, 0.8)',
            color: 'var(--ink-2)',
            fontFamily: 'inherit',
            fontSize: '0.7rem',
            fontWeight: 650,
            lineHeight: 1,
            cursor: sending || !senderId ? 'not-allowed' : 'pointer',
            opacity: sending || !senderId ? 0.5 : 1,
          }}
        >
          New chat
        </button>
        <span className="chat-head-chip">Live bot</span>
      </header>

      <div
        className="stage-track"
        role="group"
        aria-label={`CRM stage${stage ? `: ${stage}` : ' – waiting for your first message'}`}
      >
        {STAGES.map((step, index) => {
          const state = index === stageIndex ? 'is-active' : index < stageIndex ? 'is-done' : '';
          return (
            <div
              key={step}
              className={`stage-step ${state}`.trim()}
              aria-current={index === stageIndex ? 'step' : undefined}
            >
              <span className="stage-step-index">
                {String(index + 1).padStart(2, '0')}
                {index < stageIndex ? ' ✓' : ''}
              </span>
              <span className="stage-step-name">{step}</span>
            </div>
          );
        })}
      </div>

      <div className="chat-scroll" ref={scrollRef} aria-live="polite" aria-label="Conversation">
        {messages.length === 0 && !sending ? (
          <div className="chat-empty">
            <span className="empty-mark">
              <LogoMark size={50} />
            </span>
            <h2 className="empty-title">Start with a hello.</h2>
            <p className="empty-text">
              Send &ldquo;Hi&rdquo; or type your own message. The reply comes from the live bot, and
              your lead appears in the CRM.
            </p>
            <button
              type="button"
              className="starter-btn"
              onClick={() => void sendMessage('Hi')}
              disabled={!senderId}
            >
              Send &ldquo;Hi&rdquo; <span aria-hidden="true">→</span>
            </button>
          </div>
        ) : null}

        {messages.map((message) => (
          <div key={message.id} className={`msg-row ${message.role === 'user' ? 'is-user' : 'is-bot'}`}>
            {message.role === 'bot' ? (
              <span className="msg-avatar" aria-hidden="true">
                <LogoMark size={26} />
              </span>
            ) : null}
            <div className="msg-bubble">
              {message.role === 'bot' ? <Linkified text={message.text} /> : message.text}
            </div>
          </div>
        ))}

        {sending ? (
          <div className="msg-row is-bot">
            <span className="msg-avatar" aria-hidden="true">
              <LogoMark size={26} />
            </span>
            <div className="msg-bubble typing-bubble" role="status" aria-label="Assistant is typing">
              <span className="typing-dot" aria-hidden="true" />
              <span className="typing-dot" aria-hidden="true" />
              <span className="typing-dot" aria-hidden="true" />
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="chat-error" role="alert">
          {error}
        </div>
      ) : null}

      {quickReplies.length > 0 ? (
        <div className="quick-replies" aria-label="Suggested messages">
          {quickReplies.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="quick-chip"
              onClick={() => void sendMessage(suggestion)}
              disabled={sending || !senderId}
            >
              {suggestion}
            </button>
          ))}
        </div>
      ) : null}

      <div className="composer">
        <div className="identity-row">
          <label htmlFor="visitor-name">Your name</label>
          <input
            id="visitor-name"
            className="name-input"
            type="text"
            value={name}
            onChange={(event) => handleNameChange(event.target.value)}
            placeholder="Optional — saved to the lead"
            maxLength={80}
            autoComplete="name"
          />
        </div>

        <form className="composer-row" onSubmit={handleSubmit}>
          <input
            className="message-input"
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Type your message…"
            aria-label="Your message"
            maxLength={MAX_MESSAGE_LENGTH}
            autoComplete="off"
            enterKeyHint="send"
          />
          <button
            type="submit"
            className="send-btn"
            aria-label="Send message"
            disabled={sending || !input.trim() || !senderId}
          >
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true">
              <path
                d="M4.5 12L19.5 5L15.5 19L11.5 13.5L4.5 12Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path d="M11.5 13.5L19.5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </form>

        <p className="composer-hint" id="composer-hint">
          Live bot replies · Your chat is saved to the CRM automatically.
        </p>
      </div>
    </section>
  );
}
