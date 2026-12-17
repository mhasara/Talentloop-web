import { comparableText } from './cvText.ts';

export type SkillCoverage = {
  mentioned: number;
  total: number;
  percentage: number;
  skills: { name: string; status: 'MENTIONED' | 'NOT_FOUND' | 'REVIEW' }[];
};

/** Counts explicit CV mentions only. This is not a skill verification or hiring score. */
export function skillCoverage(cvText: string, requiredSkills: unknown): SkillCoverage {
  const names = Array.isArray(requiredSkills) ? requiredSkills.filter((item): item is string =>
    typeof item === 'string' && item.trim().length > 0 && item.length <= 100).map(item => item.trim()) : [];
  const unique = [...new Map(names.map(name => [comparableText(name), name])).values()].slice(0, 30);
  const cv = ` ${comparableText(cvText)} `;
  const skills = unique.map(name => {
    const normalized = comparableText(name);
    // Short generic words such as Go and R are too ambiguous in prose.
    if (normalized.replaceAll(' ', '').length < 3) return { name, status: 'REVIEW' as const };
    return { name, status: cv.includes(` ${normalized} `) ? 'MENTIONED' as const : 'NOT_FOUND' as const };
  });
  const mentioned = skills.filter(item => item.status === 'MENTIONED').length;
  return { mentioned, total: skills.length, percentage: skills.length ? Math.round(100 * mentioned / skills.length) : 0, skills };
}
