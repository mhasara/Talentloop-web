import type { AppRole } from '../components/auth/AuthContext';
import { useAuth } from '../components/auth/AuthContext';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import { roleLabel } from '../lib/roles';
import { Link } from 'react-router-dom';

type Task = { title: string; detail: string };
type DashboardCopy = { title: string; description: string; focus: string; tasks: Task[] };

const copy: Record<AppRole, DashboardCopy> = {
  SUPER_ADMIN: { title: 'Admin dashboard', description: 'Keep access, configuration and governance clear across the organization.', focus: 'System governance', tasks: [] },
  HR_MANAGER: { title: 'HR command centre', description: 'Coordinate workforce requests, approvals and a thoughtful employee journey.', focus: 'People operations', tasks: [] },
  HIRING_MANAGER: { title: 'Hiring manager portal', description: 'Move hiring decisions forward with shared context, structured reviews and clear ownership.', focus: 'Team growth', tasks: [
    { title: 'Review capability requirements', detail: 'Align the role, skills and business need before recruitment begins.' },
    { title: 'Track hiring requests', detail: 'Stay close to approvals and open roles owned by your team.' },
    { title: 'Prepare final decisions', detail: 'Review evidence and collaborate with HR before confirming an outcome.' },
  ] },
  INTERVIEWER: { title: 'Interviewer portal', description: 'Prepare focused interviews and share fair, evidence-based feedback with the hiring team.', focus: 'Candidate evaluation', tasks: [
    { title: 'Review assigned interviews', detail: 'See your upcoming interview responsibilities and candidate context.' },
    { title: 'Prepare scorecards', detail: 'Use structured criteria to keep every conversation consistent.' },
    { title: 'Submit feedback', detail: 'Record clear evidence promptly after each interview.' },
  ] },
  RECRUITER: { title: 'Recruitment workspace', description: 'Keep candidates moving with clarity, care and a consistent hiring experience.', focus: 'Talent pipeline', tasks: [
    { title: 'Review active candidates', detail: 'Prioritize new applications and candidates awaiting a decision.' },
    { title: 'Schedule interviews', detail: 'Coordinate the next conversations across candidates and panels.' },
    { title: 'Follow up feedback', detail: 'Close feedback gaps and keep every application progressing.' },
  ] },
  EMPLOYEE: { title: 'Your growth workspace', description: 'A calm place to follow onboarding, build your skills and discover what comes next.', focus: 'Personal growth', tasks: [
    { title: 'Complete onboarding', detail: 'Keep your first steps organized and see what needs attention.' },
    { title: 'Update your skills', detail: 'Maintain a current picture of your strengths and development goals.' },
    { title: 'Explore opportunities', detail: 'Discover internal roles and meaningful ways to grow.' },
  ] },
};

const workspacePath: Partial<Record<AppRole, string>> = {
  RECRUITER: '/recruiter/pipeline',
  HIRING_MANAGER: '/hiring_manager/workspace',
  INTERVIEWER: '/interviewer/interviews',
};

export function DashboardPage({ role }: { role: AppRole }) {
  const content = copy[role];
  const { profile } = useAuth();
  const firstName = profile?.full_name.trim().split(/\s+/)[0] || 'there';

  return <DashboardLayout>
    <section className="role-overview-hero">
      <header className="workspace-header">
        <span className="eyebrow">Welcome back, {firstName}</span>
        <h1>{content.title}</h1>
        <p>{content.description}</p>
      </header>
      <div className="role-overview-meta" aria-label="Workspace status">
        <span>{content.focus}</span><strong>{roleLabel(role)}</strong><small><i /> Human review enabled</small>
      </div>
    </section>
    <div className="section-heading role-task-heading"><div><span className="eyebrow">Your focus</span><h2>What needs your attention</h2></div><span className="count-badge">{content.tasks.length} priorities</span></div>
    <section className="task-grid role-task-grid">
      {content.tasks.map((task, index) => workspacePath[role]
        ? <Link className="task-tile" to={workspacePath[role]} key={task.title}><span>Priority 0{index + 1}</span><h2>{task.title}</h2><p>{task.detail}</p><strong className="tile-action">Open workspace →</strong></Link>
        : <article className="task-tile" key={task.title}><span>Priority 0{index + 1}</span><h2>{task.title}</h2><p>{task.detail}</p><strong className="tile-action">Open when assigned →</strong></article>)}
    </section>
    <section className="admin-card role-guidance"><span aria-hidden="true">✓</span><div><h2>Designed for thoughtful decisions</h2><p>Updates, tasks and evidence stay connected to the people and roles they belong to. Automated assistance never replaces human review.</p></div></section>
  </DashboardLayout>;
}
