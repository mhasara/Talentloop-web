import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

import { CareersLayout } from './CareersLayout';
import { CandidateAccountSignIn } from './CandidateEmailAccessForm';
import { loadCandidateJourney, type CandidateJourney } from './careersApi';
import { supabase } from '../../lib/supabase';
import './candidate-portal.css';

export function CandidateAccessPage({ children, title, description }: { children: (journey: CandidateJourney, signOut: () => Promise<void>) => ReactNode; title: string; description: string }) {
  const navigate = useNavigate();
  const [journey, setJourney] = useState<CandidateJourney | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => { setLoading(true); setError(''); try { setJourney(await loadCandidateJourney()); } catch (reason) { setJourney(null); setError(reason instanceof Error ? reason.message : 'Candidate data is unavailable.'); } finally { setLoading(false); } }, []);
  const signOut = async () => {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    setJourney(null);
    navigate('/careers', { replace: true });
  };
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  return <CareersLayout><section className="candidate-portal-page"><div className="journey-page-intro"><span className="careers-kicker">Candidate workspace</span><h1>{title}</h1><p>{description}</p></div>{loading ? <div className="career-state" role="status"><span className="career-loader" />Loading your account…</div> : journey ? children(journey, signOut) : <div className="candidate-access-panel">{error && <p className="career-form-error" role="alert">{error}</p>}<h2>Sign in to your candidate account</h2><p>Use the email and password created when you applied.</p><CandidateAccountSignIn onSuccess={load} /></div>}</section></CareersLayout>;
}
