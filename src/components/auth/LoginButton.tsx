import { useState } from 'react';

import { useAuth } from './AuthContext';
import { PasswordInput } from './PasswordInput';

export function LoginButton() {
  const { error, resetPassword, signIn, signInWithGoogle, user } = useAuth();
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

  async function handleGoogleSignIn() {
    setIsSubmitting(true);
    setMessage(null);
    try {
      await signInWithGoogle();
    } catch {
      // A non-sensitive error is displayed by the auth provider.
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
        <PasswordInput id="password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(event) => setPassword(event.target.value)} required />
      </div>

      {(error || message) && (
        <p className={error ? 'form-message error-message' : 'form-message success-message'} role="status">
          {error ?? message}
        </p>
      )}

      <button className="primary-button" type="submit" disabled={isSubmitting}>
        {isSubmitting ? <><span className="button-spinner" />Signing in...</> : <>Sign in securely <span aria-hidden="true">→</span></>}
      </button>

      <div className="auth-divider" aria-hidden="true"><span>or</span></div>
      <button className="google-button" type="button" onClick={() => void handleGoogleSignIn()} disabled={isSubmitting}>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.5-.2-2.2H12v4.3h5.4a4.6 4.6 0 0 1-2 3v2.8h3.5c2-1.9 3.2-4.6 3.2-7.9Z" />
          <path fill="#34A853" d="M12 22c2.8 0 5.1-.9 6.9-2.5l-3.5-2.8c-1 .7-2.1 1-3.4 1a6 6 0 0 1-5.6-4.1H2.8v2.9A10.4 10.4 0 0 0 12 22Z" />
          <path fill="#FBBC05" d="M6.4 13.6a6.3 6.3 0 0 1 0-3.9V6.8H2.8a10.2 10.2 0 0 0 0 9.7l3.6-2.9Z" />
          <path fill="#EA4335" d="M12 5.5c1.5 0 2.9.5 4 1.6l3-3A10 10 0 0 0 2.8 6.8l3.6 2.9A6 6 0 0 1 12 5.5Z" />
        </svg>
        Continue with Google
      </button>
    </form>
  );
}
