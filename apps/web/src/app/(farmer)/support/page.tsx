'use client';

import React, { useState } from 'react';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function SupportPage() {
  const { messages } = useLocale();
  const { supportTickets, createSupportTicket } = useFixture();
  const [issue, setIssue] = useState('');
  const [created, setCreated] = useState(false);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!issue.trim()) return;
    createSupportTicket(issue);
    setIssue('');
    setCreated(true);
  };

  return (
    <>
      <h1>{messages.supportHeading}</h1>

      <section className="kr-card">
        <form onSubmit={handleSubmit} className="kr-field">
          <label htmlFor="kr-support-issue">{messages.supportIssueLabel}</label>
          <textarea
            id="kr-support-issue"
            className="kr-textarea"
            value={issue}
            onChange={(e) => setIssue(e.target.value)}
            required
          />
          <button type="submit" className="kr-btn kr-btn-primary kr-btn-full" disabled={!issue.trim()}>
            {messages.supportSubmitCta}
          </button>
        </form>

        {created ? (
          <p role="status" className="kr-quiet">
            {messages.supportTicketCreated}
          </p>
        ) : null}

        {supportTickets.length > 0 ? (
          <ul className="kr-timeline">
            {supportTickets.map((ticket, index) => (
              <li className="kr-quiet" key={`${ticket}_${index}`}>
                {ticket}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
