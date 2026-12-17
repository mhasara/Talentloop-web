import { isDemoMode, supabase } from '../../lib/supabase';

export type PublicVacancy = {
  slug: string;
  reference: string;
  title: string;
  department: string;
  location: string;
  employment_type: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
  description: string;
  requirements: string[];
  required_skills: string[];
  openings: number;
  application_deadline: string;
  published_at: string;
};

export const candidateLocationKey = 'recruitment-system-candidate-location';

const demoVacancies: PublicVacancy[] = [
  {
    slug: 'software-engineer', reference: 'VAC-DEMO-ENG', title: 'Software Engineer', department: 'Engineering',
    location: 'Remote / Worldwide', employment_type: 'FULL_TIME', openings: 2, application_deadline: '2026-12-31',
    published_at: '2026-10-01T09:00:00.000Z', description: 'Build clear, reliable product experiences with a team that values evidence, thoughtful trade-offs, and human review.',
    requirements: ['React and TypeScript application development', 'Node.js services and API design', 'PostgreSQL data modelling', 'AWS deployment fundamentals', 'System architecture reasoning'],
    required_skills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL', 'AWS'],
  },
  {
    slug: 'product-designer', reference: 'VAC-DEMO-DES', title: 'Product Designer', department: 'Product',
    location: 'London, United Kingdom', employment_type: 'FULL_TIME', openings: 1, application_deadline: '2026-11-30',
    published_at: '2026-10-02T09:00:00.000Z', description: 'Shape accessible workflows for people making consequential hiring decisions, from first sketch through measured release.',
    requirements: ['Accessible interaction design', 'Research-led product decisions', 'Clear design systems', 'Collaboration with engineering'],
    required_skills: ['Figma', 'Accessibility', 'User research', 'Design systems'],
  },
];

