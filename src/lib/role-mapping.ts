export type StaffRole = 'ADMIN' | 'HR' | 'INTERVIEWER';
const activeRoles: StaffRole[]=['ADMIN','HR','INTERVIEWER'];
const databaseRoles: Record<string,StaffRole>={SUPER_ADMIN:'ADMIN',HR_MANAGER:'HR',INTERVIEWER:'INTERVIEWER'};
export function normalizeAppRole(value:unknown):StaffRole|null {
  if (typeof value!=='string') return null;
  return activeRoles.includes(value as StaffRole)?value as StaffRole:databaseRoles[value]??null;
}
export function toDatabaseRole(role:StaffRole) {
  if (role === 'ADMIN') return 'SUPER_ADMIN';
  if (role === 'INTERVIEWER') return 'INTERVIEWER';
  return 'HR_MANAGER';
}
