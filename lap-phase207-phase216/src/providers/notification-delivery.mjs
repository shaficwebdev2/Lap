const EMAIL_HOSTS = new Set(['gmail.googleapis.com', 'graph.microsoft.com']);
const META_HOSTS = new Set(['graph.facebook.com']);
function fail(code) { const error = new Error(code); error.code = code; throw error; }
function validateEmail(value) { if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail('NOTIFICATION_EMAIL_INVALID'); return value; }
function validatePhone(value) { if (typeof value !== 'string' || !/^[1-9][0-9]{7,14}$/.test(value)) fail('NOTIFICATION_PHONE_INVALID'); return value; }
function safeText(value, max = 2000) { return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\r\n?/g, '\n').slice(0, max); }
async function postJson(urlValue, { accessToken, body, fetchImpl = fetch, allowedHosts, prefix }) {
  let url;
  try { url = new URL(urlValue); } catch { fail(`${prefix}_URL_INVALID`); }
  if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname) || url.username || url.password) fail(`${prefix}_URL_NOT_ALLOWED`);
  let response;
  try {
    response = await fetchImpl(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000), headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch { fail(`${prefix}_NETWORK_ERROR`); }
  const length = Number(response.headers?.get?.('content-length') ?? 0);
  if (Number.isFinite(length) && length > 64 * 1024) fail(`${prefix}_RESPONSE_TOO_LARGE`);
  const raw = await response.text();
  if (Buffer.byteLength(raw) > 64 * 1024) fail(`${prefix}_RESPONSE_TOO_LARGE`);
  let payload = {};
  if (raw) { try { payload = JSON.parse(raw); } catch { fail(`${prefix}_RESPONSE_INVALID`); } }
  if (!response.ok) fail(`${prefix}_HTTP_${response.status}`);
  return payload;
}

export async function sendGmailNotification({ accessToken, scope, recipient, subject, text, fetchImpl = fetch }) {
  const to = validateEmail(recipient);
  if (typeof scope !== 'string' || !scope.split(/\s+/).some(x => x === 'https://www.googleapis.com/auth/gmail.send' || x === 'https://mail.google.com/')) fail('GMAIL_SEND_SCOPE_REQUIRED');
  if (!accessToken) fail('GMAIL_ACCESS_TOKEN_MISSING');
  const safeSubject = safeText(subject, 180).replace(/[\r\n]/g, ' ');
  const body = safeText(text, 8000);
  const mime = [
    `To: ${to}`, `Subject: ${safeSubject}`, 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(body, 'utf8').toString('base64'),
  ].join('\r\n');
  const result = await postJson('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    accessToken, fetchImpl, allowedHosts: EMAIL_HOSTS, prefix: 'GMAIL_SEND', body: { raw: Buffer.from(mime, 'utf8').toString('base64url') },
  });
  return { providerMessageId: typeof result.id === 'string' ? result.id : null };
}

export async function sendMicrosoftGraphNotification({ accessToken, scope, recipient, subject, text, fetchImpl = fetch }) {
  const to = validateEmail(recipient);
  if (typeof scope !== 'string' || !scope.split(/\s+/).some(x => x === 'Mail.Send' || x === 'https://graph.microsoft.com/Mail.Send')) fail('GRAPH_SEND_SCOPE_REQUIRED');
  if (!accessToken) fail('GRAPH_ACCESS_TOKEN_MISSING');
  const result = await postJson('https://graph.microsoft.com/v1.0/me/sendMail', {
    accessToken, fetchImpl, allowedHosts: EMAIL_HOSTS, prefix: 'GRAPH_SEND',
    body: { message: { subject: safeText(subject, 180).replace(/[\r\n]/g, ' '), body: { contentType: 'Text', content: safeText(text, 8000) }, toRecipients: [{ emailAddress: { address: to } }] }, saveToSentItems: false },
  });
  return { providerMessageId: typeof result.id === 'string' ? result.id : null };
}

export async function sendMetaWhatsAppTemplate({ accessToken, phoneNumberId, graphVersion = 'v27.0', recipient, templateName, templateLanguage = 'en', parameters, fetchImpl = fetch }) {
  const to = validatePhone(recipient);
  if (!/^\d{5,30}$/.test(String(phoneNumberId ?? ''))) fail('META_PHONE_NUMBER_ID_INVALID');
  if (!/^v\d+\.\d+$/.test(graphVersion)) fail('META_GRAPH_VERSION_INVALID');
  if (typeof templateName !== 'string' || !/^[a-z0-9_]{1,128}$/.test(templateName)) fail('META_TEMPLATE_NAME_INVALID');
  if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(templateLanguage)) fail('META_TEMPLATE_LANGUAGE_INVALID');
  if (!Array.isArray(parameters) || parameters.length > 10) fail('META_TEMPLATE_PARAMETERS_INVALID');
  const safeParameters = parameters.map(value => ({ type: 'text', text: safeText(value, 1024) }));
  const result = await postJson(`https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}/messages`, {
    accessToken, fetchImpl, allowedHosts: META_HOSTS, prefix: 'META_SEND',
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template', template: { name: templateName, language: { code: templateLanguage }, components: [{ type: 'body', parameters: safeParameters }] } },
  });
  return { providerMessageId: typeof result.messages?.[0]?.id === 'string' ? result.messages[0].id : null };
}
