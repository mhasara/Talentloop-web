import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import './candidate-interview-booking.css';

type Slot = { id: string; start_at: string; end_at: string };
type InterviewRequest = {
  request_id: string;
  application_id: string;
  job_title: string;
  interview_type: string;
  booking_deadline: string;
  duration_minutes?: number;
  timezone: string;
  meeting_type: string;
  location: string | null;
  meeting_url: string | null;
  status: string;
  slots: Slot[];
};

const statusLabel = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
const localDateKey = (iso: string) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const shortTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const longDate = (iso: string) => new Date(iso).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
function remainingTime(deadline: string, now: number) {
  const remaining = Math.max(0, new Date(deadline).getTime() - now);
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds}s`;
}

export function CandidateInterviewBooking({ applicationId }: { applicationId?: string }) {
  const [requests, setRequests] = useState<InterviewRequest[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [selectedDates, setSelectedDates] = useState<Record<string, string>>({});
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [schedule, preferences] = await Promise.all([
      supabase.rpc('candidate_schedule_overview'),
      supabase.from('candidate_preferences').select('automated_voice_contact_consent,timezone').maybeSingle(),
    ]);
    if (schedule.error) { setError('Interview times are temporarily unavailable. Please refresh and try again.'); return; }
    const rows = (schedule.data ?? []) as InterviewRequest[];
    setRequests(applicationId ? rows.filter(item => item.application_id === applicationId) : rows);
    if (preferences.data) setVoiceConsent(Boolean(preferences.data.automated_voice_contact_consent));
  }, [applicationId]);

  /* Loading the external scheduling state is the purpose of this effect. */
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const pending = useMemo(() => requests.filter(item => item.status === 'WAITING_CANDIDATE'), [requests]);
  if (!requests.length && !error) return null;

  async function book(request: InterviewRequest) {
    const slotId = selected[request.request_id];
    if (!slotId) { setError('Choose an interview time before confirming.'); return; }
    setBusy(request.request_id); setError(''); setMessage('');
    const result = await supabase.rpc('book_interview_slot', { p_slot: slotId, p_source: 'WEB' });
    setBusy('');
    if (result.error) { setError(result.error.message || 'That time is no longer available. Choose another time.'); await load(); return; }
    setMessage('Your interview is confirmed. A confirmation has been added below.');
    await load();
  }

  async function respond(requestId: string, action: 'DECLINE' | 'REQUEST_ALTERNATIVE') {
    setBusy(requestId); setError(''); setMessage('');
    const result = await supabase.rpc('respond_to_interview_invitation', { p_request: requestId, p_action: action, p_preference: null });
    setBusy('');
    if (result.error) { setError(result.error.message || 'Your response could not be saved.'); return; }
    setMessage(action === 'DECLINE' ? 'The interview invitation was declined.' : 'HR has been asked to provide different times.');
    await load();
  }

  async function saveConsent(value: boolean) {
    setBusy('consent'); setError('');
    const result = await supabase.rpc('save_voice_contact_consent', { p_consent: value, p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo' });
    setBusy('');
    if (result.error) { setError('Your call preference could not be saved.'); return; }
    setVoiceConsent(value); setMessage('Your contact preference was saved.');
  }

  return (
    <section className="candidate-booking" aria-labelledby="candidate-booking-title">
      <div className="candidate-booking__heading">
        <div><p className="candidate-booking__eyebrow">Action required · Interview</p><h2 id="candidate-booking-title">Book your interview</h2></div>
        {pending.length > 0 && <span className="candidate-booking__count">{pending.length} waiting</span>}
      </div>
      <p className="candidate-booking__intro">Choose a date and an available time. Your booking is only saved after you confirm it.</p>
      {error && <div className="candidate-booking__alert candidate-booking__alert--error" role="alert">{error}</div>}
      {message && <div className="candidate-booking__alert candidate-booking__alert--success" role="status">{message}</div>}

      {requests.map(request => {
        const groups = request.slots.reduce<Record<string, Slot[]>>((result, slot) => {
          const key = localDateKey(slot.start_at); (result[key] ??= []).push(slot); return result;
        }, {});
        const dates = Object.keys(groups).sort();
        const activeDate = selectedDates[request.request_id] ?? dates[0];
        const chosen = request.slots.find(slot => slot.id === selected[request.request_id]);
        const isPending = request.status === 'WAITING_CANDIDATE' && new Date(request.booking_deadline).getTime() > now;
        const isExpiredAwaitingFollowUp = request.status === 'WAITING_CANDIDATE' && !isPending;

        return <article className="candidate-booking__card" key={request.request_id}>
          <header className="candidate-booking__card-header">
            <div><span className="candidate-booking__type">{statusLabel(request.interview_type)}</span><h3>{request.job_title}</h3></div>
            <span className={`candidate-booking__status candidate-booking__status--${isExpiredAwaitingFollowUp ? 'expired' : request.status.toLowerCase()}`}>{isExpiredAwaitingFollowUp ? 'Deadline passed' : statusLabel(request.status)}</span>
          </header>
          <div className="candidate-booking__facts">
            <span>◷ {request.duration_minutes ?? 45} minutes</span><span>◉ {statusLabel(request.meeting_type)}</span><span>◎ {request.timezone}</span>
          </div>

          {isPending && <>
            <div className="candidate-booking__deadline"><strong>Book by</strong><span>{longDate(request.booking_deadline)}, {shortTime(request.booking_deadline)} ({request.timezone})</span><span className="candidate-booking__countdown" aria-live="polite">{remainingTime(request.booking_deadline, now)} remaining</span></div>
            {dates.length ? <div className="candidate-booking__picker">
              <div className="candidate-booking__step"><span>1</span><div><strong>Choose a date</strong><small>Select a day with available times</small></div></div>
              <div className="candidate-booking__dates" role="group" aria-label="Available interview dates">
                {dates.map(dateKey => {
                  const first = groups[dateKey][0]; const date = new Date(first.start_at);
                  return <button type="button" key={dateKey} className={activeDate === dateKey ? 'is-active' : ''} onClick={() => setSelectedDates(value => ({ ...value, [request.request_id]: dateKey }))}>
                    <span>{date.toLocaleDateString([], { weekday: 'short' })}</span><strong>{date.getDate()}</strong><small>{date.toLocaleDateString([], { month: 'short' })}</small>
                  </button>;
                })}
              </div>
              <div className="candidate-booking__step"><span>2</span><div><strong>Choose a time</strong><small>Times are shown in {request.timezone}</small></div></div>
              <div className="candidate-booking__times">
                {(groups[activeDate] ?? []).map(slot => <label key={slot.id} className={selected[request.request_id] === slot.id ? 'is-selected' : ''}>
                  <input type="radio" name={`slot-${request.request_id}`} value={slot.id} checked={selected[request.request_id] === slot.id} onChange={() => setSelected(value => ({ ...value, [request.request_id]: slot.id }))} />
                  <strong>{shortTime(slot.start_at)}</strong><small>until {shortTime(slot.end_at)}</small>
                </label>)}
              </div>
              <div className={`candidate-booking__review ${chosen ? 'has-selection' : ''}`}>
                <div className="candidate-booking__calendar-icon" aria-hidden="true"><span></span><strong>{chosen ? new Date(chosen.start_at).getDate() : '—'}</strong></div>
                <div>{chosen ? <><strong>{longDate(chosen.start_at)}</strong><span>{shortTime(chosen.start_at)} – {shortTime(chosen.end_at)} · {request.timezone}</span></> : <><strong>No time selected</strong><span>Choose one of the available times above.</span></>}</div>
                <button type="button" disabled={!chosen || busy === request.request_id} onClick={() => void book(request)}>{busy === request.request_id ? 'Confirming…' : 'Confirm interview'}</button>
              </div>
            </div> : <div className="candidate-booking__empty">No available times remain. Ask HR for new options below.</div>}
            <details className="candidate-booking__alternatives"><summary>These times do not work for me</summary><div><p>Ask HR to send another set of interview times, or decline this invitation.</p><button type="button" disabled={busy === request.request_id} onClick={() => void respond(request.request_id, 'REQUEST_ALTERNATIVE')}>Request different times</button><button className="candidate-booking__text-button" type="button" disabled={busy === request.request_id} onClick={() => void respond(request.request_id, 'DECLINE')}>Decline invitation</button></div></details>
          </>}

          {isExpiredAwaitingFollowUp && <div className="candidate-booking__empty" role="status">The booking deadline has passed. Please check your email for any scheduling update, or contact HR if you need help.</div>}

          {request.status === 'CONFIRMED' && request.slots[0] && <div className="candidate-booking__confirmed">
            <div className="candidate-booking__calendar-icon" aria-hidden="true"><span></span><strong>{new Date(request.slots[0].start_at).getDate()}</strong></div>
            <div><strong>{longDate(request.slots[0].start_at)}</strong><span>{shortTime(request.slots[0].start_at)} – {shortTime(request.slots[0].end_at)} · {request.timezone}</span>{request.location && <span>{request.location}</span>}</div>
            {request.meeting_url && <a href={request.meeting_url} target="_blank" rel="noreferrer">Open meeting</a>}
          </div>}
        </article>;
      })}

      <details className="candidate-booking__preference"><summary>Scheduling call preference</summary><div><div><strong>Automated interview calls</strong><p>Allow one automated call to confirm a booked interview time or ask for help. This does not affect hiring decisions.</p></div><label className="candidate-booking__switch"><input type="checkbox" checked={voiceConsent} disabled={busy === 'consent'} onChange={event => void saveConsent(event.target.checked)} /><span aria-hidden="true"></span><b>{voiceConsent ? 'Allowed' : 'Off'}</b></label></div></details>
    </section>
  );
}
