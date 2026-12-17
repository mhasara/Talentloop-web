import { Link } from 'react-router-dom';

import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { AdminOperationsPanel } from './AdminOperationsPanel';

const adminAreas = [
  ['HR accounts', 'Create, suspend, activate, and review HR access.', '/admin/hr-users'],
  ['Security', 'Inspect role assignments and access activity.', '/admin/security'],
  ['Audit logs', 'Review immutable role and system events.', '/admin/audit-logs'],
  ['System settings', 'Manage approved organization and security configuration.', '/admin/settings'],
] as const;

export function AdminCommandCenterPage() {
  return <DashboardLayout><div className="admin-command-center"><header className="workspace-header"><span className="eyebrow">Administration</span><h1>System access and governance</h1><p>Admin manages accounts, security, configuration, auditability, AI usage, and system health. HR owns hiring decisions.</p></header><AdminOperationsPanel/><section className="task-grid admin-module-grid">{adminAreas.map(([title, description, path]) => <Link className="task-tile" to={path} key={title}><span>Admin</span><h2>{title}</h2><p>{description}</p><strong className="tile-action">Open →</strong></Link>)}</section><section className="admin-card admin-notice"><strong>Role boundary</strong><p>Admin can manage HR access but does not automatically receive HR permissions. HR cannot promote itself to Admin. Role changes are validated server-side and audited.</p></section></div></DashboardLayout>;
}
