import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import jwt from 'jsonwebtoken';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { validateSlug } from './slug-validation';

// Generic OpenID Connect login for caretakers (issue #150). Off unless OIDC_ISSUER
// is set. Pure helpers and the IdP calls live here (no DB access) so they can be
// tested; the routes under app/api/auth/oidc/ wire them to the DB and lockout.

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
  claim: string;
  buttonLabel: string | null;
  appUrl: string;
  redirectUri: string;
  secureCookie: boolean;
}

export const OIDC_FLOW_COOKIE = 'oidc_flow';
export const OIDC_HANDOFF_COOKIE = 'oidc_handoff';
export const OIDC_COOKIE_PATH = '/api/auth/oidc';
export const OIDC_FLOW_TTL = 600; // seconds the user has to finish at the IdP
export const OIDC_HANDOFF_TTL = 60; // seconds between callback and the client's exchange POST

const stripSlash = (s: string) => s.replace(/\/+$/, '');

function httpUrl(value: string | undefined): string | null {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? stripSlash(url.toString()) : null;
  } catch {
    return null;
  }
}

export function getOidcConfig(env: Record<string, string | undefined> = process.env): OidcConfig | null {
  if (!env.OIDC_ISSUER?.trim()) return null;
  const issuer = httpUrl(env.OIDC_ISSUER);
  const appUrl = httpUrl(env.APP_URL);
  const clientId = env.OIDC_CLIENT_ID?.trim();
  const clientSecret = env.OIDC_CLIENT_SECRET;
  const claim = env.OIDC_CLAIM?.trim() || 'preferred_username';
  if (!issuer || !appUrl || !clientId || !clientSecret || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(claim)) {
    console.error('OIDC_ISSUER is set but OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, APP_URL or OIDC_CLAIM is missing or invalid; SSO login is disabled.');
    return null;
  }
  return {
    issuer,
    clientId,
    clientSecret,
    claim,
    buttonLabel: env.OIDC_BUTTON_LABEL?.trim() || null,
    appUrl,
    redirectUri: `${appUrl}/api/auth/oidc/callback`,
    secureCookie: appUrl.startsWith('https:') || env.COOKIE_SECURE === 'true',
  };
}

// Identities are compared case-insensitively: stored and matched in this form.
export function normalizeOidcIdentity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return v && v.length <= 255 ? v : null;
}

export const randomToken = () => randomBytes(32).toString('base64url');

