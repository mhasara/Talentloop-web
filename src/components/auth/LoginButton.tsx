import { useState } from 'react';

import { useAuth } from './AuthContext';

export function LoginButton() {
  const { error, resetPassword, signIn, user } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (user) return null;

  async function handleReset() {
    if (!email.trim()) {
      setMessage('Enter your work email first, then select Forgot password.');
      return;
    }
    setIsSubmitting(true);
    setMessage(null);
    try {
      await resetPassword(email.trim());
      setMessage('Password reset instructions have been sent if the account exists.');
    } catch {
      // A non-sensitive error is displayed by the auth provider.
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="login-form" onSubmit={async (event) => {
      event.preventDefault();
      setIsSubmitting(true);
      setMessage(null);
      try {
        await signIn(email.trim(), password);
      } catch {
        // A non-sensitive error is displayed by the auth provider.
      } finally {
        setIsSubmitting(false);
      }
    }}>
      <label htmlFor="email">Work email</label>
      <div className="input-wrap">
        <span aria-hidden="true">@</span>
        <input id="email" type="email" autoComplete="username" placeholder="you@company.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
      </div>

      <div className="password-label">
        <label htmlFor="password">Password</label>
        <button type="button" className="text-button" onClick={() => void handleReset()} disabled={isSubmitting}>Forgot password?</button>
      </div>
      <div className="input-wrap">
        <span aria-hidden="true">⌁</span>
        <input id="password" type="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required />
      </div>

      {(error || message) && (
        <p className={error ? 'form-message error-message' : 'form-message success-message'} role="status">
          {error ?? message}
        </p>
      )}

      <button className="primary-button" type="submit" disabled={isSubmitting}>
        {isSubmitting ? <><span className="button-spinner" />Signing in...</> : <>Sign in securely <span aria-hidden="true">→</span></>}
      </button>
    </form>
  );
}
