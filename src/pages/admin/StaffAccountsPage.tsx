import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { roles, roleLabel } from '../../lib/roles';
import { useAuth } from '../../components/auth/AuthContext';
import { normalizeAppRole, toDatabaseRole } from '../../lib/role-mapping';
import type { AppRole, StaffProfile } from '../../components/auth/AuthContext';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type InviteResult = { delivery: 'email' | 'link'; invitationLink?: string };
type PasswordResetResult = { delivery: 'email' | 'link'; resetLink?: string };
async function errorMessage(error: unknown) {
  const context = (error as { context?: Response } | null)?.context;
  if (context) {
    try { const body = await context.clone().json() as { error?: string }; if (body.error) return body.error; }
    catch { /* Use the client error when the response is not JSON. */ }
  }
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}
type StaffAccount = Pick<StaffProfile, 'user_id' | 'email' | 'full_name' | 'role' | 'is_active'>;

export function StaffAccountsPage({hrOnly=false}:{hrOnly?:boolean}) {
  const { user } = useAuth();
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AppRole>('HR');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invitationLink, setInvitationLink] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [roleFilter, setRoleFilter] = useState(hrOnly?'HR':'all');
  const [page, setPage] = useState(0);
  const [count, setCount] = useState(0);
  const [revision, setRevision] = useState(0);
  /* oxlint-disable react/set-state-in-effect -- synchronize a paginated staff directory with Supabase. */
  useEffect(() => {
    let ignore = false;
    setLoading(true); setLoadError('');
    const timer = window.setTimeout(() => {
      let query = supabase.from('staff_profiles').select('user_id,email,full_name,role,is_active', { count: 'exact' });
      if (search.trim()) query = query.ilike('full_name', `%${search.trim().replace(/[\\%_]/g, '\\$&')}%`);
      if (status !== 'all') query = query.eq('is_active', status === 'active');
      if (hrOnly || roleFilter !== 'all') query = query.eq('role', hrOnly ? 'HR_MANAGER' : toDatabaseRole(roleFilter as AppRole));
      void query.order('created_at', { ascending: false }).order('user_id').range(page * 20, page * 20 + 19).then(result => {
        if (ignore) return;
        const normalized = (result.data ?? []).flatMap(row => {
          const item = row as StaffAccount & { role: string };
          const normalizedRole = normalizeAppRole(item.role);
          return normalizedRole ? [{ ...item, role: normalizedRole }] : [];
        });
        setStaff(normalized); setCount(result.count ?? 0);
        setLoadError(result.error?.message ?? ''); setLoading(false);
      });
    }, 200);
    return () => { ignore = true; window.clearTimeout(timer); };
  }, [search, status, roleFilter, page, revision, hrOnly]);
  /* oxlint-enable react/set-state-in-effect */

  async function invite(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(''); setError(''); setInvitationLink(null); setResetLink(null);
    try {
      const result = await supabase.functions.invoke<InviteResult>('manage-staff-user', { body: { operation: 'invite', email: email.trim(), fullName: fullName.trim(), role: toDatabaseRole(role) } });
      if (result.error) throw result.error;
      if (!result.data) throw new Error('No invitation result received. Refresh staff before trying again.');
      setInvitationLink(result.data.invitationLink ?? null);
      setMessage(result.data.delivery === 'link' ? 'Account created. Share the one-time setup link privately with the intended user.' : 'Account created and invitation email sent.');
      setEmail(''); setFullName(''); setRevision(value => value + 1);
    } catch (cause) { setError(await errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function changeAccount(person: StaffAccount, operation: string, nextRole?: AppRole) {
    setBusy(true); setMessage(''); setError(''); setInvitationLink(null); setResetLink(null);
    try {
      const result = await supabase.functions.invoke('manage-staff-user', { body: { operation, userId: person.user_id, role: nextRole ? toDatabaseRole(nextRole) : undefined } });
      if (result.error) throw result.error;
      setMessage(`Access updated for ${person.full_name}.`); setRevision(value => value + 1);
    } catch (cause) { setError(await errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function requestPasswordReset(person: StaffAccount) {
    setBusy(true); setMessage(''); setError(''); setInvitationLink(null); setResetLink(null);
    try {
      const result = await supabase.functions.invoke<PasswordResetResult>('manage-staff-user', { body: { operation: 'reset_password', userId: person.user_id } });
      if (result.error) throw result.error;
      if (!result.data) throw new Error('No password-reset result received.');
      setResetLink(result.data.resetLink ?? null);
      setMessage(result.data.delivery === 'email'
        ? `Password reset instructions were sent to ${person.email}.`
        : `A one-time password reset link was created for ${person.full_name}. Share it privately.`);
    } catch (cause) { setError(await errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <DashboardLayout>
    <header className="workspace-header"><span className="eyebrow">Administration / Identity</span><h1>{hrOnly?'HR users':'Users & access'}</h1><p>{hrOnly?'Invite and manage HR accounts with secure setup links.':'Invite HR, Interviewer and Admin users with secure setup links and review active system access.'}</p></header>
    {message && <p className="success-banner" role="status">{message}</p>}
    {error && <p className="error-banner" role="alert">{error}</p>}
    {resetLink && <div className="invite-link-box reset-link-box"><label htmlFor="password-reset-link">One-time password reset link</label><textarea id="password-reset-link" readOnly value={resetLink} /><div className="button-row"><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(resetLink); setMessage('Password reset link copied.'); } catch { setError('Copy unavailable. Select and copy the link manually.'); } }}>Copy secure link</button><button type="button" onClick={() => setResetLink(null)}>Dismiss link</button></div></div>}
    <section className="admin-grid">
      <form className="admin-card invite-form" onSubmit={event => void invite(event)}>
        <h2>Invite staff member</h2>
        <p className="field-help">Create HR, Interviewer, or Admin accounts. Interviewers can access only assigned interviews.</p>
        <fieldset disabled={busy} className="config-fields">
          <label>Full name<input value={fullName} onChange={event => setFullName(event.target.value)} required minLength={2} maxLength={120} autoComplete="name" /></label>
          <label>Work email<input type="email" value={email} onChange={event => setEmail(event.target.value)} required maxLength={254} autoComplete="email" /></label>
          {!hrOnly&&<label>Account role<select value={role} onChange={event => setRole(event.target.value as AppRole)}>{roles.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select></label>}
          <button className="primary-button">{busy ? 'Please wait...' : 'Create staff invitation'}</button>
        </fieldset>
        {invitationLink && <div className="invite-link-box"><label htmlFor="invitation-link">One-time setup link</label><textarea id="invitation-link" readOnly value={invitationLink} /><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(invitationLink); setMessage('Setup link copied.'); } catch { setError('Copy unavailable. Select and copy the link manually.'); } }}>Copy secure link</button><button type="button" onClick={() => setInvitationLink(null)}>Dismiss link</button></div>}
      </form>
      <section className="admin-card staff-list"><h2>Staff directory <span className="count-badge">{count}</span></h2>
        <div className="directory-toolbar"><label>Search name<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>{!hrOnly&&<label>Role<select value={roleFilter} onChange={event => { setRoleFilter(event.target.value); setPage(0); }}><option value="all">All roles</option>{roles.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select></label>}<label>Status<select value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}><option value="all">All accounts</option><option value="active">Active</option><option value="suspended">Suspended</option></select></label><button disabled={loading} onClick={() => setRevision(value => value + 1)}>Refresh</button></div>
        {loadError && <p className="error-banner" role="alert">{loadError}</p>}
        {loading ? <p role="status">Loading staff...</p> : !loadError && (staff.length === 0 ? <p className="directory-empty">No staff match these filters.</p> : staff.map(person => <div className="staff-row" key={person.user_id}><span className="avatar">{person.full_name.charAt(0)}</span><span><strong>{person.full_name}{person.user_id === user?.id ? ' (you)' : ''}</strong><small>{person.email}</small></span>{!hrOnly&&<select aria-label={`Role for ${person.full_name}`} value={person.role} disabled={busy || person.user_id === user?.id} onChange={event => void changeAccount(person, 'assign_role', event.target.value as AppRole)}>{roles.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>}<span className={person.is_active ? 'account-active' : 'account-inactive'}>{person.is_active ? 'Active' : 'Suspended'}</span>{person.user_id !== user?.id && <div className="staff-actions"><button disabled={busy} onClick={() => void requestPasswordReset(person)}>Reset password</button><button disabled={busy} onClick={() => void changeAccount(person, person.is_active ? 'deactivate' : 'reactivate')}>{person.is_active ? 'Suspend' : 'Activate'}</button></div>}</div>))}
        <div className="audit-pagination"><button disabled={loading || page === 0} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page + 1}</span><button disabled={loading || (page + 1) * 20 >= count} onClick={() => setPage(value => value + 1)}>Next</button></div>
      </section>
    </section>
  </DashboardLayout>;
}
