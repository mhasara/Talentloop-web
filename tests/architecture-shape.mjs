import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const app = readFileSync('src/App.tsx', 'utf8');
const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map(match => match[1]);
const expected = {
  public: ['/careers', '/careers/:vacancySlug', '/apply/:vacancySlug'],
  candidate: ['/candidate/dashboard', '/candidate/applications', '/candidate/applications/:applicationId', '/candidate/evidence', '/candidate/evidence-requests', '/candidate/challenges', '/candidate/assessments', '/candidate/notifications', '/candidate/profile'],
  hr: ['/hr', '/hr/dashboard', '/hr/jobs', '/hr/jobs/new', '/hr/job-reality', '/hr/jobs/:jobId/reality', '/hr/jobs/:jobId/compare', '/hr/applications', '/hr/applications/:applicationId', '/hr/evidence', '/hr/evidence-requests', '/hr/challenges', '/hr/assessments', '/hr/interview-planning', '/hr/decisions', '/hr/analytics'],
  admin: ['/admin', '/admin/dashboard', '/admin/users', '/admin/hr-users', '/admin/security', '/admin/audit-logs', '/admin/settings'],
};
for (const group of Object.values(expected)) for (const route of group) assert.ok(routes.includes(route), `Missing ${route}`);
const allowed = new Set([...Object.values(expected).flat(), '/login', '/auth/callback', '/set-password', '/reset-password', '/access-denied', '*']);
assert.deepEqual(routes.filter(route => !allowed.has(route)), [], 'Unexpected route');
const banned = /recruiter|interviewer|employee|hiring_manager|onboarding|internal_mobility/i;
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) assert.doesNotMatch(readFileSync(path, 'utf8'), banned, path);
  }
}
scan('src');
scan('supabase/functions');
console.log('PASS: active routes and source contain only the three-role architecture');
