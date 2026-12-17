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

type EmailDeliveryResult = { sent: boolean; reason?: 'missing_configuration' | 'provider_rejected' | 'provider_unavailable' };

async function sendApplicationReceiptEmail(email: string, firstName: string, vacancyTitle: string): Promise<EmailDeliveryResult> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('CANDIDATE_EMAIL_FROM');
  if (!apiKey || !from) {
    console.error('Candidate receipt email is not configured', { hasApiKey: Boolean(apiKey), hasFrom: Boolean(from) });
    return { sent: false, reason: 'missing_configuration' };
  }

  const safeFirstName = escapeHtml(firstName);
  const safeVacancyTitle = escapeHtml(vacancyTitle);
  const journeyUrl = `${Deno.env.get('PUBLIC_APP_URL') ?? allowedOrigin}/candidate/dashboard`;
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
        subject: 'Application received',
        text: `Hi ${firstName},\n\nWe received your application for ${vacancyTitle}.\n\nOpen your candidate dashboard: ${journeyUrl}\nSign in with this email address and the password you created to view updates.\n\nThank you.`,
        html: `<div style="background:#f5f8fc;padding:40px 24px;font-family:Arial,sans-serif;color:#173b63"><div style="max-width:560px;margin:0 auto;text-align:center;background:#fff;padding:40px 28px;border:1px solid #d9e3ef"><div style="font-size:14px;font-weight:700;letter-spacing:1.5px;color:#245d91">APPLICATION RECEIVED</div><h1 style="font-size:30px;margin:22px 0 16px;color:#173b63">Thank you for applying.</h1><p style="font-size:16px;line-height:1.6;color:#5b6f84">Hi ${safeFirstName}, we received your application for <strong>${safeVacancyTitle}</strong>.</p><p style="font-size:14px;line-height:1.6;color:#5b6f84">Sign in with this email address and the password you created to follow your application.</p><a href="${journeyUrl}" style="display:inline-block;margin-top:12px;padding:13px 20px;color:#fff;background:#245d91;text-decoration:none;font-weight:700">Open candidate dashboard</a></div></div>`,
      }),
    });
    if (!result.ok) {
      const providerBody = await result.text();
      console.error('Candidate receipt email provider rejected the message', { status: result.status, providerBody: providerBody.slice(0, 500) });
      return { sent: false, reason: 'provider_rejected' };
    }
    return { sent: true };
  } catch (error) {
    console.error('Candidate receipt email delivery failed', { error: error instanceof Error ? error.name : 'unknown' });
    return { sent: false, reason: 'provider_unavailable' };
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);
  if (Number(request.headers.get('Content-Length') ?? 0) > 10 * 1024 * 1024 + 131072) return respond({ error: 'Application upload is too large' }, 413);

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
  const previewDraft = value(form, 'previewDraftId', 40);
  const correctionText = value(form, 'cvCorrections', 30000);
  const answersText = value(form, 'adaptiveAnswers', 12000);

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
  let previewUserId = '';
  let corrections: Record<string, unknown> = {};
  let answers: unknown[] = [];
  let cvHash = '';
  if (previewDraft) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(previewDraft)
      || correctionText.length > 30000 || answersText.length > 12000) return respond({ error: 'Review your CV interpretation again' }, 400);
    const auth = request.headers.get('Authorization');
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    if (!auth?.startsWith('Bearer ') || !anon) return respond({ error: 'Sign in to confirm your CV preview' }, 401);
    const caller = createClient(supabaseUrl, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user?.email_confirmed_at || user.email?.toLowerCase() !== email) return respond({ error: 'Verified candidate sign-in required' }, 401);
    previewUserId = user.id;
    try {
      corrections = JSON.parse(correctionText);
      answers = JSON.parse(answersText || '[]');
      if (!corrections || Array.isArray(corrections) || typeof corrections !== 'object' || !Array.isArray(answers)) throw new Error();
    } catch { return respond({ error: 'Review your CV interpretation again' }, 400); }
    const digest = await crypto.subtle.digest('SHA-256', await cv.arrayBuffer());
    cvHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
  }
  const uploadId = crypto.randomUUID();
  const storagePath = `applications/${uploadId}/${safeFileName(cv.name)}`;
  const { error: uploadError } = await admin.storage.from('candidate-private').upload(storagePath, cv, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (uploadError) return respond({ error: 'CV upload failed. Please try again' }, 502);

  const payload = {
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
  };
  const { data, error } = previewDraft
    ? await admin.rpc('submit_candidate_application_with_preview', {
      p_payload: { vacancySlug,firstName,lastName,email,phone,location,education,currentStatus,yearsExperience,
        availability,portfolioUrl,githubUrl,linkedinUrl,storagePath,originalName:cv.name.slice(0,255),mimeType:'application/pdf',sizeBytes:cv.size },
      p_draft:previewDraft,p_user:previewUserId,p_cv_hash:cvHash,p_corrections:corrections,p_answers:answers,
    })
    : await admin.rpc('submit_candidate_application', payload);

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
  let emailDelivery: EmailDeliveryResult = { sent: false, reason: 'missing_configuration' };
  if (typeof receipt.vacancy_title === 'string') {
    emailDelivery = await sendApplicationReceiptEmail(email, firstName, receipt.vacancy_title);
  }

  return respond({ ...data, email_sent: emailDelivery.sent, email_error: emailDelivery.reason ?? null }, 201);
});

