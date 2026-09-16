import { useAuth } from './components/auth/AuthContext';
import { LoginButton } from './components/auth/LoginButton';
import { LogoutButton } from './components/auth/LogoutButton';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardPage } from './pages/DashboardPage';
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage';
import { SetPasswordPage } from './pages/auth/SetPasswordPage';
import { StaffAccountsPage } from './pages/admin/StaffAccountsPage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { ConfigurationPage } from './pages/admin/ConfigurationPage';
import { InboxPage } from './pages/admin/InboxPage';
import { HRDashboardPage } from './pages/hr/HRDashboardPage';
import { HRCapabilitiesPage } from './pages/hr/HRCapabilitiesPage';
import { HRPoliciesPage, HRApprovalsPage, HRPipelinePage, HRAnalyticsPage, HRAIInsightsPage } from './pages/hr/HROperationsPages';
import { HRModulePage } from './pages/hr/HRModulePage';
import { HRHiringRequestsPage, HRVacanciesPage, HRCandidatesPage } from './pages/hr/HRRecruitmentPages';
import { HRCandidateMatchPage } from './pages/hr/HRCandidateMatchPage';
import { rolePath } from './lib/roles';
import { PermissionRoute } from './routes/PermissionRoute';
import { ProtectedRoute } from './routes/ProtectedRoute';

const CareersPage = lazy(() => import('./features/careers/CareersPage').then(module => ({ default: module.CareersPage })));
const VacancyPage = lazy(() => import('./features/careers/VacancyPage').then(module => ({ default: module.VacancyPage })));
const ApplyPage = lazy(() => import('./features/careers/ApplyPage').then(module => ({ default: module.ApplyPage })));
const RecruiterWorkspacePage = lazy(() => import('./pages/recruitment/RoleWorkspaces').then(module => ({ default: module.RecruiterWorkspacePage })));
const HiringManagerWorkspacePage = lazy(() => import('./pages/recruitment/RoleWorkspaces').then(module => ({ default: module.HiringManagerWorkspacePage })));
const InterviewerWorkspacePage = lazy(() => import('./pages/recruitment/RoleWorkspaces').then(module => ({ default: module.InterviewerWorkspacePage })));

function PageLoader({ children }: { children: ReactNode }) {
  return <Suspense fallback={<main className="loading-screen"><span className="loader" aria-label="Loading page" /></main>}>{children}</Suspense>;
}

function Brand() {
  return (
    <div className="brand" aria-label="Recruitment System">
      <span className="brand-mark" aria-hidden="true">
        <span />
        <span />
      </span>
      <span>Recruitment System</span>
    </div>
  );
}

function LoginPage() {
  const { profile, user } = useAuth();
  if (user) return <Navigate to={profile ? rolePath(profile.role) : '/access-denied'} replace />;
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Brand />
        <div className="story-copy">
          <span className="eyebrow">Workforce intelligence</span>
          <h1>Build the team you already believe in.</h1>
          <p>
            
          </p>
          <div className="decision-row" aria-label="Recruitment System decision paths">
            <span><i className="dot dot-build" />Build</span>
            <span><i className="dot dot-move" />Move</span>
            <span><i className="dot dot-hire" />Hire</span>
          </div>
        </div>
        <p className="story-note"></p>
      </section>

      <section className="auth-panel">
        <div className="mobile-brand"><Brand /></div>
        <div className="login-card">
          <span className="secure-label">
            <span aria-hidden="true">◇</span> Secure staff access
          </span>
          <h2>Welcome back</h2>
          <p className="login-intro"></p>
          <LoginButton />
          <p className="candidate-help">
            Looking for your next opportunity? <Link to="/careers">Browse open jobs</Link>
          </p>
        </div>
        <p className="panel-footer"></p>
      </section>
    </main>
  );
}

function AccessDenied() {
  const { profile, profileError, user } = useAuth();
  if (profile) return <Navigate to={rolePath(profile.role)} replace />;
  return (
    <main className="access-page">
      <Brand />
      <div className="access-card"><span className="status-icon">!</span><h1>Access unavailable</h1><p>{profileError ?? 'Your role does not permit access to this page.'}</p>{user && <LogoutButton />}</div>
    </main>
  );
}