export async function resolveBrowserLocation(): Promise<string> {
  if (!navigator.geolocation) throw new Error('Location is not supported by this browser.');
  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 });
  });
  const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${position.coords.latitude}&lon=${position.coords.longitude}&zoom=10&addressdetails=1`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Your location could not be resolved.');
  const payload = await response.json() as { address?: Record<string, string> };
  const address = payload.address ?? {};
  const city = address.city ?? address.town ?? address.village ?? address.municipality ?? address.county;
  const country = address.country;
  const result = [city, country].filter(Boolean).join(', ');
  if (!result) throw new Error('Your location could not be resolved.');
  return result;
}

function vacancyRows(value: unknown): PublicVacancy[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is PublicVacancy => {
    if (!item || typeof item !== 'object') return false;
    const row = item as Record<string, unknown>;
    return typeof row.slug === 'string'
      && typeof row.reference === 'string'
      && typeof row.title === 'string'
      && typeof row.department === 'string'
      && typeof row.location === 'string'
      && typeof row.employment_type === 'string'
      && typeof row.description === 'string'
      && Array.isArray(row.requirements)
      && Array.isArray(row.required_skills)
      && typeof row.openings === 'number'
      && typeof row.application_deadline === 'string';
  });
}

function matchesLocation(vacancy: PublicVacancy, location: string) {
  const vacancyLocation = vacancy.location.toLowerCase();
  if (/\b(remote|global|worldwide)\b/.test(vacancyLocation)) return true;
  return location.toLowerCase().split(/[^a-z0-9]+/).filter(term => term.length >= 3)
    .some(term => vacancyLocation.includes(term));
}

export async function getPublicVacancies(slug?: string, location?: string) {
  if (isDemoMode) {
    const rows = slug ? demoVacancies.filter(item => item.slug === slug) : demoVacancies;
    return location?.trim() ? rows.filter(row => matchesLocation(row, location.trim())) : rows;
  }
  const { data, error } = await supabase.rpc('list_public_vacancies', {
    p_slug: slug ?? null,
    p_location: location?.trim() || null,
  });
  if (!error) return vacancyRows(data);

  // Keep older deployments usable until the location-aware migration is applied.
  const fallback = await supabase.rpc('list_public_vacancies', { p_slug: slug ?? null });
  if (fallback.error) throw new Error('Open vacancies could not be loaded. Please try again.');
  const rows = vacancyRows(fallback.data);
  return location?.trim() ? rows.filter(row => matchesLocation(row, location.trim())) : rows;
}

export type ApplicationForm = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  location: string;
  education: string;
  currentStatus: string;
  yearsExperience: string;
  availability: string;
  portfolioUrl: string;
  githubUrl: string;
  linkedinUrl: string;
  consent: boolean;
  website: string;
  cv: File;
};

export type ApplicationReceipt = {
  application_reference: string;
  vacancy_title: string;
  email_sent?: boolean;
  email_error?: 'missing_configuration' | 'provider_rejected' | 'provider_unavailable' | null;
};

export type CandidateJourney = {
  candidate_name: string;
  timeline: { application_id: string; label: string; occurred_at: string }[];
  profile: {
    first_name: string | null;
    last_name: string | null;
    email: string;
    phone: string | null;
    location: string | null;
    education: string | null;
    current_status: string | null;
    years_experience: number | null;
    availability: string | null;
    portfolio_url: string | null;
    github_url: string | null;
    linkedin_url: string | null;
  };
  profile_completion: number;
  applications: { id: string; vacancy_title: string; department: string; location: string; requirements: string[]; required_skills: string[]; stage: string; stage_label: string; applied_at: string; updated_at: string; next_step: string }[];
  documents: { id: string; kind: string; original_name: string; created_at: string }[];
  interviews: { application_id: string; scheduled_at: string; duration_minutes: number; status: string; meeting_url: string | null }[];
};

export async function loadCandidateJourney() {
  const { data, error } = await supabase.functions.invoke('candidate-journey', { body: {} });
  if (error) {
    const context = 'context' in error ? error.context : null;
    if (context instanceof Response) {
      try {
        const payload = await context.clone().json() as { error?: unknown };
        if (typeof payload.error === 'string') throw new Error(payload.error);
      } catch (reason) { if (reason instanceof Error && reason.message !== 'Unexpected end of JSON input') throw reason; }
    }
    throw new Error('Journey status is temporarily unavailable. Please try again.');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.applications)) {
    throw new Error('Your candidate account is not linked to an application yet.');
  }
  return data as CandidateJourney;
}

export async function openCandidateDocument(documentId: string) {
  const { data, error } = await supabase.functions.invoke('candidate-document-access', { body: { documentId } });
  if (error || typeof data?.url !== 'string') throw new Error('This private document could not be opened.');
  window.location.assign(data.url);
}

export type ApplicationSuggestion = {
  draftId: string;
  skillCoverage?: { mentioned: number; total: number; percentage: number; skills: { name: string; status: 'MENTIONED' | 'NOT_FOUND' | 'REVIEW' }[] };
  jobContext?: { title: string; description: string; requirements: string[] };
  suggestions: Partial<Record<keyof ApplicationForm, string | number>>;
  evidence: { field: string; quote: string }[];
  preview: {
    summary: string; experience: string[]; skills: string[]; projects: string[];
    certifications: string[]; technologies: string[]; achievements: string[]; potentialIssues: string[];
  };
  adaptiveQuestions: { requirementId: string; question: string; why: string }[];
  human_review_required: true;
};

export async function suggestApplicationDetails(cv: File, vacancySlug: string) {
  const body = new FormData();
  body.set('cv', cv);
  body.set('vacancySlug', vacancySlug);
  const { data, error } = await supabase.functions.invoke('suggest-application-details', { body });
  if (error) {
    const context = 'context' in error ? error.context : null;
    if (context instanceof Response) {
      try { const payload = await context.clone().json() as { error?: unknown }; if (typeof payload.error === 'string') throw new Error(payload.error); } catch (reason) { if (reason instanceof Error && reason.message !== 'Unexpected end of JSON input') throw reason; }
    }
    throw new Error('CV autofill is unavailable. Complete the form manually.');
  }
  if (!data || typeof data !== 'object' || !data.suggestions || !Array.isArray(data.evidence)
    || typeof data.draftId !== 'string' || !data.preview || !Array.isArray(data.adaptiveQuestions)) throw new Error('A reliable CV draft could not be prepared.');
  return data as ApplicationSuggestion;
}

export async function submitPublicApplication(vacancySlug: string, application: ApplicationForm, preview?: {
  draftId: string; corrections: Record<string, unknown>; answers: { requirementId: string; answer: string }[];
}) {
  const body = new FormData();
  body.set('vacancySlug', vacancySlug);
  body.set('firstName', application.firstName);
  body.set('lastName', application.lastName);
  body.set('email', application.email);
  body.set('phone', application.phone);
  body.set('location', application.location);
  body.set('education', application.education);
  body.set('currentStatus', application.currentStatus);
  body.set('yearsExperience', application.yearsExperience);
  body.set('availability', application.availability);
  body.set('portfolioUrl', application.portfolioUrl);
  body.set('githubUrl', application.githubUrl);
  body.set('linkedinUrl', application.linkedinUrl);
  body.set('consent', String(application.consent));
  body.set('website', application.website);
  body.set('cv', application.cv);
  if (preview) {
    body.set('previewDraftId', preview.draftId);
    body.set('cvCorrections', JSON.stringify(preview.corrections));
    body.set('adaptiveAnswers', JSON.stringify(preview.answers));
  }

  const { data, error } = await supabase.functions.invoke('submit-application', { body });
  if (error) {
    let message = 'Application could not be submitted. Please try again.';
    const context = 'context' in error ? error.context : null;
    if (context instanceof Response) {
      try {
        const payload = await context.clone().json() as { error?: unknown };
        if (typeof payload.error === 'string') message = payload.error;
      } catch {
        // Keep the safe fallback when the service did not return JSON.
      }
    }
    throw new Error(message);
  }
  if (!data || typeof data.application_reference !== 'string' || typeof data.vacancy_title !== 'string') {
    throw new Error('The application was received, but its reference could not be displayed. Contact HR before resubmitting.');
  }
  return data as ApplicationReceipt;
}

