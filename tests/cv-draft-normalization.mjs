import assert from 'node:assert/strict';
import { normalizeCvDraft } from '../supabase/functions/suggest-application-details/cvDraft.ts';

const text = 'Alex Example built REST APIs with Node.js and PostgreSQL. BSc Software Engineering.';
const draft = normalizeCvDraft({
  firstName: 'Alex', lastName: 'Example', yearsExperience: 99, currentStatus: 'UNKNOWN',
  summary: 'Built REST APIs with Node.js.', skills: ['Node.js', 'PostgreSQL', 'Nationality'],
  evidence: [
    { field: 'skills', quote: 'built REST APIs with Node.js' },
    { field: 'skills', quote: 'Deployed to AWS' },
  ],
  adaptiveQuestions: [
    { requirementId: 'requirement-1', question: 'Describe your API testing approach.', why: 'Testing details are unclear.' },
    { requirementId: 'requirement-1', question: 'Describe it again.', why: 'Duplicate.' },
  ],
}, text, new Set(['requirement-1']));

assert(draft);
assert.equal(draft.firstName, 'Alex');
assert.equal(draft.yearsExperience, null);
assert.equal(draft.currentStatus, null);
assert.deepEqual(draft.skills, ['Node.js', 'PostgreSQL']);
assert.equal(draft.evidence.length, 1);
assert.equal(draft.adaptiveQuestions.length, 1);
assert(draft.potentialIssues.some(item => item.includes('could not be confirmed')));
assert.equal(normalizeCvDraft({}, text, new Set()), null);
console.log('PASS: valid CV details survive partial AI errors; unsupported quotes and duplicate questions are removed');
