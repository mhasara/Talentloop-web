import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const emailPattern = /^\S+@\S+\.\S+$/;

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function value(form: FormData, key: string, max: number) {
  const entry = form.get(key);
  return typeof entry === 'string' ? entry.trim().slice(0, max + 1) : '';
}

function optionalUrl(input: string) {
  if (!input) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function safeFileName(name: string) {
  const cleaned = name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-120);
  return cleaned || 'candidate-cv.pdf';
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return respond({ error: 'Application service is unavailable' }, 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return respond({ error: 'Invalid application form' }, 400);
  }

  // Honeypot used by the public form. Real applicants never fill this field.
  if (value(form, 'website', 200)) return respond({ error: 'Application could not be submitted' }, 400);

  const vacancySlug = value(form, 'vacancySlug', 200);
  const firstName = value(form, 'firstName', 80);
  const lastName = value(form, 'lastName', 80);
  const email = value(form, 'email', 254).toLowerCase();
  const phone = value(form, 'phone', 30);
  const location = value(form, 'location', 160);
  const education = value(form, 'education', 5000);
  const currentStatus = value(form, 'currentStatus', 30);
  const yearsExperienceText = value(form, 'yearsExperience', 5);
  const yearsExperience = Number(yearsExperienceText);
  const availability = value(form, 'availability', 160);
  const portfolio = value(form, 'portfolioUrl', 500);
  const github = value(form, 'githubUrl', 500);
  const linkedin = value(form, 'linkedinUrl', 500);
  const portfolioUrl = optionalUrl(portfolio);
  const githubUrl = optionalUrl(github);
  const linkedinUrl = optionalUrl(linkedin);
  const cv = form.get('cv');

  const detailsInvalid = !slugPattern.test(vacancySlug)
    || firstName.length < 1 || lastName.length < 1
    || !emailPattern.test(email)
    || phone.length < 7 || location.length < 2 || education.length < 2
    || !['STUDENT', 'EMPLOYED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'OTHER'].includes(currentStatus)
    || !Number.isFinite(yearsExperience) || yearsExperience < 0 || yearsExperience > 60
    || availability.length < 2
    || (portfolio.length > 0 && !portfolioUrl)
    || (github.length > 0 && !githubUrl)
    || (linkedin.length > 0 && !linkedinUrl)
    || form.get('consent') !== 'true';
  if (detailsInvalid) return respond({ error: 'Check the required application details and consent, then try again' }, 400);

  if (!(cv instanceof File) || cv.size < 1 || cv.size > 10 * 1024 * 1024
    || cv.type !== 'application/pdf' || !cv.name.toLowerCase().endsWith('.pdf')) {
    return respond({ error: 'Upload a PDF CV no larger than 10 MB' }, 400);
  }
  const signature = new TextDecoder().decode(await cv.slice(0, 5).arrayBuffer());
  if (signature !== '%PDF-') return respond({ error: 'The uploaded file is not a valid PDF' }, 400);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const uploadId = crypto.randomUUID();
  const storagePath = `applications/${uploadId}/${safeFileName(cv.name)}`;
  const { error: uploadError } = await admin.storage.from('candidate-private').upload(storagePath, cv, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (uploadError) return respond({ error: 'CV upload failed. Please try again' }, 502);

  const { data, error } = await admin.rpc('submit_candidate_application', {
    p_vacancy_slug: vacancySlug,
    p_first_name: firstName,
    p_last_name: lastName,
    p_email: email,
    p_phone: phone,
    p_location: location,
    p_education: education,
    p_current_status: currentStatus,
    p_years_experience: yearsExperience,
    p_availability: availability,
    p_portfolio_url: portfolioUrl,
    p_github_url: githubUrl,
    p_linkedin_url: linkedinUrl,
    p_storage_path: storagePath,
    p_original_name: cv.name.slice(0, 255),
    p_mime_type: 'application/pdf',
    p_size_bytes: cv.size,
  });

  if (error) {
    await admin.storage.from('candidate-private').remove([storagePath]);
    const duplicate = error.code === '23505';
    const unavailable = error.code === 'P0002';
    return respond({
      error: duplicate
        ? 'You have already applied for this vacancy with this email address'
        : unavailable
          ? 'This vacancy is no longer accepting applications'
          : 'Application could not be submitted. Please try again',
    }, duplicate ? 409 : unavailable ? 404 : 400);
  }

  return respond(data, 201);
});

