import assert from 'node:assert/strict';
import { quoteAppearsInCv } from '../supabase/functions/suggest-application-details/cvText.ts';

assert(quoteAppearsInCv('Built REST APIs with Node.js', 'Built  REST APIs\nwith Node.js'));
assert(quoteAppearsInCv('Managed “cloud services”', 'Managed "cloud services"'));
assert(!quoteAppearsInCv('Deployed to AWS', 'Built REST APIs with Node.js'));
assert(!quoteAppearsInCv('a', 'a'));
console.log('PASS: CV quote validation tolerates PDF whitespace and punctuation while rejecting invented quotes');