export function createPkcePair() {
  const verifier = randomToken();
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

// Short-lived HS256 tokens for our own cookies. The '-oidc' secret suffix and the
// per-kind audience keep them from being confused with session or refresh tokens.
type OidcTokenKind = 'flow' | 'handoff' | 'appcode';

export function signOidcPayload(kind: OidcTokenKind, payload: object, ttlSeconds: number, secret: string): string {
  return jwt.sign(payload, `${secret}-oidc`, { algorithm: 'HS256', audience: `sprout-oidc-${kind}`, expiresIn: ttlSeconds });
}

export function verifyOidcPayload<T>(kind: OidcTokenKind, token: string | undefined, secret: string): T | null {
  if (!token) return null;
  try {
    return jwt.verify(token, `${secret}-oidc`, { algorithms: ['HS256'], audience: `sprout-oidc-${kind}` }) as T;
  } catch {
    return null;
  }
}

export function extractIdentity(claims: Record<string, unknown>, claim: string): string | null {
  if (claim === 'email' && claims.email_verified === false) return null;
  return normalizeOidcIdentity(claims[claim]);
}

export function buildAuthorizeUrl(
  authorizationEndpoint: string,
  cfg: OidcConfig,
  p: { state: string; nonce: string; challenge: string },
): string {
  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('scope', 'openid profile email');
  url.searchParams.set('state', p.state);
  url.searchParams.set('nonce', p.nonce);
  url.searchParams.set('code_challenge', p.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export type SsoResult = 'ok' | 'error' | 'locked';

// Back to the family login page; the outcome rides in the fragment (never sent to
// a server). No credential is ever put in this URL.
export function ssoReturnUrl(appUrl: string, slug: string | undefined | null, result: SsoResult): string {
  const path = slug && validateSlug(slug).isValid ? `/${slug}` : '/';
  return `${appUrl}${path}#sso=${result}`;
}

// Native app (RFC 8252): the shell opens the flow in the system browser with its own
// PKCE challenge, and gets a single-use code back on its custom scheme. Only the
// holder of the matching verifier can exchange it.
export const APP_RETURN_URL = 'sprouttrack://sso';

export const isPkceChallenge = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export function pkceMatches(verifier: unknown, challenge: string): boolean {
  return typeof verifier === 'string' && safeEqual(createHash('sha256').update(verifier).digest('base64url'), challenge);
}

export function appReturnUrl(result: { code: string } | { error: 'error' | 'locked' }): string {
  const url = new URL(APP_RETURN_URL);
  if ('code' in result) url.searchParams.set('code', result.code);
  else url.searchParams.set('error', result.error);
  return url.toString();
}

// ---- IdP calls ------------------------------------------------------------

export interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
}

const discoveryCache = new Map<string, { doc: OidcDiscovery; until: number }>();
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const TIMEOUT = 10_000;
// Asymmetric algorithms only: never 'none', never HS* (would be keyed by the client secret).
const ID_TOKEN_ALGS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'];

export async function discoverOidc(cfg: OidcConfig): Promise<OidcDiscovery> {
  const cached = discoveryCache.get(cfg.issuer);
  if (cached && cached.until > Date.now()) return cached.doc;
  const res = await fetch(`${cfg.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`OIDC discovery failed: ${res.status}`);
  const doc = (await res.json()) as OidcDiscovery;
  // OIDC Discovery §4.3: the document's issuer must be the one we asked.
  if (stripSlash(String(doc.issuer)) !== cfg.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new Error('OIDC discovery document is invalid or for a different issuer');
  }
  discoveryCache.set(cfg.issuer, { doc, until: Date.now() + 3600_000 });
  return doc;
}

export async function exchangeCode(cfg: OidcConfig, d: OidcDiscovery, code: string, verifier: string) {
  // client_secret_basic: RFC 6749 §2.3.1 form-encodes id and secret before base64.
  const basic = Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString('base64');
  const res = await fetch(d.token_endpoint, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, code_verifier: verifier }).toString(),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw new Error(`OIDC token request failed: ${res.status}`);
  const body = await res.json();
  if (typeof body.id_token !== 'string') throw new Error('OIDC token response has no id_token');
  return { idToken: body.id_token as string, accessToken: typeof body.access_token === 'string' ? body.access_token : null };
}

export async function verifyIdToken(cfg: OidcConfig, d: OidcDiscovery, idToken: string, nonce: string): Promise<JWTPayload> {
  let jwks = jwksCache.get(d.jwks_uri);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(d.jwks_uri), { timeoutDuration: TIMEOUT });
    jwksCache.set(d.jwks_uri, jwks);
  }
  // Signature (JWKS), iss, aud, exp/nbf are checked by jose.
  const { payload } = await jwtVerify(idToken, jwks, { issuer: d.issuer, audience: cfg.clientId, algorithms: ID_TOKEN_ALGS });
  if (!safeEqual(payload.nonce, nonce)) throw new Error('ID token nonce mismatch');
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('ID token has no sub');
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== cfg.clientId) throw new Error('ID token azp mismatch');
  return payload;
}

// The configured claim from the ID token, else from userinfo (Authelia only puts
// profile/email claims in the ID token when a claims policy asks for it).
export async function resolveIdentity(cfg: OidcConfig, d: OidcDiscovery, claims: JWTPayload, accessToken: string | null): Promise<string | null> {
  const fromToken = extractIdentity(claims, cfg.claim);
  if (fromToken || !accessToken || !d.userinfo_endpoint) return fromToken;
  const res = await fetch(d.userinfo_endpoint, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) return null;
  const info = await res.json().catch(() => null);
  // OIDC Core §5.3.2: userinfo sub must match the ID token's sub.
  if (!info || info.sub !== claims.sub) return null;
  return extractIdentity(info, cfg.claim);
}
