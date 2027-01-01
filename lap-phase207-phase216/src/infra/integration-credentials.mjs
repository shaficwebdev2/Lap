import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { isUUID } from '../core/validation.mjs';

const KEY_VERSION = 1;
const SECRET_REF_PREFIX = 'supabase-encrypted:';
const AAD = (tenantId, integrationId) => Buffer.from(`logistics-integration:${tenantId}:${integrationId}:v${KEY_VERSION}`);

function encryptionKey(env) {
  const raw = env.INTEGRATION_SECRET_ENCRYPTION_KEY;
  if (!raw) throw new Error('INTEGRATION_ENCRYPTION_KEY_MISSING');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== raw.replace(/=+$/, '')) throw new Error('INTEGRATION_ENCRYPTION_KEY_INVALID');
  return key;
}

export function encryptIntegrationCredentials({ tenantId, integrationId, credentials, env = process.env }) {
  if (!isUUID(tenantId) || !isUUID(integrationId)) throw new Error('INVALID_CREDENTIAL_OWNER');
  if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) throw new Error('INVALID_CREDENTIAL_PAYLOAD');
  const plaintext = Buffer.from(JSON.stringify(credentials));
  if (plaintext.length < 2 || plaintext.length > 64 * 1024) throw new Error('CREDENTIAL_PAYLOAD_SIZE_INVALID');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(env), nonce);
  cipher.setAAD(AAD(tenantId, integrationId));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('base64'), auth_tag: cipher.getAuthTag().toString('base64'), key_version: KEY_VERSION };
}

export function decryptIntegrationCredentials({ tenantId, integrationId, encrypted, env = process.env }) {
  if (!isUUID(tenantId) || !isUUID(integrationId) || encrypted?.key_version !== KEY_VERSION) throw new Error('CREDENTIAL_ENVELOPE_INVALID');
  try {
    const nonce = Buffer.from(encrypted.nonce, 'base64');
    const tag = Buffer.from(encrypted.auth_tag, 'base64');
    const ciphertext = Buffer.from(encrypted.ciphertext, 'base64');
    if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length < 2 || ciphertext.length > 64 * 1024) throw new Error('invalid envelope');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(env), nonce);
    decipher.setAAD(AAD(tenantId, integrationId));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const value = JSON.parse(plaintext.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid payload');
    return value;
  } catch {
    throw new Error('INTEGRATION_CREDENTIAL_DECRYPTION_FAILED');
  }
}

export async function saveIntegrationCredentials(adminClient, { tenantId, integrationId, credentials, env = process.env }) {
  const encrypted = encryptIntegrationCredentials({ tenantId, integrationId, credentials, env });
  const { error } = await adminClient.from('integration_credentials').upsert({
    tenant_id: tenantId, integration_id: integrationId, ...encrypted, updated_at: new Date().toISOString(),
  }, { onConflict: 'tenant_id,integration_id' });
  if (error) throw new Error(`INTEGRATION_CREDENTIAL_SAVE_FAILED:${error.code ?? 'UNKNOWN'}`);
  const { error: pointerError } = await adminClient.from('integrations')
    .update({ secret_ref: `${SECRET_REF_PREFIX}${integrationId}` })
    .eq('tenant_id', tenantId).eq('id', integrationId);
  if (pointerError) throw new Error(`INTEGRATION_SECRET_POINTER_UPDATE_FAILED:${pointerError.code ?? 'UNKNOWN'}`);
  return `${SECRET_REF_PREFIX}${integrationId}`;
}

export async function resolveIntegrationCredentials(adminClient, secretRef, provider, tenantId, env = process.env) {
  if (typeof secretRef !== 'string' || !secretRef.startsWith(SECRET_REF_PREFIX)) throw new Error('INTEGRATION_SECRET_REFERENCE_INVALID');
  const integrationId = secretRef.slice(SECRET_REF_PREFIX.length);
  if (!isUUID(integrationId) || !isUUID(tenantId)) throw new Error('INTEGRATION_SECRET_REFERENCE_INVALID');
  const { data, error } = await adminClient.from('integration_credentials')
    .select('tenant_id,integration_id,ciphertext,nonce,auth_tag,key_version')
    .eq('integration_id', integrationId).single();
  if (error || !data) throw new Error('INTEGRATION_CREDENTIALS_NOT_FOUND');
  if (data.tenant_id !== tenantId || data.integration_id !== integrationId) throw new Error('INTEGRATION_CREDENTIAL_OWNER_MISMATCH');
  const credentials = decryptIntegrationCredentials({ tenantId, integrationId, encrypted: data, env });
  if (!['meta_whatsapp','gmail','microsoft_graph'].includes(provider)) throw new Error('INTEGRATION_PROVIDER_UNSUPPORTED');
  if (provider !== 'meta_whatsapp' && !credentials.accessToken) throw new Error('INTEGRATION_ACCESS_TOKEN_MISSING');
  if (provider === 'meta_whatsapp' && !credentials.accessToken) throw new Error('INTEGRATION_ACCESS_TOKEN_MISSING');
  return credentials;
}

