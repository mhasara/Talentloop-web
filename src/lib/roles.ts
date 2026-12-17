import type { AppRole } from '../components/auth/AuthContext';
export const roles: AppRole[] = ['ADMIN', 'HR', 'INTERVIEWER'];
export const roleLabel = (role: AppRole) => {
  if (role === 'ADMIN') return 'Admin';
  if (role === 'INTERVIEWER') return 'Interviewer';
  return 'HR';
};
export const rolePath = (role: AppRole) => {
  if (role === 'ADMIN') return '/admin';
  if (role === 'INTERVIEWER') return '/interviewer/dashboard';
  return '/hr';
};
