import { authenticateReviewRequest } from '../services/review-workspace.mjs';

const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const ROOT=new RegExp(`^/api/v1/tenants/(${UUID})/format-onboarding$`);
const SAMPLES=new RegExp(`^/api/v1/tenants/(${UUID})/format-onboarding/(${UUID})/samples$`);
const response=(statusCode,body)=>({statusCode,body});
const drain=request=>request.resume?.();
const bearer=request=>/^Bearer\s+(.+)$/i.exec(request.headers.authorization??'')?.[1]??null;

/** Retired customer-side format onboarding route; use the platform control plane. */
export async function handleFormatOnboardingApi({request,env=process.env,userClientFactory}){
 const path=new URL(request.url??'/','http://localhost').pathname;
 if(!ROOT.test(path)&&!SAMPLES.test(path)){drain(request);return response(404,{error:'NOT_FOUND'});}
 const token=bearer(request);
 if(!token){drain(request);return response(401,{error:'AUTHENTICATION_REQUIRED'});}
 const factory=userClientFactory??(async(t,e)=>(await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t,e));
 try{
  const userClient=await factory(token,env);
  await authenticateReviewRequest(userClient,token);
 }catch{drain(request);return response(401,{error:'AUTHENTICATION_FAILED'});}
 drain(request);
 return response(403,{error:'PLATFORM_ADMIN_ACCESS_REQUIRED',message:'Customer format samples and output-profile configuration are managed in the private /admin workspace.'});
}
