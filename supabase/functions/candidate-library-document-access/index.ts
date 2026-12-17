import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configuredOrigin=Deno.env.get('ALLOWED_ORIGIN')??'http://localhost:5173';
const local=/^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(configuredOrigin);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async request=>{
  const origin=request.headers.get('Origin');
  const allowed=!origin||origin===configuredOrigin||(local&&/^http:\/\/(localhost|127\.0\.0\.1):517[34]$/.test(origin));
  const headers={'Access-Control-Allow-Origin':origin&&allowed?origin:configuredOrigin,
    'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(!allowed)return reply({error:'Origin not allowed'},403);
  if(request.method==='OPTIONS')return new Response(null,{headers});
  if(request.method!=='POST')return reply({error:'Method not allowed'},405);
  const token=request.headers.get('Authorization');
  if(!token?.startsWith('Bearer '))return reply({error:'Sign in required'},401);
  const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(!url||!anon||!secret)return reply({error:'Document access unavailable'},503);
  let body:{libraryId?:unknown;applicationId?:unknown};
  try {const raw=await request.text();if(raw.length>500)return reply({error:'Request too large'},413);body=JSON.parse(raw);}catch{return reply({error:'Invalid request'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['libraryId','applicationId'].includes(key)))return reply({error:'Invalid request'},400);
  const libraryId=body.libraryId,applicationId=body.applicationId;
  if(typeof libraryId!=='string'||!uuid.test(libraryId)||(applicationId!==undefined&&(typeof applicationId!=='string'||!uuid.test(applicationId))))return reply({error:'Invalid document request'},400);
  const caller=createClient(url,anon,{global:{headers:{Authorization:token}},auth:{persistSession:false}});
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user},error:authError}=await caller.auth.getUser();
  if(authError||!user)return reply({error:'Sign in required'},401);
  const {data:item,error:itemError}=await caller.from('candidate_evidence_library').select('candidate_id,document_id').eq('id',libraryId).maybeSingle();
  if(itemError||!item?.document_id)return reply({error:'Document unavailable'},404);
  const {data:owned}=await admin.from('candidates').select('id').eq('id',item.candidate_id).eq('auth_user_id',user.id).eq('privacy_status','ACTIVE').maybeSingle();
  if(!owned){
    if(typeof applicationId!=='string')return reply({error:'Document unavailable'},404);
    const {data:canReview}=await caller.rpc('can_review_application',{p_application:applicationId});
    const {data:link}=await caller.from('candidate_evidence_library_links').select('id').eq('library_id',libraryId).eq('application_id',applicationId).limit(1).maybeSingle();
    if(canReview!==true||!link)return reply({error:'Document unavailable'},404);
  }
  const {data:document}=await admin.from('candidate_documents').select('candidate_id,storage_path,mime_type').eq('id',item.document_id).maybeSingle();
  if(!document||document.candidate_id!==item.candidate_id||document.mime_type!=='application/pdf')return reply({error:'Document unavailable'},404);
  const {data,error}=await admin.storage.from('candidate-private').createSignedUrl(document.storage_path,60);
  if(error||!data?.signedUrl)return reply({error:'Private document could not be opened'},503);
  return reply({url:data.signedUrl,expires_in:60});
});
