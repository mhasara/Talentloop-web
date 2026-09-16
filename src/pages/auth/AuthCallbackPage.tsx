import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { supabase } from '../../lib/supabase';

function safeNextPath(value: string | null) {
  return value?.startsWith('/') && !value.startsWith('//') ? value : '/';
}

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function completeAuthentication() {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const callbackError = searchParams.get('error_description') ?? hashParams.get('error_description');
      if (callbackError) {
        setError(callbackError);
        return;
      }

      const code = searchParams.get('code');
      const currentSession = await supabase.auth.getSession();
      if (currentSession.error) {
        setError(currentSession.error.message);
        return;
      }

      if (!currentSession.data.session && code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          setError(exchangeError.message);
          return;
        }
      } else if (!currentSession.data.session) {
        setError('This invitation link is invalid or has expired. Ask your administrator to send a new invitation.');
        return;
      }

      if (!cancelled) navigate(safeNextPath(searchParams.get('next')), { replace: true });
    }

    void completeAuthentication();
    return () => { cancelled = true; };
  }, [navigate, searchParams]);

  return (
    <main className="auth-action-page">
      <div className="auth-action-brand"><span className="mini-mark">∞</span> Recruitment System</div>
      <section className="auth-action-card">
        {error ? <><span className="action-symbol action-error">!</span><h1>We couldn&apos;t complete sign in</h1><p>{error}</p><a className="primary-link" href="/login">Return to sign in</a></> : <><span className="calm-loader" /><h1>Preparing your workspace</h1><p>We&apos;re securely completing sign in. This should only take a moment.</p></>}
      </section>
    </main>
  );
}