function HomeRedirect() {
  const { profile } = useAuth();
  return <Navigate to={profile ? rolePath(profile.role) : '/access-denied'} replace />;
}

function App() {
  const { isLoading } = useAuth();

  if (isLoading) {
    return (
      <main className="loading-screen">
        <Brand />
        <span className="loader" aria-label="Loading authentication" />
      </main>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/careers" element={<PageLoader><CareersPage /></PageLoader>} />
      <Route path="/careers/:vacancySlug" element={<PageLoader><VacancyPage /></PageLoader>} />
      <Route path="/apply/:vacancySlug" element={<PageLoader><ApplyPage /></PageLoader>} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/set-password" element={<SetPasswordPage />} />
      <Route path="/reset-password" element={<Navigate to="/set-password" replace />} />
      <Route path="/access-denied" element={<AccessDenied />} />
      <Route element={<ProtectedRoute />}>
        <Route index element={<HomeRedirect />} />
        <Route path="/notifications" element={<InboxPage />} />
        <Route element={<PermissionRoute allow={['admin.workspace.access']} />}>
          <Route path="/admin" element={<AdminDashboardPage />} />
          <Route path="/admin/users" element={<StaffAccountsPage />} />
          <Route path="/admin/audit-logs" element={<AuditLogsPage />} />
          <Route path="/admin/departments" element={<ConfigurationPage kind="department" />} />
          <Route path="/admin/workflows" element={<ConfigurationPage kind="workflow" />} />
          <Route path="/admin/interview-templates" element={<ConfigurationPage kind="interview" />} />
        </Route>
        <Route element={<PermissionRoute allow={['hr.workspace.access']} />}>
          <Route path="/hr" element={<HRDashboardPage />} />
          <Route path="/hr/capabilities" element={<HRCapabilitiesPage />} />
          <Route path="/hr/policies" element={<HRPoliciesPage />} />
          <Route path="/hr/approvals" element={<HRApprovalsPage />} />
          <Route path="/hr/pipeline" element={<HRPipelinePage />} />
          <Route path="/hr/escalations" element={<HRPipelinePage />} />
          <Route path="/hr/analytics" element={<HRAnalyticsPage />} />
          <Route path="/hr/ai-insights" element={<HRAIInsightsPage />} />
          <Route path="/hr/hiring-requests" element={<HRHiringRequestsPage />} />
          <Route path="/hr/vacancies" element={<HRVacanciesPage />} />
          <Route path="/hr/candidates" element={<HRCandidatesPage />} />
          <Route path="/hr/candidate-match" element={<HRCandidateMatchPage />} />
          <Route path="/hr/vacancies/*" element={<HRModulePage />} />
          <Route path="/hr/candidates/*" element={<HRModulePage />} />
          <Route path="/hr/interviews/*" element={<HRModulePage />} />
          <Route path="/hr/offers/*" element={<HRModulePage />} />
          <Route path="/hr/tasks/*" element={<HRModulePage />} />
          <Route path="/hr/automation/*" element={<HRModulePage />} />
          <Route path="/hr/onboarding/*" element={<HRModulePage />} />
          <Route path="/hr/reports/*" element={<HRModulePage />} />
          <Route path="/hr/profile" element={<HRModulePage />} />
        </Route>
        <Route element={<PermissionRoute allow={['hiring_manager.workspace.access']} />}>
          <Route path="/hiring_manager" element={<DashboardPage role="HIRING_MANAGER" />} />
          <Route path="/hiring_manager/workspace" element={<PageLoader><HiringManagerWorkspacePage /></PageLoader>} />
        </Route>
        <Route element={<PermissionRoute allow={['interviewer.workspace.access']} />}>
          <Route path="/interviewer" element={<DashboardPage role="INTERVIEWER" />} />
          <Route path="/interviewer/interviews" element={<PageLoader><InterviewerWorkspacePage /></PageLoader>} />
        </Route>
        <Route element={<PermissionRoute allow={['recruitment.workspace.access']} />}>
          <Route path="/recruiter" element={<DashboardPage role="RECRUITER" />} />
          <Route path="/recruiter/pipeline" element={<PageLoader><RecruiterWorkspacePage /></PageLoader>} />
        </Route>
        <Route element={<PermissionRoute allow={['employee.workspace.access']} />}><Route path="/employee" element={<DashboardPage role="EMPLOYEE" />} /></Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
