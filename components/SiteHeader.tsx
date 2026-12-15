import Link from 'next/link';
import LogoMark from './LogoMark';

export default function SiteHeader({ active }: { active: 'chat' | 'crm' }) {
  const isChat = active === 'chat';

  return (
    <header className="site-header">
      <Link href="/" className="brand" aria-label="LeadLoop home">
        <LogoMark size={38} />
        <span className="brand-text">
          <span className="brand-name">LeadLoop</span>
          <span className="brand-tag">Chat → CRM</span>
        </span>
      </Link>

      <div className="header-right">
        <nav className="site-nav" aria-label="Primary">
          <Link href="/" aria-current={isChat ? 'page' : undefined}>
            Chat
          </Link>
          <Link href="/crm" aria-current={!isChat ? 'page' : undefined}>
            CRM
          </Link>
        </nav>
        <Link href={isChat ? '/crm' : '/'} className="header-cta">
          {isChat ? 'Open CRM' : 'Open chat'} <span aria-hidden="true">→</span>
        </Link>
      </div>
    </header>
  );
}
