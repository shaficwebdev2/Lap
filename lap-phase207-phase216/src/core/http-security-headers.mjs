/**
 * Baseline browser security headers for HTML and static application assets.
 * Transport security is enforced by the HTTPS edge (Render); this function
 * deliberately does not trust forwarded-proto headers supplied by clients.
 */
export function getStaticSecurityHeaders() {
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'x-permitted-cross-domain-policies': 'none',
    'x-download-options': 'noopen',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://*.supabase.co data:; connect-src 'self' https://*.supabase.co; frame-src https://*.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  };
}
