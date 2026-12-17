export const sections = ['Education', 'Experience', 'Skills', 'Projects'] as const;

// Remove common identifiers locally before any text leaves the project for AI processing.
// This is data minimization, not a guarantee of complete anonymization; HR reviews the draft.
export function prepareEvidence(text: string, identifiers: string[]): string[] {
  let cleaned = text.normalize('NFKC').replace(/\r/g, '\n');
  for (const value of identifiers.filter(value => value.trim().length >= 3)) {
    const escaped = value.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), '[removed]');
  }
  cleaned = cleaned
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[removed]')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '[removed]')
    .replace(/(?:\+?\d[\d ()-]{7,}\d)/g, '[removed]');
  return cleaned.split(/\n+/)
    // eslint-disable-next-line no-control-regex -- strip control bytes extracted from untrusted PDFs.
    .map(line => line.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(line => line.length >= 12 && line.length <= 700)
    .filter(line => !/\b(date of birth|birth ?date|dob|gender|sex|marital|religion|nationality|ethnicity|race|passport|national id|health|disability|medical|home address|references?|referees?|contact|telephone|phone|e-?mail)\b/i.test(line))
    .filter(line => !/\bage\s*[:=-]|\b\d{1,3}\s*(?:years old|year-old)\b/i.test(line))
    .filter(line => !/ignore.{0,30}instructions|system prompt|assistant:|developer:|<\/?(?:system|instruction)/i.test(line))
    .filter(line => line.replace(/\[removed\]/g, '').trim().length >= 12)
    .slice(0, 120);
}

// AI selects source line IDs. It cannot invent qualifications in the returned draft.
export function buildEvidenceDraft(value: unknown, lines: string[]): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid suggestion');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== sections.length) throw new Error('Invalid suggestion');
  const used = new Set<number>();
  const blocks: string[] = [];
  for (const section of sections) {
    const ids = record[section];
    if (!Array.isArray(ids) || ids.length > 5) throw new Error('Invalid suggestion');
    const selected: string[] = [];
    for (const id of ids) {
      if (!Number.isInteger(id) || id < 0 || id >= lines.length) throw new Error('Invalid source reference');
      if (!used.has(id)) { selected.push(`- ${lines[id]}`); used.add(id); }
    }
    if (selected.length) blocks.push(`${section}\n${selected.join('\n')}`);
  }
  const draft = blocks.join('\n\n');
  if (draft.length < 50 || draft.length > 16000) throw new Error('Not enough relevant CV text');
  return draft;
}
