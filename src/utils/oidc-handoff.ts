// The OIDC callback returns to the family login page with its outcome in the URL
// fragment (#sso=ok|error|locked). The fragment carries no credential: the session
// is handed over through an httpOnly cookie the page exchanges by POST.
export type SsoResult = 'ok' | 'error' | 'locked';

export function readSsoResult(hash: string): SsoResult | null {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('sso');
  return value === 'ok' || value === 'error' || value === 'locked' ? value : null;
}