async function boundedTokenRequest(url, params, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(url, { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded','accept':'application/json'}, body:new URLSearchParams(params), redirect:'error', signal:AbortSignal.timeout(10000) });
  } catch { throw new Error('OAUTH_TOKEN_ENDPOINT_UNAVAILABLE'); }
  const length=Number(response.headers?.get?.('content-length')??0);
  if(length>65536)throw new Error('OAUTH_TOKEN_RESPONSE_TOO_LARGE');
  const text=await response.text();if(text.length>65536)throw new Error('OAUTH_TOKEN_RESPONSE_TOO_LARGE');
  let payload;try{payload=JSON.parse(text);}catch{throw new Error('OAUTH_TOKEN_RESPONSE_INVALID');}
  if(!response.ok){if(['invalid_grant','invalid_client','unauthorized_client'].includes(payload.error))throw new Error('INTEGRATION_REAUTH_REQUIRED');throw new Error('OAUTH_TOKEN_REFRESH_FAILED');}
  if(typeof payload.access_token!=='string'||!payload.access_token)throw new Error('OAUTH_ACCESS_TOKEN_MISSING');
  return payload;
}

export async function refreshOAuthAccessToken({provider,credentials,env=process.env,fetchImpl=fetch,now=Date.now()}) {
  if(!credentials?.refreshToken)throw new Error('INTEGRATION_REFRESH_TOKEN_MISSING');
  let url,params;
  if(provider==='gmail'){
    const clientId=env.GMAIL_OAUTH_CLIENT_ID??env.GOOGLE_OAUTH_CLIENT_ID;const clientSecret=env.GMAIL_OAUTH_CLIENT_SECRET??env.GOOGLE_OAUTH_CLIENT_SECRET;
    if(!clientId||!clientSecret)throw new Error('GMAIL_OAUTH_CLIENT_CONFIGURATION_MISSING');
    url='https://oauth2.googleapis.com/token';params={client_id:clientId,client_secret:clientSecret,refresh_token:credentials.refreshToken,grant_type:'refresh_token'};
  }else if(provider==='microsoft_graph'){
    const clientId=env.MICROSOFT_OAUTH_CLIENT_ID;const clientSecret=env.MICROSOFT_OAUTH_CLIENT_SECRET;const tenant=String(credentials.tenantId??env.MICROSOFT_OAUTH_TENANT_ID??'common');
    if(!clientId||!clientSecret)throw new Error('MICROSOFT_OAUTH_CLIENT_CONFIGURATION_MISSING');
    if(!/^[A-Za-z0-9.-]{1,128}$/.test(tenant))throw new Error('MICROSOFT_OAUTH_TENANT_INVALID');
    url=`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
    params={client_id:clientId,client_secret:clientSecret,refresh_token:credentials.refreshToken,grant_type:'refresh_token',scope:credentials.scope??'offline_access https://graph.microsoft.com/Mail.Read'};
  }else throw new Error('OAUTH_REFRESH_PROVIDER_UNSUPPORTED');
  const payload=await boundedTokenRequest(url,params,fetchImpl);
  const expiresIn=Number(payload.expires_in);if(!Number.isFinite(expiresIn)||expiresIn<60||expiresIn>86400*90)throw new Error('OAUTH_TOKEN_EXPIRY_INVALID');
  return {...credentials,accessToken:payload.access_token,refreshToken:payload.refresh_token??credentials.refreshToken,tokenType:payload.token_type??credentials.tokenType??'Bearer',scope:payload.scope??credentials.scope??null,expiresAt:new Date(now+expiresIn*1000-30000).toISOString(),lastRefreshAt:new Date(now).toISOString()};
}

export function createIntegrationCredentialResolver({ adminClient, env = process.env, fetchImpl=fetch, workerId=`credential-refresh-${randomUUID()}` }) {
  return async (secretRef, provider, tenantId) => {
    const credentials=await resolveIntegrationCredentials(adminClient,secretRef,provider,tenantId,env);
    if(provider==='meta_whatsapp'){const metaExpiry=Date.parse(credentials.expiresAt??'');if(Number.isFinite(metaExpiry)&&metaExpiry<=Date.now()+5*60*1000)throw new Error('META_ACCESS_TOKEN_REAUTH_REQUIRED');return credentials;}
    const expiresAt=Date.parse(credentials.expiresAt??'');
    const refreshDue=Number.isFinite(expiresAt)&&expiresAt<=Date.now()+5*60*1000;
    if(!refreshDue)return credentials;
    if(!credentials.refreshToken)throw new Error('INTEGRATION_REAUTH_REQUIRED');
    const integrationId=secretRef.slice(SECRET_REF_PREFIX.length);
    const {data:claimed,error:claimError}=await adminClient.rpc('claim_integration_credential_refresh',{p_tenant_id:tenantId,p_integration_id:integrationId,p_worker_id:workerId,p_lease_seconds:30});
    if(claimError)throw new Error('INTEGRATION_REFRESH_LOCK_FAILED');
    if(!claimed){
      const latest=await resolveIntegrationCredentials(adminClient,secretRef,provider,tenantId,env);
      const latestExpiry=Date.parse(latest.expiresAt??'');
      if(Number.isFinite(latestExpiry)&&latestExpiry>Date.now()+60*1000)return latest;
      throw new Error('INTEGRATION_TOKEN_REFRESH_BUSY');
    }
    try{
      const refreshed=await refreshOAuthAccessToken({provider,credentials,env,fetchImpl});
      await saveIntegrationCredentials(adminClient,{tenantId,integrationId,credentials:refreshed,env});
      return refreshed;
    }finally{
      await adminClient.rpc('release_integration_credential_refresh',{p_tenant_id:tenantId,p_integration_id:integrationId,p_worker_id:workerId}).catch(()=>{});
    }
  };
}
