import { useAuth } from './components/auth/AuthContext';
import { LoginButton } from './components/auth/LoginButton';
import { LogoutButton } from './components/auth/LogoutButton';
import { lazy, Suspense, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthCallbackPage } from './pages/auth/AuthCallbackPage';
import { SetPasswordPage } from './pages/auth/SetPasswordPage';
import { rolePath } from './lib/roles';
import { PermissionRoute } from './routes/PermissionRoute';
import { ProtectedRoute } from './routes/ProtectedRoute';

const CareersPage = lazy(() => import('./features/careers/CareersPage').then(module => ({ default: module.CareersPage })));
const VacancyPage = lazy(() => import('./features/careers/VacancyPage').then(module => ({ default: module.VacancyPage })));
const ApplyPage = lazy(() => import('./features/careers/ApplyPage').then(module => ({ default: module.ApplyPage })));
const StaffAccountsPage = lazy(() => import('./pages/admin/StaffAccountsPage').then(module => ({ default: module.StaffAccountsPage })));
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage').then(module => ({ default: module.AdminUsersPage })));
const AuditLogsPage = lazy(() => import('./pages/admin/AuditLogsPage').then(module => ({ default: module.AuditLogsPage })));
const AdminCommandCenterPage = lazy(() => import('./pages/admin/AdminCommandCenterPage').then(module => ({ default: module.AdminCommandCenterPage })));
const AdminSecurityPage = lazy(() => import('./pages/admin/AdminSecurityPage').then(module => ({ default: module.AdminSecurityPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then(module => ({ default: module.AdminSettingsPage })));
const HRJobsPage = lazy(() => import('./pages/hr/HRJobsPage').then(module => ({ default: module.HRJobsPage })));
const HRInterviewReviewPage = lazy(() => import('./pages/hr/HRInterviewReviewPage').then(module => ({ default: module.HRInterviewReviewPage })));
const HROffersPage = lazy(() => import('./pages/hr/HROffersPage').then(module => ({ default: module.HROffersPage })));
const HRJobRealityPage = lazy(() => import('./pages/hr/HRJobsPage').then(module => ({ default: module.HRJobRealityPage })));
const HRAnalyticsPage = lazy(() => import('./pages/hr/HRAnalyticsPage').then(module => ({ default: module.HRAnalyticsPage })));
const HRWorkQueuePage = lazy(() => import('./pages/hr/HRWorkQueuePage').then(module => ({ default: module.HRWorkQueuePage })));
const CandidateDashboardPage = lazy(() => import('./features/careers/CandidatePortalPages').then(module => ({ default: module.CandidateDashboardPage })));
const CandidateOffersPage = lazy(() => import('./features/careers/CandidateOffersPage').then(module => ({ default: module.CandidateOffersPage })));
const CandidateDecisionCheckpointPage = lazy(() => import('./features/careers/CandidateDecisionCheckpoint').then(module => ({ default: module.CandidateDecisionCheckpointPage })));
const CandidateApplicationsPage = lazy(() => import('./features/careers/CandidatePortalPages').then(module => ({ default: module.CandidateApplicationsPage })));
const CandidateEvidenceWorkspace = lazy(() => import('./features/careers/CandidateEvidenceWorkspace').then(module => ({ default: module.CandidateEvidenceWorkspace })));
const CandidateEvidencePage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateEvidencePage })));
const CandidateEvidenceRequestsPage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateEvidenceRequestsPage })));
const CandidateChallengesPage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateChallengesPage })));
const CandidateAssessmentsPage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateAssessmentsPage })));
const CandidateNotificationsPage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateNotificationsPage })));
const CandidateProfilePage = lazy(() => import('./features/careers/CandidateFeaturePages').then(module => ({ default: module.CandidateProfilePage })));
const HREvidenceWorkspace = lazy(() => import('./pages/hr/HREvidenceWorkspace').then(module => ({ default: module.HREvidenceWorkspace })));
const HRCommandCenterPage = lazy(() => import('./pages/hr/HRCommandCenterPage').then(module => ({ default: module.HRCommandCenterPage })));
const HRComparisonPage = lazy(() => import('./pages/hr/HRComparisonPage').then(module => ({ default: module.HRComparisonPage })));
const InterviewerDashboardPage = lazy(() => import('./pages/interviewer/InterviewerDashboardPage').then(module => ({ default: module.InterviewerDashboardPage })));
const InterviewerInterviewPage = lazy(() => import('./pages/interviewer/InterviewerInterviewPage').then(module => ({ default: module.InterviewerInterviewPage })));
const HRSchedulingDashboardPage = lazy(() => import('./pages/hr/HRSchedulingDashboardPage').then(module => ({ default: module.HRSchedulingDashboardPage })));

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
  const { actorRole, profile, user } = useAuth();
  if (profile) return <Navigate to={rolePath(profile.role)} replace />;
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Brand />
        <div className="story-copy">
          <span className="eyebrow">Your team, connected</span>
          <h1>A simpler way to manage recruitment.</h1>
          <p>Review applications, coordinate hiring, and support your team in one place.</p>
        </div>
      </section>

      <section className="auth-panel">
        <div className="mobile-brand"><Brand /></div>
        <div className="login-card">
          <span className="secure-label">
            <span aria-hidden="true">◇</span> Secure staff access
          </span>
          <h2>Welcome back</h2>
          <p className="login-intro">Sign in with your staff account to continue.</p>
          {user && <div className="staff-switch-notice" role="status"><span>{actorRole === 'CANDIDATE' ? 'You are signed in as a candidate.' : 'This account does not have staff access.'} Use your HR or Admin account below.</span><LogoutButton /></div>}
          <LoginButton />
          <p className="candidate-help">
            Looking for your next opportunity? <Link to="/careers">Browse open jobs</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

