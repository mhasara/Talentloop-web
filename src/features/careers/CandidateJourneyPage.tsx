import { useState, type FormEvent } from 'react';

import { CareersLayout } from './CareersLayout';
import { lookupCandidateJourney, type CandidateJourney } from './careersApi';

export function CandidateJourneyPage() {
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [journey, setJourney] = useState<CandidateJourney | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      setJourney(await lookupCandidateJourney(reference, email));
    } catch (reason) {
      setJourney(null);
      setError(reason instanceof Error ? reason.message : 'Journey status is unavailable.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <CareersLayout>
      <section className="journey-page">
        <div className="journey-page-intro"><span className="careers-kicker">Candidate journey center</span><h1>Know what happens next.</h1><p>Use the private reference from your application email and the email address you applied with.</p></div>
        {!journey ? <form className="journey-lookup" onSubmit={event => void submit(event)}>
          {error && <p className="career-form-error" role="alert">{error}</p>}
          <label>Application reference<input required placeholder="APP-XXXXXXXXXXXX" value={reference} onChange={event => setReference(event.target.value.toUpperCase())} /></label>
          <label>Email address<input required type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} /></label>
          <button className="career-primary" disabled={loading}>{loading ? 'Checking securely...' : 'View my journey'}</button>
          <small>Your email and reference are used only to find your application. Internal notes and scores stay private.</small>
        </form> : <div className="journey-result">
          <div className="journey-result-heading"><div><span className="careers-kicker">Application {journey.application_reference}</span><h2>Hi {journey.candidate_name}, your application is {journey.stage_label.toLowerCase()}.</h2><p>{journey.vacancy_title} · {journey.location}</p></div><span className="journey-stage">{journey.stage_label}</span></div>
          <div className="journey-next"><strong>What happens next</strong><span>{journey.next_step}</span></div>
          <div className="journey-timeline"><h3>Application timeline</h3>{journey.timeline.map(item => <div className="journey-timeline-item" key={`${item.label}-${item.occurred_at}`}><span className="timeline-dot" aria-hidden="true" /><div><strong>{item.label}</strong><small>{new Date(item.occurred_at).toLocaleDateString()}</small></div></div>)}</div>
          <button type="button" className="journey-reset" onClick={() => setJourney(null)}>Check another application</button>
        </div>}
      </section>
    </CareersLayout>
  );
}
