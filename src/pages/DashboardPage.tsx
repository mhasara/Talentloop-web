import type { AppRole } from '../components/auth/AuthContext';
import { DashboardLayout } from '../components/layout/DashboardLayout';

const copy: Record<AppRole, { title: string; description: string; tasks: string[] }> = {
  SUPER_ADMIN: { title: 'Admin dashboard', description: '', tasks: [] },
  HIRING_MANAGER: { title: 'Hiring manager portal', description: '', tasks: ['Review capability requirements'] },
  INTERVIEWER: { title: 'Interviewer portal', description: '', tasks: ['Review assigned interviews'] },
  HR_MANAGER: { title: 'HR command centre', description: '', tasks: ['Review workforce requests', 'Review hiring approvals', 'Monitor onboarding'] },
  RECRUITER: { title: 'Recruitment workspace', description: '', tasks: ['Review active candidates', 'Schedule interviews', 'Follow up feedback'] },
  EMPLOYEE: { title: 'Your growth workspace', description: 'Track onboarding, skills and internal opportunities.', tasks: ['Complete onboarding', 'Update your skills', 'Explore opportunities'] },
};

export function DashboardPage({ role }: { role: AppRole }) {
  const content = copy[role];
  return (
    <DashboardLayout>
      <header className="workspace-header"><span className="eyebrow">Overview</span><h1>{content.title}</h1><p>{content.description}</p></header>
      <section className="task-grid">
        {content.tasks.map((task, index) => <article className="task-tile" key={task}><span>0{index + 1}</span><h2>{task}</h2><p>Module ready for the next development increment.</p></article>)}
      </section>
    </DashboardLayout>
  );
}