function AccessDenied() {
  const { actorRole, profile, profileError, user } = useAuth();
  if (profile) return <Navigate to={rolePath(profile.role)} replace />;
  if (actorRole === 'CANDIDATE') return <Navigate to="/candidate/dashboard" replace />;
  return (
    <main className="access-page">
      <Brand />
      <div className="access-card"><span className="status-icon">!</span><h1>Access unavailable</h1><p>{profileError ?? 'Your role does not permit access to this page.'}</p>{user && <LogoutButton />}</div>
    </main>
  );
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
      <Route path="/" element={<Navigate to="/careers" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/careers" element={<PageLoader><CareersPage /></PageLoader>} />
      <Route path="/careers/:vacancySlug" element={<PageLoader><VacancyPage /></PageLoader>} />
      <Route path="/apply/:vacancySlug" element={<PageLoader><ApplyPage /></PageLoader>} />
      <Route path="/candidate/dashboard" element={<PageLoader><CandidateDashboardPage /></PageLoader>} />
      <Route path="/candidate/offers" element={<PageLoader><CandidateOffersPage /></PageLoader>} />
      <Route path="/candidate/checkpoints/:checkpointId" element={<PageLoader><CandidateDecisionCheckpointPage /></PageLoader>} />
      <Route path="/candidate/applications" element={<PageLoader><CandidateApplicationsPage /></PageLoader>} />
      <Route path="/candidate/applications/:applicationId" element={<PageLoader><CandidateEvidenceWorkspace /></PageLoader>} />
      <Route path="/candidate/evidence" element={<PageLoader><CandidateEvidencePage /></PageLoader>} />
      <Route path="/candidate/evidence-requests" element={<PageLoader><CandidateEvidenceRequestsPage /></PageLoader>} />
      <Route path="/candidate/challenges" element={<PageLoader><CandidateChallengesPage /></PageLoader>} />
      <Route path="/candidate/assessments" element={<PageLoader><CandidateAssessmentsPage /></PageLoader>} />
      <Route path="/candidate/notifications" element={<PageLoader><CandidateNotificationsPage /></PageLoader>} />
      <Route path="/candidate/profile" element={<PageLoader><CandidateProfilePage /></PageLoader>} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/set-password" element={<SetPasswordPage />} />
      <Route path="/reset-password" element={<Navigate to="/set-password" replace />} />
      <Route path="/access-denied" element={<AccessDenied />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<PermissionRoute allow={['admin.workspace.access']} />}>
          <Route path="/admin" element={<AdminCommandCenterPage />} />
          <Route path="/admin/dashboard" element={<AdminCommandCenterPage />} />
          <Route path="/admin/users" element={<AdminUsersPage />} />
          <Route path="/admin/hr-users" element={<StaffAccountsPage />} />
          <Route path="/admin/security" element={<AdminSecurityPage />} />
          <Route path="/admin/audit-logs" element={<AuditLogsPage />} />
          <Route path="/admin/settings" element={<AdminSettingsPage />} />
        </Route>
        <Route element={<PermissionRoute allow={['hr.workspace.access']} />}>
          <Route path="/hr" element={<PageLoader><HRCommandCenterPage /></PageLoader>} />
          <Route path="/hr/dashboard" element={<PageLoader><HRCommandCenterPage /></PageLoader>} />
          <Route path="/hr/jobs" element={<HRJobsPage />} />
          <Route path="/hr/jobs/new" element={<HRJobRealityPage />} />
          <Route path="/hr/job-reality" element={<HRJobsPage realityOnly />} />
          <Route path="/hr/jobs/:jobId/reality" element={<HRJobRealityPage />} />
          <Route path="/hr/jobs/:jobId/compare" element={<PageLoader><HRComparisonPage /></PageLoader>} />
          <Route path="/hr/work" element={<HRWorkQueuePage />} />
          <Route path="/hr/applications" element={<HRWorkQueuePage />} />
          <Route path="/hr/applications/:applicationId" element={<PageLoader><HREvidenceWorkspace /></PageLoader>} />
          <Route path="/hr/applications/:applicationId/offers" element={<PageLoader><HROffersPage /></PageLoader>} />
          <Route path="/hr/evidence" element={<HRWorkQueuePage initialFilter="evidence" />} />
          <Route path="/hr/evidence-requests" element={<HRWorkQueuePage initialFilter="clarifications" />} />
          <Route path="/hr/challenges" element={<HRWorkQueuePage initialFilter="clarifications" />} />
          <Route path="/hr/assessments" element={<HRWorkQueuePage initialFilter="interviews" />} />
          <Route path="/hr/interview-planning" element={<HRWorkQueuePage initialFilter="interviews" />} />
          <Route path="/hr/interviews/scheduling" element={<PageLoader><HRSchedulingDashboardPage /></PageLoader>} />
          <Route path="/hr/interviews/review" element={<PageLoader><HRInterviewReviewPage /></PageLoader>} />
          <Route path="/hr/decisions" element={<HRWorkQueuePage initialFilter="decisions" />} />
          <Route path="/hr/analytics" element={<HRAnalyticsPage />} />
        </Route>
        <Route element={<PermissionRoute allow={['interviewer.workspace.access']} />}>
          <Route path="/interviewer/dashboard" element={<PageLoader><InterviewerDashboardPage /></PageLoader>} />
          <Route path="/interviewer/availability" element={<PageLoader><InterviewerDashboardPage availabilityOnly /></PageLoader>} />
          <Route path="/interviewer/interviews/:interviewId" element={<PageLoader><InterviewerInterviewPage /></PageLoader>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
