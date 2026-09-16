import { rolePath } from '../../lib/roles';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';

import { useAuth } from '../../components/auth/AuthContext';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { supabase } from '../../lib/supabase';

export function SetPasswordPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return <Navigate to="/login" replace />;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 12) return setError('Use at least 12 characters for your password.');
    if (password !== confirmation) return setError('The passwords do not match.');
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) return setError(updateError.message);
    navigate(profile ? rolePath(profile.role) : '/', { replace: true });
  }

  return (
    <main className="auth-action-page">
      <div className="auth-action-brand"><span className="mini-mark">∞</span> Recruitment System</div>
      <section className="auth-action-card password-card">
        <span className="secure-label">Secure account setup</span>
        <h1>Create your password</h1>
        <p>Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}. Choose a strong password to finish setting up your Recruitment System account.</p>
        <form className="action-form" onSubmit={(event) => void submit(event)}>
          <label>Password<PasswordInput autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} /></label>
          <small>Use 12 or more characters. A unique passphrase works well.</small>
          <label>Confirm password<PasswordInput autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required minLength={12} /></label>
          {error && <p className="form-message error-message" role="alert">{error}</p>}
          <button className="primary-button" disabled={busy}>{busy ? 'Saving securely…' : 'Complete account setup'}</button>
        </form>
      </section>
    </main>
  );
}
