import { useState, type FormEvent } from 'react';

import { supabase } from '../../lib/supabase';

function accountErrorMessage(reason: unknown) {
  const message = reason instanceof Error ? reason.message : 'Candidate account could not be created.';
  const normalized = message.toLowerCase();
  if (normalized.includes('error sending confirmation email') || normalized.includes('error sending email')) {
    return 'We could not send your confirmation email. The recruitment administrator needs to configure Supabase Auth email delivery (SMTP). You can also try Google sign-in.';
  }
  if (normalized.includes('email not confirmed')) return 'Confirm your email using the link Supabase sent, then sign in to continue.';
  return message;
}

export function CandidateAccountSignIn({ onSuccess }: { onSuccess: () => Promise<void> | void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'create'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    if (mode === 'create') {
      if (password.length < 8) setError('Choose a password with at least 8 characters.');
      else if (password !== confirmPassword) setError('The account passwords do not match.');
      else {
        const { data, error: signUpError } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: `${window.location.origin}/candidate/dashboard` } });
        if (signUpError) setError(accountErrorMessage(signUpError));
        else if (data.user?.identities?.length === 0) setError('An account already exists for this email. Sign in or reset its password.');
        else if (data.session) await onSuccess();
        else setNotice('Your account was created. Confirm your email, then sign in here.');
      }
    } else {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (signInError) setError(accountErrorMessage(signInError));
      else await onSuccess();
    }
    setBusy(false);
  }

  async function resetPassword() {
    setBusy(true); setError(''); setNotice('');
    if (!email.trim()) { setError('Enter your account email first.'); setBusy(false); return; }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/set-password` });
    if (resetError) setError(accountErrorMessage(resetError));
    else setNotice('A password reset link was sent to your email.');
    setBusy(false);
  }

  async function continueWithGoogle() {
    setBusy(true); setError(''); setNotice('');
    const { error: googleError } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/candidate/dashboard` } });
    if (googleError) { setError(accountErrorMessage(googleError)); setBusy(false); }
  }

  return <form className="journey-lookup candidate-access-form" onSubmit={event => void submit(event)}>
    {error && <p className="career-form-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <label>Email address<input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label>Password<input required type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} /></label>
    {mode === 'create' && <label>Confirm password<input required type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} /></label>}
    <button className="career-primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'create' ? 'Create candidate account' : 'Sign in to candidate account'}</button>
    <div className="auth-divider"><span>or</span></div>
    <button className="google-button" type="button" disabled={busy} onClick={() => void continueWithGoogle()}><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.5-.2-2.2H12v4.3h5.4a4.6 4.6 0 0 1-2 3v2.8h3.5c2-1.9 3.2-4.6 3.2-7.9Z" /><path fill="#34A853" d="M12 22c2.8 0 5.1-.9 6.9-2.5l-3.5-2.8c-1 .7-2.1 1-3.4 1a6 6 0 0 1-5.6-4.1H2.8v2.9A10.4 10.4 0 0 0 12 22Z" /><path fill="#FBBC05" d="M6.4 13.6a6.3 6.3 0 0 1 0-3.9V6.8H2.8a10.2 10.2 0 0 0 0 9.7l3.6-2.9Z" /><path fill="#EA4335" d="M12 5.5c1.5 0 2.9.5 4 1.6l3-3A10 10 0 0 0 2.8 6.8l3.6 2.9A6 6 0 0 1 12 5.5Z" /></svg>Continue with Google</button>
    <div className="candidate-account-actions"><button className="text-button" type="button" disabled={busy} onClick={() => { setMode(mode === 'signin' ? 'create' : 'signin'); setError(''); setNotice(''); }}> {mode === 'signin' ? 'Create an account for an existing application' : 'I already have an account'} </button>{mode === 'signin' && <button className="text-button" type="button" disabled={busy} onClick={() => void resetPassword()}>Forgot password?</button>}</div>
    <small>Your account gives access only to your own candidate applications and evidence.</small>
  </form>;
}
