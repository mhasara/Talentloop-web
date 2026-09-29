import { supabase } from '../../lib/supabase';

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
};

export type CandidateJourney = {
  application_reference: string;
  candidate_name: string;
  vacancy_title: string;
  department: string;
  location: string;
  stage: string;
  stage_label: string;
  applied_at: string;
  updated_at: string;
  next_step: string;
  timeline: { label: string; occurred_at: string }[];
};

export async function lookupCandidateJourney(reference: string, email: string) {
  const { data, error } = await supabase.functions.invoke('candidate-journey', { body: { reference, email } });
  if (error) throw new Error('Journey status is temporarily unavailable. Please try again.');
  if (!data || typeof data !== 'object' || typeof data.application_reference !== 'string') {
    throw new Error('We could not find an application with those details.');
  }
  return data as CandidateJourney;
}

export type ApplicationSuggestion = {
  suggestions: Partial<Record<keyof ApplicationForm, string | number>>;
  evidence: { field: string; quote: string }[];
  human_review_required: true;
};

export async function suggestApplicationDetails(cv: File) {
  const body = new FormData();
  body.set('cv', cv);
  const { data, error } = await supabase.functions.invoke('suggest-application-details', { body });
  if (error) {
    const context = 'context' in error ? error.context : null;
    if (context instanceof Response) {
      try { const payload = await context.clone().json() as { error?: unknown }; if (typeof payload.error === 'string') throw new Error(payload.error); } catch (reason) { if (reason instanceof Error && reason.message !== 'Unexpected end of JSON input') throw reason; }
    }
    throw new Error('CV autofill is unavailable. Complete the form manually.');
  }
  if (!data || typeof data !== 'object' || !data.suggestions || !Array.isArray(data.evidence)) throw new Error('A reliable CV draft could not be prepared.');
  return data as ApplicationSuggestion;
}

export async function submitPublicApplication(vacancySlug: string, application: ApplicationForm) {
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

