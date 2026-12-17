export const services = [
  'EVIDENCE_EXTRACTION', 'REQUIREMENT_EVALUATION', 'UNCERTAINTY_ANALYSIS',
  'EVIDENCE_RESOLUTION_RECOMMENDATION', 'CHALLENGE_REANALYSIS',
  'ASSESSMENT_GENERATION', 'ASSESSMENT_EVALUATION', 'INTERVIEW_PLANNING',
] as const;
export type Service = typeof services[number];
export const statuses = ['VERIFIED','SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY'] as const;

const short = (value: unknown, max = 2000) => typeof value === 'string' && value.length <= max;
const obj = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const keys = (value: Record<string, unknown>, expected: string[]) => Object.keys(value).length === expected.length && expected.every(key => key in value);

export function validateOutput(value: unknown, service: Service, requirements: { id: string }[], sources: Set<string>) {
  if (!obj(value) || !keys(value, ['service','summary','findings','tasks','questions','limitations','human_review_required'])
    || value.service !== service || value.human_review_required !== true || !short(value.summary, 600)
    || !Array.isArray(value.findings) || value.findings.length > 40
    || !Array.isArray(value.tasks) || value.tasks.length > 8 || !value.tasks.every(item => short(item, 1000))
    || !Array.isArray(value.questions) || value.questions.length > 12 || !value.questions.every(item => short(item, 1000))
    || !Array.isArray(value.limitations) || value.limitations.length > 8 || !value.limitations.every(item => short(item, 500))) return false;
  const prose = [value.summary, ...value.tasks, ...value.questions, ...value.limitations,
    ...value.findings.flatMap((item: unknown) => obj(item) ? [item.claim,item.evidence,item.uncertainty,item.minimum_action] : [])]
    .filter((item): item is string => typeof item === 'string').join(' ');
  if (/\b(date of birth|birth ?date|dob|gender|sex|marital|religion|nationality|ethnicity|race|passport|disability|medical|age|facial expression|emotion|personality)\b/i.test(prose)
    || /\b(hire|hired|reject|rejected|shortlist|ranking|ranked|overall score|match score)\b/i.test(prose)) return false;
  const requiredIds = new Set(requirements.map(item => item.id));
  const seen = new Set<string>();
  for (const finding of value.findings) {
    if (!obj(finding) || !keys(finding, ['requirement_id','status','claim','evidence','source_ids','uncertainty','minimum_action'])
      || typeof finding.requirement_id !== 'string' || !requiredIds.has(finding.requirement_id) || seen.has(finding.requirement_id)
      || !statuses.includes(finding.status as typeof statuses[number]) || finding.status === 'VERIFIED'
      || !short(finding.claim) || !short(finding.evidence) || !short(finding.uncertainty) || !short(finding.minimum_action, 1000)
      || !Array.isArray(finding.source_ids) || finding.source_ids.length > 12 || !finding.source_ids.every((id: unknown) => typeof id === 'string' && sources.has(id))
      || (['SUPPORTED','PARTIAL'].includes(String(finding.status)) && (!String(finding.evidence).trim() || !finding.source_ids.length))) return false;
    seen.add(finding.requirement_id);
  }
  if (service === 'REQUIREMENT_EVALUATION' && seen.size !== requiredIds.size) return false;
  if (service === 'ASSESSMENT_GENERATION' && !value.tasks.length) return false;
  if (service === 'INTERVIEW_PLANNING' && !value.questions.length) return false;
  return true;
}

export const outputSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    service: { type: 'string', enum: services }, summary: { type: 'string' },
    findings: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
      requirement_id: { type: 'string' }, status: { type: 'string', enum: statuses },
      claim: { type: 'string' }, evidence: { type: 'string' }, source_ids: { type: 'array', items: { type: 'string' } },
      uncertainty: { type: 'string' }, minimum_action: { type: 'string' },
    }, required: ['requirement_id','status','claim','evidence','source_ids','uncertainty','minimum_action'] } },
    tasks: { type: 'array', items: { type: 'string' } }, questions: { type: 'array', items: { type: 'string' } },
    limitations: { type: 'array', items: { type: 'string' } }, human_review_required: { type: 'boolean', enum: [true] },
  }, required: ['service','summary','findings','tasks','questions','limitations','human_review_required'],
} as const;
