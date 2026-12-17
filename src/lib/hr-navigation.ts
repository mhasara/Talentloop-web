export type HRNavGroup = { title: string; path?: string; links?: readonly (readonly [string, string])[] };

export const hrNavigation: readonly HRNavGroup[] = [
  { title: 'Dashboard', path: '/hr/dashboard' },
  { title: 'Candidates', path: '/hr/work' },
  { title: 'Jobs', path: '/hr/jobs' },
  { title: 'Interviews', links: [
    ['Schedule interviews', '/hr/interviews/scheduling'],
    ['Review interview reports', '/hr/interviews/review'],
  ] },
  { title: 'Decisions', path: '/hr/decisions' },
  { title: 'Analytics', path: '/hr/analytics' },
];
