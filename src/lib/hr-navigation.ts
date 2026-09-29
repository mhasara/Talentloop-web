export type HRNavGroup = { title: string; path?: string; links?: readonly (readonly [string, string])[] };

export const hrNavigation: readonly HRNavGroup[] = [
  { title: 'Overview', path: '/hr' },
  { title: 'Hiring approvals', path: '/hr/hiring-requests' },
  { title: 'Approvals', path: '/hr/approvals' },
  { title: 'Jobs & vacancies', path: '/hr/vacancies' },
  { title: 'Candidates', path: '/hr/candidates' },
  { title: 'Review tools', links: [
    ['Compare candidate skills', '/hr/candidate-match'],
    ['Hiring summary', '/hr/ai-insights'],
  ] },
  { title: 'Notifications', path: '/notifications' },
];
