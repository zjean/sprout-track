import { describe, expect, it } from 'vitest';
import { createHash } from 'crypto';
import {
  getOidcConfig,
  normalizeOidcIdentity,
  createPkcePair,
  signOidcPayload,
  verifyOidcPayload,
  extractIdentity,
  buildAuthorizeUrl,
  ssoReturnUrl,
} from '../app/api/utils/oidc';
import { readSsoResult } from '../src/utils/oidc-handoff';

const env = (over: Record<string, string | undefined> = {}) => ({
  OIDC_ISSUER: 'https://auth.example.com',
  OIDC_CLIENT_ID: 'sprout',
  OIDC_CLIENT_SECRET: 'shh',
  APP_URL: 'https://baby.example.com',
  ...over,
});

describe('getOidcConfig', () => {
  it('is off when OIDC_ISSUER is unset or blank', () => {
    expect(getOidcConfig({})).toBeNull();
    expect(getOidcConfig(env({ OIDC_ISSUER: '  ' }))).toBeNull();
  });

  it('is off when a required value is missing', () => {
    expect(getOidcConfig(env({ OIDC_CLIENT_ID: '' }))).toBeNull();
    expect(getOidcConfig(env({ OIDC_CLIENT_SECRET: undefined }))).toBeNull();
    expect(getOidcConfig(env({ APP_URL: undefined }))).toBeNull();
    expect(getOidcConfig(env({ APP_URL: 'javascript:alert(1)' }))).toBeNull();
    expect(getOidcConfig(env({ OIDC_ISSUER: 'not a url' }))).toBeNull();
  });

  it('derives the redirect URI from APP_URL, never from a request', () => {
    const cfg = getOidcConfig(env({ APP_URL: 'https://baby.example.com/' }))!;
    expect(cfg.appUrl).toBe('https://baby.example.com');
    expect(cfg.redirectUri).toBe('https://baby.example.com/api/auth/oidc/callback');
    expect(cfg.issuer).toBe('https://auth.example.com');
  });

  it('defaults the claim to preferred_username and rejects odd claim names', () => {
    expect(getOidcConfig(env())!.claim).toBe('preferred_username');
    expect(getOidcConfig(env({ OIDC_CLAIM: 'email' }))!.claim).toBe('email');
    expect(getOidcConfig(env({ OIDC_CLAIM: 'a b' }))).toBeNull();
  });

  it('uses a Secure cookie on https or COOKIE_SECURE=true only', () => {
    expect(getOidcConfig(env())!.secureCookie).toBe(true);
    expect(getOidcConfig(env({ APP_URL: 'http://localhost:3000' }))!.secureCookie).toBe(false);
    expect(getOidcConfig(env({ APP_URL: 'http://localhost:3000', COOKIE_SECURE: 'true' }))!.secureCookie).toBe(true);
  });

  it('passes the button label through, null when unset', () => {
    expect(getOidcConfig(env())!.buttonLabel).toBeNull();
    expect(getOidcConfig(env({ OIDC_BUTTON_LABEL: 'Sign in with Authelia' }))!.buttonLabel).toBe('Sign in with Authelia');
  });
});

describe('normalizeOidcIdentity', () => {
  it('trims and lowercases', () => {
    expect(normalizeOidcIdentity('  Jan.Wiebe ')).toBe('jan.wiebe');
  });
  it('returns null for blank, non-string and oversized values', () => {
    expect(normalizeOidcIdentity('')).toBeNull();
    expect(normalizeOidcIdentity('   ')).toBeNull();
    expect(normalizeOidcIdentity(null)).toBeNull();
    expect(normalizeOidcIdentity(42)).toBeNull();
    expect(normalizeOidcIdentity('x'.repeat(256))).toBeNull();
  });
});

describe('createPkcePair', () => {
  it('produces an S256 challenge of a high-entropy verifier', () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(createPkcePair().verifier).not.toBe(verifier);
  });
});

