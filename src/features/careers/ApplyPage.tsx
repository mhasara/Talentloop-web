import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { CareersLayout } from './CareersLayout';
import { supabase } from '../../lib/supabase';
import { candidateLocationKey, getPublicVacancies, submitPublicApplication, suggestApplicationDetails, type ApplicationSuggestion, type PublicVacancy } from './careersApi';
import { CvParsePreview, type CvCorrections } from './CvParsePreview';
import { AvailabilitySelect } from './AvailabilitySelect';

const initialForm = {
  firstName: '', lastName: '', email: '', phone: '', location: '', education: '',
  currentStatus: 'STUDENT', yearsExperience: '0', availability: '', portfolioUrl: '',
  githubUrl: '', linkedinUrl: '', consent: false, website: '',
};
const smartApplyKey = 'recruitment-system-smart-apply';
type SmartApplyDraft = Omit<typeof initialForm, 'consent' | 'website'>;

function createCvCorrections(draft: ApplicationSuggestion): CvCorrections {
  const s = draft.suggestions;
  return {
    firstName:String(s.firstName ?? ''),lastName:String(s.lastName ?? ''),phone:String(s.phone ?? ''),
    education:String(s.education ?? ''),currentStatus:String(s.currentStatus ?? ''),
    yearsExperience:String(s.yearsExperience ?? ''),availability:String(s.availability ?? ''),
    portfolioUrl:String(s.portfolioUrl ?? ''),githubUrl:String(s.githubUrl ?? ''),linkedinUrl:String(s.linkedinUrl ?? ''),
    summary:draft.preview.summary,experience:draft.preview.experience,skills:draft.preview.skills,
    projects:draft.preview.projects,certifications:draft.preview.certifications,
    technologies:draft.preview.technologies,achievements:draft.preview.achievements,
  };
}

function accountErrorMessage(reason: unknown) {
  const message = reason instanceof Error ? reason.message : 'Candidate account could not be created.';
  const normalized = message.toLowerCase();
  if (normalized.includes('error sending confirmation email') || normalized.includes('error sending email')) {
    return 'We could not send your confirmation email. The recruitment administrator needs to configure Supabase Auth email delivery (SMTP) before email sign-up can continue. You can also try Google sign-in.';
  }
  if (normalized.includes('email not confirmed')) return 'Confirm your email using the link Supabase sent, then sign in to continue.';
  if (normalized.includes('provider is not enabled') || normalized.includes('unsupported provider')) return 'Google sign-in is not configured correctly for this project. Please use email sign-in or contact the recruitment administrator.';
  return message;
}

function loadSavedDraft() {
  try {
    const saved = JSON.parse(localStorage.getItem(smartApplyKey) ?? 'null') as Partial<SmartApplyDraft> | null;
    const detectedLocation = sessionStorage.getItem(candidateLocationKey);
    return {
      form: { ...initialForm, ...(saved && typeof saved === 'object' ? saved : {}), location: detectedLocation || saved?.location || '', consent: false },
      hasSavedDetails: Boolean(saved && typeof saved === 'object'),
    };
  } catch {
    localStorage.removeItem(smartApplyKey);
    return { form: initialForm, hasSavedDetails: false };
  }
}

