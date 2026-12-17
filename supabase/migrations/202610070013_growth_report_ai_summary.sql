alter table public.candidate_growth_reports
  add column ai_summary jsonb check (ai_summary is null or jsonb_typeof(ai_summary)='object'),
  add column ai_model text,
  add column ai_prompt_version text,
  add column ai_generated_at timestamptz;
