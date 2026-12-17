import { quoteAppearsInCv } from './cvText.ts';

const protectedDetail = /\b(date of birth|birth ?date|dob|gender|sex|marital|religion|nationality|ethnicity|race|passport|disability|medical|age|photo|face|emotion|personality)\b/i;
const promptAttack = /ignore.{0,30}instructions|system prompt|assistant:|developer:|<\/?(?:system|instruction)/i;
const listLimits = { experience: 8, skills: 30, projects: 12, certifications: 12, technologies: 30, achievements: 12, potentialIssues: 5 } as const;
const fieldLimits = { firstName: 80, lastName: 80, email: 254, phone: 30, education: 2000, availability: 160, portfolioUrl: 500, githubUrl: 500, linkedinUrl: 500 } as const;

function safeText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() && value.length <= max
    && !protectedDetail.test(value) && !promptAttack.test(value) ? value.trim() : null;
}

export function normalizeCvDraft(value: unknown, cvText: string, requirementIds: Set<string>) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const fields = Object.fromEntries(Object.entries(fieldLimits).map(([key, max]) => [key, safeText(raw[key], max)]));
  for (const key of ['portfolioUrl', 'githubUrl', 'linkedinUrl']) {
    if (fields[key]) {
      try { if (!['https:', 'http:'].includes(new URL(fields[key] as string).protocol)) fields[key] = null; }
      catch { fields[key] = null; }
    }
  }
  const yearsExperience = typeof raw.yearsExperience === 'number' && Number.isFinite(raw.yearsExperience)
    && raw.yearsExperience >= 0 && raw.yearsExperience <= 60 ? raw.yearsExperience : null;
  const currentStatus = typeof raw.currentStatus === 'string'
    && ['STUDENT', 'EMPLOYED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'OTHER'].includes(raw.currentStatus) ? raw.currentStatus : null;
  const lists = Object.fromEntries(Object.entries(listLimits).map(([key, limit]) => [key,
    Array.isArray(raw[key]) ? raw[key].filter((item): item is string => safeText(item, 500) !== null).slice(0, limit) : [],
  ]));
  const evidence = Array.isArray(raw.evidence) ? raw.evidence.filter((item): item is { field: string; quote: string } =>
    item && typeof item === 'object' && safeText(item.field, 80) !== null
    && typeof item.quote === 'string' && item.quote.length <= 240 && quoteAppearsInCv(item.quote, cvText)).slice(0, 12) : [];
  const seen = new Set<string>();
  const adaptiveQuestions = Array.isArray(raw.adaptiveQuestions) ? raw.adaptiveQuestions.filter((item): item is { requirementId: string; question: string; why: string } => {
    if (!item || typeof item !== 'object' || !requirementIds.has(item.requirementId) || seen.has(item.requirementId)
      || safeText(item.question, 350) === null || safeText(item.why, 350) === null) return false;
    seen.add(item.requirementId);
    return true;
  }).slice(0, 4) : [];
  const summary = safeText(raw.summary, 1200) ?? '';
  const useful = Object.values(fields).some(Boolean) || yearsExperience !== null || Object.values(lists).some(items => (items as string[]).length > 0);
  if (!useful) return null;
  const discarded = (Array.isArray(raw.evidence) && evidence.length < raw.evidence.length)
    || (Array.isArray(raw.adaptiveQuestions) && adaptiveQuestions.length < raw.adaptiveQuestions.length);
  if (discarded) {
    const issues = lists.potentialIssues as string[];
    if (issues.length >= 5) issues.pop();
    issues.push('Some suggestions could not be confirmed from the CV. Please review the details yourself.');
  }
  return { ...fields, currentStatus, yearsExperience, evidence, summary, ...lists, adaptiveQuestions };
}
