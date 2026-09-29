import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';

import { CareersLayout } from './CareersLayout';
import { candidateLocationKey, getPublicVacancies, submitPublicApplication, suggestApplicationDetails, type ApplicationReceipt, type PublicVacancy } from './careersApi';

const initialForm = {
  firstName: '', lastName: '', email: '', phone: '', location: '', education: '',
  currentStatus: 'STUDENT', yearsExperience: '0', availability: '', portfolioUrl: '',
  githubUrl: '', linkedinUrl: '', consent: false, website: '',
};
const smartApplyKey = 'recruitment-system-smart-apply';
type SmartApplyDraft = Omit<typeof initialForm, 'consent' | 'website'>;

export function ApplyPage() {
  const { vacancySlug = '' } = useParams();
  const [vacancy, setVacancy] = useState<PublicVacancy | null>(null);
  const [form, setForm] = useState(initialForm);
  const [cv, setCv] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<ApplicationReceipt | null>(null);
  const [saveForSmartApply, setSaveForSmartApply] = useState(false);
  const [hasSavedDetails, setHasSavedDetails] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState<Awaited<ReturnType<typeof suggestApplicationDetails>> | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(smartApplyKey) ?? 'null') as Partial<SmartApplyDraft> | null;
      const detectedLocation = sessionStorage.getItem(candidateLocationKey);
      if (saved && typeof saved === 'object') {
        setForm(current => ({ ...current, ...saved, location: detectedLocation || saved.location || '', consent: false }));
        setHasSavedDetails(true);
      } else if (detectedLocation) {
        setForm(current => ({ ...current, location: detectedLocation }));
      }
    } catch {
      localStorage.removeItem(smartApplyKey);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getPublicVacancies(vacancySlug)
      .then(rows => { if (active) setVacancy(rows[0] ?? null); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'The role could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vacancySlug]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!cv) { setError('Select your PDF CV before submitting.'); return; }
    if (cv.type !== 'application/pdf' || !cv.name.toLowerCase().endsWith('.pdf') || cv.size > 10 * 1024 * 1024) {
      setError('Your CV must be a PDF no larger than 10 MB.'); return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await submitPublicApplication(vacancySlug, { ...form, cv });
      if (saveForSmartApply) {
        const { consent: _consent, website: _website, ...draft } = form;
        localStorage.setItem(smartApplyKey, JSON.stringify(draft));
      }
      setReceipt(result);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Application could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  }

  async function autofillFromCv() {
    if (!cv) { setError('Choose your PDF CV before using autofill.'); return; }
    if (cv.type !== 'application/pdf' || !cv.name.toLowerCase().endsWith('.pdf') || cv.size > 10 * 1024 * 1024) {
      setError('Your CV must be a PDF no larger than 10 MB.'); return;
    }
    setSuggesting(true);
    setError('');
    try {
      setSuggestions(await suggestApplicationDetails(cv));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'CV autofill could not be completed.');
    } finally { setSuggesting(false); }
  }

  function applySuggestions() {
    if (!suggestions) return;
    const next = { ...form };
    for (const [key, value] of Object.entries(suggestions.suggestions)) {
      if (!(key in next) || key === 'consent' || key === 'website' || key === 'location' || value === undefined) continue;
      const draft = next as unknown as Record<string, string>;
      draft[key] = String(value);
    }
    setForm(next);
    setSuggestions(null);
  }

  if (receipt) return (
    <CareersLayout>
      <section className="application-success">
        <span className="success-check" aria-hidden="true">✓</span>
        <span className="careers-kicker">Application received</span>
        <h1>Thank you for applying.</h1>
        <p>Your application for <strong>{receipt.vacancy_title}</strong> is now in the recruitment queue.</p>
        <div className="application-reference"><span>Your private reference</span><strong>{receipt.application_reference}</strong></div>
        <p className="reference-help">Save this reference and use it with your email to follow your application in the Candidate Journey Center.</p>
        <div className="success-actions"><Link className="career-primary" to="/candidate-journey">Open Journey Center</Link><Link className="success-secondary" to="/careers">Browse more positions</Link></div>
        {receipt.email_sent === false && <p className="receipt-delivery-warning" role="status">Your application was saved, but the confirmation email could not be sent. Keep the reference above and contact the recruitment team.</p>}
      </section>
    </CareersLayout>
  );

  return (
    <CareersLayout>
      {loading ? <div className="career-state career-page-state" role="status"><span className="career-loader" />Loading application…</div>
        : !vacancy ? <div className="career-state career-page-state"><strong>This role is not accepting applications.</strong><Link to="/careers">Browse open positions</Link></div>
          : <section className="application-layout">
            <aside className="application-summary">
              <Link className="back-link" to={`/careers/${vacancy.slug}`}>← Back to role</Link>
              <span className="job-department">{vacancy.department}</span>
              <h1>{vacancy.title}</h1>
              <p>{vacancy.location} · {vacancy.employment_type.replaceAll('_', ' ').toLowerCase()}</p>
              <div className="privacy-note"><strong>Your information stays private</strong><span>Your CV is stored in private storage and is available only to authorized recruitment staff.</span></div>
            </aside>
            <form className="candidate-application" onSubmit={event => void submit(event)}>
              <div><span className="careers-kicker">Quick apply</span><h2>Review your application</h2><p>Start with saved details or your CV, then only fill what is missing.</p></div>
              <div className="quick-apply-guide" aria-label="Quick apply steps"><span><b>1</b><strong>Profile</strong><small>{hasSavedDetails ? 'Saved details loaded' : 'Add your basics'}</small></span><span><b>2</b><strong>CV assist</strong><small>Suggest details from your PDF</small></span><span><b>3</b><strong>Review & send</strong><small>You stay in control</small></span></div>
              {hasSavedDetails && <div className="smart-apply-note"><strong>Smart Apply details loaded</strong><span>Review the saved details before submitting. Your CV and consent are never stored in this browser.</span><button type="button" onClick={() => { localStorage.removeItem(smartApplyKey); setHasSavedDetails(false); setForm(initialForm); }}>Clear saved details</button></div>}
              {error && <p className="career-form-error" role="alert">{error}</p>}
              <div className="candidate-field-grid">
                <label>First name *<input required maxLength={80} autoComplete="given-name" value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} /></label>
                <label>Last name *<input required maxLength={80} autoComplete="family-name" value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} /></label>
                <label>Email *<input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
                <label>Phone *<input required type="tel" minLength={7} maxLength={30} autoComplete="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label>
                <label className="field-wide">Location *<input required minLength={2} maxLength={160} autoComplete="address-level2" placeholder="City, country" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} /></label>
                <label className="field-wide">Education *<textarea required minLength={2} maxLength={5000} rows={4} placeholder="Qualification, institution and current year or completion date" value={form.education} onChange={e => setForm({ ...form, education: e.target.value })} /></label>
                <label>Current status *<select value={form.currentStatus} onChange={e => setForm({ ...form, currentStatus: e.target.value })}><option value="STUDENT">Student</option><option value="EMPLOYED">Employed</option><option value="SELF_EMPLOYED">Self-employed</option><option value="UNEMPLOYED">Not currently employed</option><option value="OTHER">Other</option></select></label>
                <label>Years of experience *<input required type="number" min="0" max="60" step="0.5" value={form.yearsExperience} onChange={e => setForm({ ...form, yearsExperience: e.target.value })} /></label>
                <label className="field-wide">Availability *<input required minLength={2} maxLength={160} placeholder="For example: Immediately or after 30 days" value={form.availability} onChange={e => setForm({ ...form, availability: e.target.value })} /></label>
                <label>Portfolio URL<input type="url" maxLength={500} placeholder="https://" value={form.portfolioUrl} onChange={e => setForm({ ...form, portfolioUrl: e.target.value })} /></label>
                <label>GitHub URL<input type="url" maxLength={500} placeholder="https://github.com/…" value={form.githubUrl} onChange={e => setForm({ ...form, githubUrl: e.target.value })} /></label>
                <label className="field-wide">LinkedIn URL<input type="url" maxLength={500} placeholder="https://linkedin.com/in/…" value={form.linkedinUrl} onChange={e => setForm({ ...form, linkedinUrl: e.target.value })} /></label>
                <label className="field-wide file-field">CV (PDF, maximum 10 MB) *<input required type="file" accept="application/pdf,.pdf" onChange={e => { setCv(e.target.files?.[0] ?? null); setSuggestions(null); }} /><span>{cv ? `${cv.name} · ${(cv.size / 1024 / 1024).toFixed(2)} MB` : 'Choose your CV file'}</span></label>
                <div className="field-wide cv-copilot"><div><strong>Let your CV do the typing</strong><span>We extract explicit details from your PDF and show a draft for your review. Nothing is applied automatically.</span></div><button type="button" onClick={() => void autofillFromCv()} disabled={suggesting || !cv}>{suggesting ? 'Reading CV…' : 'Fill from my CV'}</button></div>
                {suggestions && <div className="field-wide suggestion-review"><strong>Review CV suggestions</strong><span>Nothing is applied automatically. Check each value before accepting this draft.</span><div className="suggestion-list">{Object.entries(suggestions.suggestions).map(([field, value]) => <div key={field}><span>{field.replace(/([A-Z])/g, ' $1')}</span><strong>{String(value)}</strong></div>)}</div>{suggestions.evidence.length > 0 && <details><summary>Show supporting CV evidence</summary><ul>{suggestions.evidence.map(item => <li key={`${item.field}-${item.quote}`}><strong>{item.field}:</strong> “{item.quote}”</li>)}</ul></details>}<div className="suggestion-actions"><button type="button" onClick={applySuggestions}>Use selected draft</button><button type="button" onClick={() => setSuggestions(null)}>Dismiss</button></div></div>}
                <label className="consent-field field-wide"><input required type="checkbox" checked={form.consent} onChange={e => setForm({ ...form, consent: e.target.checked })} /><span>I consent to the use of my submitted information for recruitment and understand it will be handled according to the recruitment privacy policy. *</span></label>
                <label className="consent-field field-wide"><input type="checkbox" checked={saveForSmartApply} onChange={e => setSaveForSmartApply(e.target.checked)} /><span>Save these details on this device for faster applications. CV and consent will not be saved.</span></label>
                <label className="career-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} /></label>
              </div>
              <button className="career-primary career-submit" disabled={submitting}>{submitting ? 'Submitting securely…' : 'Submit application'}</button>
            </form>
          </section>}
    </CareersLayout>
  );
}