export function ApplyPage() {
  const { vacancySlug = '' } = useParams();
  const navigate = useNavigate();
  const [vacancy, setVacancy] = useState<PublicVacancy | null>(null);
  const [savedDraft] = useState(loadSavedDraft);
  const [form, setForm] = useState(savedDraft.form);
  const [cv, setCv] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [saveForSmartApply, setSaveForSmartApply] = useState(false);
  const [hasSavedDetails, setHasSavedDetails] = useState(savedDraft.hasSavedDetails);
  const [suggesting, setSuggesting] = useState(false);
  const [cvPreviewError, setCvPreviewError] = useState('');
  const [suggestions, setSuggestions] = useState<Awaited<ReturnType<typeof suggestApplicationDetails>> | null>(null);
  const [corrections, setCorrections] = useState<CvCorrections | null>(null);
  const [confirmedDraft, setConfirmedDraft] = useState<ApplicationSuggestion | null>(null);
  const [adaptiveAnswers, setAdaptiveAnswers] = useState<Record<string,string>>({});
  const parseRequest = useRef(0);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accountReady, setAccountReady] = useState(false);
  const [accountMode, setAccountMode] = useState<'create' | 'signin'>('create');
  const [accountNotice, setAccountNotice] = useState('');

  useEffect(() => {
    let active = true;
    void getPublicVacancies(vacancySlug)
      .then(rows => { if (active) setVacancy(rows[0] ?? null); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'The role could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vacancySlug]);

  useEffect(() => {
    let active = true;
    const applyUser = (email: string | undefined) => {
      if (!active || !email) return;
      setForm(current => ({ ...current, email: email.toLowerCase() }));
      setAccountReady(true);
    };
    void supabase.auth.getUser().then(({ data }) => applyUser(data.user?.email));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => applyUser(session?.user.email));
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!cv) { setError('Select your PDF CV before submitting.'); return; }
    if (cv.type !== 'application/pdf' || !cv.name.toLowerCase().endsWith('.pdf') || cv.size > 10 * 1024 * 1024) {
      setError('Your CV must be a PDF no larger than 10 MB.'); return;
    }
    setSubmitting(true);
    setError('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email || user.email.toLowerCase() !== form.email.trim().toLowerCase()) throw new Error('Sign in to your candidate account before submitting an application.');
      await submitPublicApplication(vacancySlug, { ...form, cv }, confirmedDraft && corrections ? {
        draftId:confirmedDraft.draftId,
        corrections:{...corrections,firstName:form.firstName,lastName:form.lastName,phone:form.phone,
          education:form.education,currentStatus:form.currentStatus,yearsExperience:form.yearsExperience,
          availability:form.availability,portfolioUrl:form.portfolioUrl,githubUrl:form.githubUrl,linkedinUrl:form.linkedinUrl},
        answers:confirmedDraft.adaptiveQuestions.filter(item=>adaptiveAnswers[item.requirementId]?.trim())
          .map(item=>({requirementId:item.requirementId,answer:adaptiveAnswers[item.requirementId].trim()})),
      } : undefined);
      if (saveForSmartApply) {
        const { consent: _consent, website: _website, ...draft } = form;
        localStorage.setItem(smartApplyKey, JSON.stringify(draft));
      }
      navigate('/candidate/dashboard', { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Application could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  }

  async function continueWithAccount(event: FormEvent) {
    event.preventDefault(); setError(''); setAccountNotice('');
    const email = form.email.trim().toLowerCase();
    if (!email) { setError('Enter your email address to create or sign in to a candidate account.'); return; }
    setSubmitting(true);
    try {
      if (accountMode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        setAccountReady(true);
      } else {
        if (password.length < 8) throw new Error('Create a password with at least 8 characters.');
        if (password !== confirmPassword) throw new Error('The account passwords do not match.');
        const { data, error: signUpError } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/apply/${vacancySlug}` } });
        if (signUpError) throw signUpError;
        if (data.user?.identities?.length === 0) throw new Error('An account already exists for this email. Select “Sign in instead”.');
        if (data.session) setAccountReady(true);
        else setAccountNotice('Check your email to confirm your account. The confirmation link returns you to this application.');
      }
    } catch (reason) { setError(accountErrorMessage(reason)); }
    finally { setSubmitting(false); }
  }

  async function continueWithGoogle() {
    setError(''); setAccountNotice(''); setSubmitting(true);
    const { error: googleError } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/apply/${vacancySlug}` } });
    if (googleError) { setError(accountErrorMessage(googleError)); setSubmitting(false); }
  }

  async function resendConfirmation() {
    const email = form.email.trim().toLowerCase();
    if (!email) { setError('Enter your email address before requesting a confirmation link.'); return; }
    setSubmitting(true); setError(''); setAccountNotice('');
    const { error: resendError } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${window.location.origin}/apply/${vacancySlug}` } });
    if (resendError) setError(accountErrorMessage(resendError));
    else setAccountNotice('A new confirmation link was sent. Open it, then return here to continue your application.');
    setSubmitting(false);
  }

  async function autofillFromCv(selectedCv: File | null = cv) {
    const requestId = ++parseRequest.current;
    if (!selectedCv) { setCvPreviewError('Choose your PDF CV before using the preview.'); return; }
    if (selectedCv.type !== 'application/pdf' || !selectedCv.name.toLowerCase().endsWith('.pdf') || selectedCv.size > 10 * 1024 * 1024) {
      setCvPreviewError('Your CV must be a PDF no larger than 10 MB.'); return;
    }
    setSuggesting(true);
    setCvPreviewError('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email_confirmed_at) throw new Error('Confirm your candidate account before using CV autofill.');
      if (user.email?.toLowerCase() !== form.email.trim().toLowerCase()) throw new Error('Sign in with the same email address used in this application.');
      const draft = await suggestApplicationDetails(selectedCv,vacancySlug);
      if (requestId === parseRequest.current) { setSuggestions(draft); setCorrections(createCvCorrections(draft)); setConfirmedDraft(null); setAdaptiveAnswers({}); }
    } catch (reason) {
      if (requestId === parseRequest.current) setCvPreviewError(reason instanceof Error ? reason.message : 'CV autofill could not be completed.');
    } finally { if (requestId === parseRequest.current) setSuggesting(false); }
  }

  function applySuggestions() {
    if (!suggestions || !corrections) return;
    const next = { ...form };
    for (const [key, value] of Object.entries(corrections)) {
      if (!(key in next) || key === 'consent' || key === 'website' || key === 'location' || key === 'email' || typeof value !== 'string' || !value.trim()) continue;
      const draft = next as unknown as Record<string, string>;
      draft[key] = String(value);
    }
    setForm(next);
    setConfirmedDraft(suggestions);
    setSuggestions(null);
  }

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
            {!accountReady ? <form className="candidate-application candidate-account-start" onSubmit={event => void continueWithAccount(event)}>
              <div><span className="careers-kicker">Step 1 of 2</span><h2>Create your candidate account</h2><p>Create an account first. Your account securely keeps your applications, evidence, assessments, and updates together.</p></div>
              {error && <p className="career-form-error" role="alert">{error}</p>}{accountNotice && <p className="smart-apply-note" role="status">{accountNotice}</p>}
              <div className="candidate-field-grid"><label className="field-wide">Email address *<input required type="email" maxLength={254} autoComplete="email" value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} /></label><label>Password *<input required minLength={8} type="password" autoComplete={accountMode === 'create' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} /></label>{accountMode === 'create' && <label>Confirm password *<input required minLength={8} type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} /></label>}</div>
              <button className="career-primary career-submit" disabled={submitting}>{submitting ? 'Please wait…' : accountMode === 'create' ? 'Create account and continue' : 'Sign in and continue'}</button>
              <div className="auth-divider"><span>or</span></div><button className="google-button" type="button" disabled={submitting} onClick={() => void continueWithGoogle()}><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.5-.2-2.2H12v4.3h5.4a4.6 4.6 0 0 1-2 3v2.8h3.5c2-1.9 3.2-4.6 3.2-7.9Z" /><path fill="#34A853" d="M12 22c2.8 0 5.1-.9 6.9-2.5l-3.5-2.8c-1 .7-2.1 1-3.4 1a6 6 0 0 1-5.6-4.1H2.8v2.9A10.4 10.4 0 0 0 12 22Z" /><path fill="#FBBC05" d="M6.4 13.6a6.3 6.3 0 0 1 0-3.9V6.8H2.8a10.2 10.2 0 0 0 0 9.7l3.6-2.9Z" /><path fill="#EA4335" d="M12 5.5c1.5 0 2.9.5 4 1.6l3-3A10 10 0 0 0 2.8 6.8l3.6 2.9A6 6 0 0 1 12 5.5Z" /></svg>Continue with Google</button>
              <div className="candidate-account-actions"><button className="text-button" type="button" disabled={submitting} onClick={() => void resendConfirmation()}>Resend confirmation email</button><button className="text-button" type="button" onClick={() => { setAccountMode(accountMode === 'create' ? 'signin' : 'create'); setError(''); setAccountNotice(''); }}>{accountMode === 'create' ? 'Already have a candidate account? Sign in' : 'Need an account? Create one'}</button></div>
            </form> : <form className="candidate-application" onSubmit={event => void submit(event)}>
              <div><span className="careers-kicker">Quick apply</span><h2>Review your application</h2><p>Start with saved details or your CV, then only fill what is missing.</p></div>
              <div className="quick-apply-guide" aria-label="Quick apply steps"><span><b>1</b><strong>Profile</strong><small>{hasSavedDetails ? 'Saved details loaded' : 'Add your basics'}</small></span><span><b>2</b><strong>CV assist</strong><small>Suggest details from your PDF</small></span><span><b>3</b><strong>Review & send</strong><small>You stay in control</small></span></div>
              {hasSavedDetails && <div className="smart-apply-note"><strong>Smart Apply details loaded</strong><span>Review the saved details before submitting. Your CV and consent are never stored in this browser.</span><button type="button" onClick={() => { localStorage.removeItem(smartApplyKey); setHasSavedDetails(false); setForm(initialForm); }}>Clear saved details</button></div>}
              {error && <p className="career-form-error" role="alert">{error}</p>}
              <div className="cv-upload-step">
                <span className="careers-kicker">Start with your CV</span>
                <label className="file-field">CV (PDF, maximum 10 MB) *<input required type="file" accept="application/pdf,.pdf" onChange={e => { const selected=e.target.files?.[0] ?? null; parseRequest.current++; setCv(selected); setSuggesting(false); setError(''); setCvPreviewError(''); setSuggestions(null); setCorrections(null); setConfirmedDraft(null); setAdaptiveAnswers({}); if(selected) void autofillFromCv(selected); }} /><span>{cv ? `${cv.name} · ${(cv.size / 1024 / 1024).toFixed(2)} MB` : 'Choose your CV file'}</span></label>
                <p>We will show what we understood before you send the application. Your original PDF stays unchanged.</p>
                {suggesting && <p className="cv-preview-progress" role="status">Reading your CV and checking the extracted details…</p>}
                {cvPreviewError && <div className="cv-preview-recovery" role="alert"><strong>We could not prepare a reliable preview.</strong><p>{cvPreviewError}</p><p>Your PDF is still selected and will be attached when you submit. You can complete the fields below yourself.</p></div>}
                <div className="cv-upload-actions"><button type="button" onClick={() => void autofillFromCv()} disabled={suggesting || !cv}>{suggesting ? 'Reading CV…' : cvPreviewError ? 'Try preview again' : 'Refresh CV preview'}</button>{cvPreviewError && <button type="button" onClick={() => document.getElementById('application-first-name')?.focus()}>Continue manually</button>}</div>
              </div>
              {suggestions && corrections && <CvParsePreview draft={suggestions} corrections={corrections} onChange={setCorrections} onConfirm={applySuggestions} onDismiss={()=>{setSuggestions(null);setCorrections(null);}} />}
              {confirmedDraft && <div className="adaptive-application"><span className="careers-kicker">Adaptive evidence application</span><h3>Only what remains unclear</h3><p>We pre-filled what your CV explained. These short, optional answers can help HR understand important areas that were less clear.</p>{confirmedDraft.adaptiveQuestions.length ? confirmedDraft.adaptiveQuestions.map((item,index)=><label key={item.requirementId}><strong>{index+1}. {item.question}</strong><small>{item.why}</small><textarea rows={3} maxLength={1200} value={adaptiveAnswers[item.requirementId]??''} onChange={event=>setAdaptiveAnswers(current=>({...current,[item.requirementId]:event.target.value}))} placeholder="Add a brief example, or leave blank and continue" /></label>) : <p>No extra questions are needed from this CV preview.</p>}</div>}
              <div className="application-details-heading"><span className="careers-kicker">Review and complete</span><h3>Your application details</h3><p>Confirm any details filled from your CV and add what is missing.</p></div>
              <div className="candidate-field-grid">
                <label>First name *<input id="application-first-name" required maxLength={80} autoComplete="given-name" value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} /></label>
                <label>Last name *<input required maxLength={80} autoComplete="family-name" value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} /></label>
                <label>Email *<input required type="email" maxLength={254} autoComplete="email" value={form.email} readOnly /></label>
                <label>Phone *<input required type="tel" minLength={7} maxLength={30} autoComplete="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label>
                <label className="field-wide">Location *<input required minLength={2} maxLength={160} autoComplete="address-level2" placeholder="City, country" value={form.location} onChange={e => setForm({ ...form, location: e.target.value })} /></label>
                <label className="field-wide">Education *<textarea required minLength={2} maxLength={5000} rows={4} placeholder="Qualification, institution and current year or completion date" value={form.education} onChange={e => setForm({ ...form, education: e.target.value })} /></label>
                <label>Current status *<select value={form.currentStatus} onChange={e => setForm({ ...form, currentStatus: e.target.value })}><option value="STUDENT">Student</option><option value="EMPLOYED">Employed</option><option value="SELF_EMPLOYED">Self-employed</option><option value="UNEMPLOYED">Not currently employed</option><option value="OTHER">Other</option></select></label>
                <label>Years of experience *<input required type="number" min="0" max="60" step="0.5" value={form.yearsExperience} onChange={e => setForm({ ...form, yearsExperience: e.target.value })} /></label>
                <label className="field-wide">Availability *<AvailabilitySelect required value={form.availability} onChange={availability => setForm(current => ({ ...current, availability }))} /></label>
                <label>Portfolio URL<input type="url" maxLength={500} placeholder="https://" value={form.portfolioUrl} onChange={e => setForm({ ...form, portfolioUrl: e.target.value })} /></label>
                <label>GitHub URL<input type="url" maxLength={500} placeholder="https://github.com/…" value={form.githubUrl} onChange={e => setForm({ ...form, githubUrl: e.target.value })} /></label>
                <label className="field-wide">LinkedIn URL<input type="url" maxLength={500} placeholder="https://linkedin.com/in/…" value={form.linkedinUrl} onChange={e => setForm({ ...form, linkedinUrl: e.target.value })} /></label>
                <label className="consent-field field-wide"><input required type="checkbox" checked={form.consent} onChange={e => setForm({ ...form, consent: e.target.checked })} /><span>I consent to the use of my submitted information for recruitment and understand it will be handled according to the recruitment privacy policy. *</span></label>
                <label className="consent-field field-wide"><input type="checkbox" checked={saveForSmartApply} onChange={e => setSaveForSmartApply(e.target.checked)} /><span>Save these details on this device for faster applications. CV and consent will not be saved.</span></label>
                <label className="career-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={form.website} onChange={e => setForm({ ...form, website: e.target.value })} /></label>
              </div>
              <button className="career-primary career-submit" disabled={submitting}>{submitting ? 'Submitting securely…' : 'Submit application'}</button>
            </form>}
          </section>}
    </CareersLayout>
  );
}