describe('signOidcPayload / verifyOidcPayload', () => {
  const secret = 'test-secret';
  it('round-trips a payload of the same kind', () => {
    const t = signOidcPayload('flow', { state: 's' }, 60, secret);
    expect(verifyOidcPayload<{ state: string }>('flow', t, secret)?.state).toBe('s');
  });
  it('rejects the other kind, a different secret, an expired or tampered token, and alg none', () => {
    const t = signOidcPayload('flow', { state: 's' }, 60, secret);
    expect(verifyOidcPayload('handoff', t, secret)).toBeNull();
    expect(verifyOidcPayload('flow', t, 'other')).toBeNull();
    expect(verifyOidcPayload('flow', signOidcPayload('flow', {}, -1, secret), secret)).toBeNull();
    expect(verifyOidcPayload('flow', t.slice(0, -2) + 'xx', secret)).toBeNull();
    const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' +
      Buffer.from(JSON.stringify({ state: 's', aud: 'sprout-oidc-flow' })).toString('base64url') + '.';
    expect(verifyOidcPayload('flow', none, secret)).toBeNull();
    expect(verifyOidcPayload('flow', undefined, secret)).toBeNull();
  });
  it('is not accepted as a session token (different secret from JWT_SECRET)', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const t = signOidcPayload('handoff', { identity: 'x' }, 60, secret);
    expect(() => jwt.verify(t, secret)).toThrow();
  });
});

describe('extractIdentity', () => {
  it('reads and normalizes the configured claim', () => {
    expect(extractIdentity({ preferred_username: 'Jan' }, 'preferred_username')).toBe('jan');
    expect(extractIdentity({ sub: 'x' }, 'preferred_username')).toBeNull();
  });
  it('refuses an email that the IdP marks unverified', () => {
    expect(extractIdentity({ email: 'a@b.c', email_verified: false }, 'email')).toBeNull();
    expect(extractIdentity({ email: 'A@b.c', email_verified: true }, 'email')).toBe('a@b.c');
  });
});

describe('buildAuthorizeUrl', () => {
  it('requests the code flow with PKCE S256, state and nonce', () => {
    const cfg = getOidcConfig(env())!;
    const url = new URL(buildAuthorizeUrl('https://auth.example.com/api/oidc/authorization?x=1', cfg, {
      state: 'st', nonce: 'no', challenge: 'ch',
    }));
    expect(url.origin + url.pathname).toBe('https://auth.example.com/api/oidc/authorization');
    const p = url.searchParams;
    expect(p.get('x')).toBe('1');
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe('sprout');
    expect(p.get('redirect_uri')).toBe('https://baby.example.com/api/auth/oidc/callback');
    expect(p.get('scope')).toBe('openid profile email');
    expect(p.get('state')).toBe('st');
    expect(p.get('nonce')).toBe('no');
    expect(p.get('code_challenge')).toBe('ch');
    expect(p.get('code_challenge_method')).toBe('S256');
  });
});

describe('ssoReturnUrl', () => {
  it('returns to the family page with the result in the fragment', () => {
    expect(ssoReturnUrl('https://baby.example.com', 'happy-otter', 'ok')).toBe('https://baby.example.com/happy-otter#sso=ok');
  });
  it('falls back to the root for an unsafe slug', () => {
    expect(ssoReturnUrl('https://baby.example.com', '//evil.com', 'error')).toBe('https://baby.example.com/#sso=error');
    expect(ssoReturnUrl('https://baby.example.com', undefined, 'error')).toBe('https://baby.example.com/#sso=error');
  });
});

describe('readSsoResult', () => {
  it('reads known results and ignores anything else', () => {
    expect(readSsoResult('#sso=ok')).toBe('ok');
    expect(readSsoResult('#sso=error')).toBe('error');
    expect(readSsoResult('#sso=locked')).toBe('locked');
    expect(readSsoResult('#sso=pwned')).toBeNull();
    expect(readSsoResult('')).toBeNull();
    expect(readSsoResult('#other')).toBeNull();
  });
});
