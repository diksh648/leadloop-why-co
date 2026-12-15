'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatIstClock, formatIstCompact } from '@/lib/time';
import { STAGES, type Lead, type LeadStats, type Stage } from '@/lib/types';
import LogoMark from './LogoMark';

type StageFilter = 'All' | Stage;
type LeadsResponse = { leads: Lead[]; stats: LeadStats };

const FILTERS: StageFilter[] = ['All', ...STAGES];
const EMPTY_STATS: LeadStats = { total: 0, new: 0, engaged: 0, booked: 0 };

function displayName(lead: Lead): string {
  const name = lead.name?.trim();
  if (name) return name;
  if (lead.channel === 'whatsapp') return lead.phone ?? 'WhatsApp lead';
  return 'Web visitor';
}

function displayLink(link: string): string {
  return link.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function countForFilter(filter: StageFilter, stats: LeadStats): number {
  if (filter === 'New') return stats.new;
  if (filter === 'Engaged') return stats.engaged;
  if (filter === 'Booked') return stats.booked;
  return stats.total;
}

export default function CrmDashboard() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [stats, setStats] = useState<LeadStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [filter, setFilter] = useState<StageFilter>('All');
  const [query, setQuery] = useState('');

  const loadLeads = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const response = await fetch('/api/leads', { cache: 'no-store' });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const serverMessage =
          data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error
            : 'The CRM could not be loaded.';
        throw new Error(serverMessage);
      }
      const payload = data as LeadsResponse;
      if (!payload || !Array.isArray(payload.leads)) throw new Error('The server sent an unexpected CRM response.');
      setLeads(payload.leads);
      setStats(payload.stats ?? EMPTY_STATS);
      setLastUpdated(new Date());
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The CRM could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Live refresh: fetch at once, then every 2 seconds while the tab is visible.
  useEffect(() => {
    void loadLeads(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadLeads(false);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [loadLeads]);

  const visibleLeads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((lead) => {
      if (filter !== 'All' && lead.stage !== filter) return false;
      if (!q) return true;
      return [lead.name, lead.phone, lead.firstMessage, lead.lastReply, lead.bookingDetails, lead.bookingLink, `#${lead.id}`].some(
        (value) => (value ?? '').toLowerCase().includes(q),
      );
    });
  }, [leads, filter, query]);

  const hasData = leads.length > 0;
  const isFiltered = filter !== 'All' || query.trim() !== '';

  function clearFilters() {
    setFilter('All');
    setQuery('');
  }

  return (
    <>
      <section className="crm-top" aria-labelledby="crm-title">
        <div>
          <span className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            CRM dashboard
          </span>
          <h1 id="crm-title" className="crm-title">
            Every lead, <em>live.</em>
          </h1>
          <p className="crm-lead">
            Web chats and WhatsApp messages land here by themselves. Newest first.
          </p>
        </div>

        <div className="crm-live-wrap">
          <div className={`live-pill ${error ? 'is-offline' : ''}`}>
            <span className="live-dot" aria-hidden="true" />
            {error ? 'Reconnecting…' : 'Live'}
            <span className="live-sep" aria-hidden="true">
              ·
            </span>
            <span className="live-detail">Refreshes every 2s</span>
          </div>
          <p className="live-updated">
            {lastUpdated ? `Last updated ${formatIstClock(lastUpdated)}` : 'Connecting to the CRM…'}
          </p>
        </div>
      </section>

      <section className="stats-grid" aria-label="Lead counts">
        <article className="stat-card stat-card--total">
          <span className="stat-label">Total leads</span>
          <strong className="stat-value">{stats.total}</strong>
          <span className="stat-hint">Every conversation</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">
            <span className="stat-dot stat-dot--new" aria-hidden="true" />
            New
          </span>
          <strong className="stat-value">{stats.new}</strong>
          <span className="stat-hint">Just messaged</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">
            <span className="stat-dot stat-dot--engaged" aria-hidden="true" />
            Engaged
          </span>
          <strong className="stat-value">{stats.engaged}</strong>
          <span className="stat-hint">Shared a need or budget</span>
        </article>
        <article className="stat-card">
          <span className="stat-label">
            <span className="stat-dot stat-dot--booked" aria-hidden="true" />
            Booked
          </span>
          <strong className="stat-value">{stats.booked}</strong>
          <span className="stat-hint">Asked to book</span>
        </article>
      </section>

      <section className="crm-panel" aria-label="All leads">
        <div className="crm-toolbar">
          <div className="filter-group" role="group" aria-label="Filter by stage">
            {FILTERS.map((item) => (
              <button
                key={item}
                type="button"
                className={`filter-btn ${filter === item ? 'is-active' : ''}`.trim()}
                aria-pressed={filter === item}
                onClick={() => setFilter(item)}
              >
                {item}
                <span className="filter-count">{countForFilter(item, stats)}</span>
              </button>
            ))}
          </div>

          <div className="crm-search">
            <label htmlFor="crm-search" className="sr-only">
              Search leads
            </label>
            <svg className="crm-search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.8" />
              <path d="M16 16L20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              id="crm-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, phone or message…"
              autoComplete="off"
            />
          </div>
        </div>

        {error && hasData ? (
          <div className="crm-error-banner" role="alert">
            <span>{error} Showing the last loaded leads.</span>
            <button type="button" onClick={() => void loadLeads()}>
              Retry now
            </button>
          </div>
        ) : null}

        {loading && !hasData ? (
          <div className="crm-loading" role="status">
            <span className="spinner" aria-hidden="true" />
            Loading leads…
          </div>
        ) : null}

        {!loading && error && !hasData ? (
          <div className="crm-empty" role="alert">
            <h2>Could not load the CRM.</h2>
            <p>{error} Check the database connection, then try again.</p>
            <button type="button" className="primary-btn" onClick={() => void loadLeads(true)}>
              Retry now
            </button>
          </div>
        ) : null}

        {!loading && !error && !hasData ? (
          <div className="crm-empty">
            <span className="crm-empty-mark">
              <LogoMark size={52} />
            </span>
            <h2>No leads yet.</h2>
            <p>
              Open the chat and send &ldquo;Hi&rdquo;. The first lead appears here within two
              seconds.
            </p>
            <Link href="/" className="primary-link">
              Open the chat <span aria-hidden="true">→</span>
            </Link>
          </div>
        ) : null}

        {hasData && visibleLeads.length === 0 ? (
          <div className="crm-empty crm-empty--small">
            <h2>No leads in this view.</h2>
            <p>Try another stage or clear the search.</p>
            <button type="button" className="primary-btn" onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        ) : null}

        {hasData && visibleLeads.length > 0 ? (
          <div className="crm-table-wrap">
            <table className="crm-table">
              <caption className="sr-only">
                Leads with contact, first message, stage, last reply, booking details and created time
              </caption>
              <colgroup>
                <col className="col-lead" />
                <col className="col-first" />
                <col className="col-stage" />
                <col className="col-last" />
                <col className="col-booking" />
                <col className="col-created" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Phone / name</th>
                  <th scope="col">First message</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Last reply</th>
                  <th scope="col">Booking details</th>
                  <th scope="col">Created (IST)</th>
                </tr>
              </thead>
              <tbody>
                {visibleLeads.map((lead) => (
                  <tr key={lead.id}>
                    <td>
                      <div className="lead-cell-name">{displayName(lead)}</div>
                      <div className="lead-cell-meta">
                        <span className={`channel-badge channel-badge--${lead.channel}`}>
                          {lead.channel === 'whatsapp' ? 'WhatsApp' : 'Web'}
                        </span>
                        <span>{lead.phone ?? 'Browser chat'}</span>
                      </div>
                      <div className="lead-cell-id">Lead #{lead.id}</div>
                    </td>
                    <td>
                      <p className="snippet" title={lead.firstMessage}>
                        {lead.firstMessage}
                      </p>
                    </td>
                    <td>
                      <span className={`stage-badge stage-badge--${lead.stage.toLowerCase()}`}>
                        {lead.stage}
                      </span>
                    </td>
                    <td>
                      <p className="snippet snippet--last" title={lead.lastReply}>
                        {lead.lastReply}
                      </p>
                    </td>
                    <td>
                      {lead.bookingDetails ? (
                        <>
                          <p className="booking-details">{lead.bookingDetails}</p>
                          {lead.bookingLink ? (
                            <a
                              className="booking-link"
                              href={lead.bookingLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={lead.bookingLink}
                            >
                              {displayLink(lead.bookingLink)}
                            </a>
                          ) : null}
                        </>
                      ) : (
                        <span className="not-booked">Not booked yet</span>
                      )}
                    </td>
                    <td>
                      <span className="created-cell">{formatIstCompact(lead.createdAt)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="crm-panel-footer">
          <span>
            Showing {visibleLeads.length} of {leads.length} {leads.length === 1 ? 'lead' : 'leads'}
            {isFiltered ? ' (filtered)' : ''}
          </span>
          <span>Stages: New → Engaged → Booked · All times IST</span>
        </div>
      </section>
    </>
  );
}
