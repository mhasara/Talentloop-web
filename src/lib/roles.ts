import type { AppRole } from '../components/auth/AuthContext';
export const roles: AppRole[] = ['SUPER_ADMIN', 'HR_MANAGER', 'RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'EMPLOYEE'];
export const roleLabel = (role: AppRole) => {
  if (role === 'SUPER_ADMIN') return 'Admin';
  if (role === 'HR_MANAGER') return 'HR';
  return role.toLowerCase().split('_').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
};
export const rolePath = (role: AppRole) => {
  if (role === 'SUPER_ADMIN') return '/admin';
  if (role === 'HR_MANAGER') return '/hr';
  return `/${role.toLowerCase()}`;
};
