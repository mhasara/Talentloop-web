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

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

async function sendApplicationReceiptEmail(email: string, firstName: string, reference: string, vacancyTitle: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('CANDIDATE_EMAIL_FROM');
  if (!apiKey || !from) {
    console.error('Candidate receipt email is not configured', { hasApiKey: Boolean(apiKey), hasFrom: Boolean(from), reference });
    return false;
  }

  const safeFirstName = escapeHtml(firstName);
  const safeReference = escapeHtml(reference);
  const safeVacancyTitle = escapeHtml(vacancyTitle);
  const journeyUrl = `${Deno.env.get('PUBLIC_APP_URL') ?? allowedOrigin}/candidate-journey`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Application received: ${reference}`,
        text: `Hi ${firstName},\n\nWe received your application for ${vacancyTitle}. Your private application reference is ${reference}.\n\nTrack your candidate journey: ${journeyUrl}\nUse your reference and this email address to view safe status updates.\n\nThank you.`,
        html: `<div style="background:#f5f8fc;padding:40px 24px;font-family:Arial,sans-serif;color:#173b63"><div style="max-width:560px;margin:0 auto;text-align:center;background:#fff;padding:40px 28px;border:1px solid #d9e3ef"><div style="font-size:14px;font-weight:700;letter-spacing:1.5px;color:#245d91">APPLICATION RECEIVED</div><h1 style="font-size:30px;margin:22px 0 16px;color:#173b63">Thank you for applying.</h1><p style="font-size:16px;line-height:1.6;color:#5b6f84">Hi ${safeFirstName}, we received your application for <strong>${safeVacancyTitle}</strong>.</p><div style="margin:28px 0;padding:22px 16px;background:#edf4fa;border:1px solid #c5d8eb"><div style="font-size:12px;font-weight:700;letter-spacing:1.2px;color:#5b6f84">YOUR PRIVATE REFERENCE</div><div style="font-size:24px;font-weight:700;margin-top:10px;color:#173b63">${safeReference}</div></div><p style="font-size:14px;line-height:1.6;color:#5b6f84">Use your reference and this email address to follow your application.</p><a href="${journeyUrl}" style="display:inline-block;margin-top:12px;padding:13px 20px;color:#fff;background:#245d91;text-decoration:none;font-weight:700">Open Candidate Journey Center</a></div></div>`,
      }),
    });
    if (!result.ok) {
      console.error('Candidate receipt email provider rejected the message', { status: result.status, reference });
      return false;
    }
    return true;
  } catch (error) {
    console.error('Candidate receipt email delivery failed', { reference, error: error instanceof Error ? error.name : 'unknown' });
    return false;
  } finally {
    clearTimeout(timeout);
  }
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

  const receipt = data as { application_reference?: unknown; vacancy_title?: unknown };
  let emailSent = false;
  if (typeof receipt.application_reference === 'string' && typeof receipt.vacancy_title === 'string') {
    emailSent = await sendApplicationReceiptEmail(email, firstName, receipt.application_reference, receipt.vacancy_title);
  }

  return respond({ ...data, email_sent: emailSent }, 201);
});

