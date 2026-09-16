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

export async function getPublicVacancies(slug?: string) {
  const { data, error } = await supabase.rpc('list_public_vacancies', { p_slug: slug ?? null });
  if (error) throw new Error('Open vacancies could not be loaded. Please try again.');
  return vacancyRows(data);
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
};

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

