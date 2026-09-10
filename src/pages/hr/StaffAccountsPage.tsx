import { useEffect, useState } from 'react';

import type { AppRole, StaffProfile } from '../../components/auth/AuthContext';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { supabase } from '../../lib/supabase';

type InviteResult = {
  delivery: 'email' | 'link';
  invitationLink?: string;
};

async function functionErrorMessage(error: unknown) {
  const context = (error as { context?: Response } | null)?.context;
  if (context) {
    try {
      const body = await context.clone().json() as { error?: string };
      if (body.error) return body.error;
    } catch {
      // Fall through to the client error when the response is not JSON.
    }
  }
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

export function StaffAccountsPage() {
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<Exclude<AppRole, 'HR'>>('RECRUITER');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invitationLink, setInvitationLink] = useState<string | null>(null);

  async function loadStaff() {
    const { data, error } = await supabase.from('staff_profiles').select('user_id,email,full_name,role,is_active').order('created_at', { ascending: false });
    if (error) setMessage(error.message);
    else setStaff((data ?? []) as StaffProfile[]);
  }

  // oxlint-disable-next-line react/set-state-in-effect -- synchronize the directory with Supabase on mount.
  useEffect(() => { void loadStaff(); }, []);

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setInvitationLink(null);
    const { data, error } = await supabase.functions.invoke<InviteResult>('manage-staff-user', { body: { operation: 'invite', email: email.trim(), fullName: fullName.trim(), role } });
    if (error) setMessage(await functionErrorMessage(error));
    else {
      const link = data?.invitationLink;
      setInvitationLink(link ?? null);
      setMessage(link
        ? 'Account created. Copy this one-time setup link and share it privately with the user.'
        : 'Account created and invitation email sent.');
      setEmail('');
      setFullName('');
      await loadStaff();
    }
    setBusy(false);
  }

  async function setActive(person: StaffProfile, active: boolean) {
    setBusy(true);
    setMessage(null);
    const { error } = await supabase.functions.invoke('manage-staff-user', { body: { operation: active ? 'reactivate' : 'deactivate', userId: person.user_id } });
    if (error) setMessage(await functionErrorMessage(error));
    else await loadStaff();
    setBusy(false);
  }

  return (
    <DashboardLayout>
      <header className="workspace-header"><span className="eyebrow">Administration</span><h1>Staff accounts</h1><p>Invite recruiters and employees, then manage their access safely.</p></header>
      <section className="admin-grid">
        <form className="admin-card invite-form" onSubmit={(event) => void invite(event)}>
          <h2>Invite staff member</h2>
          <label>Full name<input value={fullName} onChange={(event) => setFullName(event.target.value)} required minLength={2} /></label>
          <label>Work email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>Account type<select value={role} onChange={(event) => setRole(event.target.value as Exclude<AppRole, 'HR'>)}><option value="RECRUITER">Recruiter</option><option value="EMPLOYEE">Employee</option></select></label>
          {message && <p className="form-message" role="status">{message}</p>}
          {invitationLink && <div className="invite-link-box"><label htmlFor="invitation-link">One-time setup link</label><textarea id="invitation-link" readOnly value={invitationLink} /><button type="button" className="copy-button" onClick={async () => { await navigator.clipboard.writeText(invitationLink); setMessage('Setup link copied. Share it only with the intended user.'); }}>Copy secure link</button></div>}
          <button className="primary-button" disabled={busy}>{busy ? 'Please wait…' : 'Create staff account'}</button>
        </form>
        <div className="admin-card staff-list"><h2>Current staff</h2>{staff.length === 0 ? <p className="empty-state">No staff profiles found.</p> : staff.map((person) => <div className="staff-row" key={person.user_id}><span className="avatar">{person.full_name.charAt(0)}</span><span><strong>{person.full_name}</strong><small>{person.email} · {person.role}</small></span><span className={person.is_active ? 'account-active' : 'account-inactive'}>{person.is_active ? 'Active' : 'Inactive'}</span>{person.role !== 'HR' && <button className="row-action" disabled={busy} onClick={() => void setActive(person, !person.is_active)}>{person.is_active ? 'Deactivate' : 'Reactivate'}</button>}</div>)}</div>
      </section>
    </DashboardLayout>
  );
}
