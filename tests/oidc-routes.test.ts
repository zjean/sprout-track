import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';
import jwt from 'jsonwebtoken';
import { SignJWT, generateKeyPair, exportJWK, type JWK } from 'jose';

// End-to-end through the three OIDC routes with a fake IdP (discovery, JWKS,
// token and userinfo endpoints served from a stubbed fetch) and a mocked DB.

const mocks = vi.hoisted(() => {
  const store = new Map<string, any>();
  const k = (w: any) => `${w.kind_key.kind}:${w.kind_key.key}`;
  return {
    store,
    prisma: {
      family: { findFirst: vi.fn() },
      caretaker: { findFirst: vi.fn(), count: vi.fn() },
      settings: { findFirst: vi.fn() },
      securityEvent: {
        findUnique: vi.fn(async ({ where }: any) => store.get(k(where)) ?? null),
        upsert: vi.fn(async ({ where, create, update }: any) => {
          const cur = store.get(k(where));
          const row = cur ? { ...cur, count: cur.count + update.count.increment } : { ...create };
          store.set(k(where), row);
          return row;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = { ...store.get(k(where)), ...data };
          store.set(k(where), row);
          return row;
        }),
        create: vi.fn(async ({ data }: any) => {
          const key = `${data.kind}:${data.key}`;
          if (store.has(key)) throw Object.assign(new Error('Unique constraint'), { code: 'P2002' });
          store.set(key, data);
          return data;
        }),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
    },
  };
});

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../prisma/log-db', () => ({ default: { apiLog: { create: vi.fn(() => Promise.resolve()) } } }));

import { GET as configGET } from '../app/api/auth/oidc/route';
import { GET as startGET } from '../app/api/auth/oidc/start/route';
import { GET as callbackGET } from '../app/api/auth/oidc/callback/route';
import { POST as exchangePOST } from '../app/api/auth/oidc/exchange/route';
import { buildCaretakerTokenClaims } from '../app/api/utils/caretaker-session';

const ISSUER = 'https://auth.example.com';
const APP = 'https://baby.example.com';
const SLUG = 'happy-otter';
let privateKey: CryptoKey;
let publicJwk: JWK;
let lastTokenRequest: { headers: Headers; body: URLSearchParams } | null;
let userinfoBody: Record<string, unknown>;

const family = {
  id: 'fam1', slug: SLUG, isActive: true,
  account: { id: 'acc1', betaparticipant: false, trialEnds: null, planType: 'full', planExpires: new Date('2030-01-01') },
};
const caretaker = {
  id: 'ct1', loginId: '12', name: 'Jan', type: 'parent', role: 'ADMIN',
  familyId: 'fam1', inactive: false, deletedAt: null, family: { slug: SLUG },
};

beforeAll(async () => {
  const kp = await generateKeyPair('RS256');
  privateKey = kp.privateKey as CryptoKey;
  publicJwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
});

function stubIdp(idToken: () => Promise<string>) {
  vi.stubGlobal('fetch', vi.fn(async (input: any, init?: any) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } });
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/api/oidc/authorization`,
        token_endpoint: `${ISSUER}/api/oidc/token`,
        jwks_uri: `${ISSUER}/jwks.json`,
        userinfo_endpoint: `${ISSUER}/api/oidc/userinfo`,
      });
    }
    if (url === `${ISSUER}/jwks.json`) return json({ keys: [publicJwk] });
    if (url === `${ISSUER}/api/oidc/token`) {
      lastTokenRequest = { headers: new Headers(init.headers), body: new URLSearchParams(String(init.body)) };
      return json({ access_token: 'at', token_type: 'Bearer', id_token: await idToken() });
    }
    if (url === `${ISSUER}/api/oidc/userinfo`) return json(userinfoBody);
    throw new Error(`unexpected fetch ${url}`);
  }));
}

const idTokenWith = (claims: Record<string, unknown>, opts: { aud?: string; iss?: string; exp?: string } = {}) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? 'sprout')
    .setSubject('uuid-of-jan')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '5m')
    .sign(privateKey);

function cookieFrom(res: Response, name: string): { value: string; attrs: string } | null {
  for (const c of res.headers.getSetCookie()) {
    const [pair, ...rest] = c.split(';');
    const [n, ...v] = pair.split('=');
    if (n.trim() === name) return { value: v.join('='), attrs: rest.join(';').toLowerCase() };
  }
  return null;
}

async function startFlow() {
  const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}`));
  const location = new URL(res.headers.get('location')!);
  const flow = cookieFrom(res, 'oidc_flow')!;
  return { res, location, flow };
}

function callback(query: string, flowCookie?: string) {
  return callbackGET(new NextRequest(`${APP}/api/auth/oidc/callback?${query}`, {
    headers: flowCookie ? { cookie: `oidc_flow=${flowCookie}` } : {},
  }));
}

async function fullCallback(claims: (nonce: string) => Record<string, unknown>, opts = {}) {
  const { location, flow } = await startFlow();
  const nonce = location.searchParams.get('nonce')!;
  stubIdp(() => idTokenWith(claims(nonce), opts));
  return callback(`code=abc&state=${location.searchParams.get('state')}`, flow.value);
}

const exchange = (handoff?: string) =>
  exchangePOST(new NextRequest(`${APP}/api/auth/oidc/exchange`, {
    method: 'POST',
    headers: handoff ? { cookie: `oidc_handoff=${handoff}` } : {},
  }));

const failedAttempts = () => mocks.store.get('ip_lockout:unknown')?.count ?? 0;

beforeEach(() => {
  mocks.store.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  lastTokenRequest = null;
  userinfoBody = {};
  process.env.JWT_SECRET = 'test-secret';
  process.env.OIDC_ISSUER = ISSUER;
  process.env.OIDC_CLIENT_ID = 'sprout';
  process.env.OIDC_CLIENT_SECRET = 'shh';
  process.env.APP_URL = APP;
  delete process.env.OIDC_CLAIM;
  delete process.env.OIDC_BUTTON_LABEL;
  stubIdp(() => Promise.reject(new Error('no token')));
  mocks.prisma.family.findFirst.mockResolvedValue(family);
  mocks.prisma.caretaker.findFirst.mockResolvedValue(caretaker);
  mocks.prisma.caretaker.count.mockResolvedValue(2);
  mocks.prisma.settings.findFirst.mockResolvedValue({ id: 's1', authType: 'CARETAKER' });
});

describe('GET /api/auth/oidc', () => {
  it('reports disabled when OIDC_ISSUER is unset', async () => {
    delete process.env.OIDC_ISSUER;
    expect((await (await configGET()).json()).data).toEqual({ enabled: false, label: null });
  });
  it('reports enabled with the configured label', async () => {
    process.env.OIDC_BUTTON_LABEL = 'Authelia';
    expect((await (await configGET()).json()).data).toEqual({ enabled: true, label: 'Authelia' });
  });
});

describe('GET /api/auth/oidc/start', () => {
  it('404s when OIDC is off', async () => {
    delete process.env.OIDC_ISSUER;
    const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}`));
    expect(res.status).toBe(404);
  });

  it('redirects to the IdP with PKCE, state and nonce, and pins them in an httpOnly cookie', async () => {
    const { res, location, flow } = await startFlow();
    expect(res.status).toBe(302);
    expect(location.origin + location.pathname).toBe(`${ISSUER}/api/oidc/authorization`);
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('redirect_uri')).toBe(`${APP}/api/auth/oidc/callback`);
    expect(flow.attrs).toContain('httponly');
    expect(flow.attrs).toContain('samesite=lax');
    expect(flow.attrs).toContain('secure');
    expect(flow.attrs).toContain('path=/api/auth/oidc');
  });

  it('does not reveal an unknown family, it just fails back to the login page', async () => {
    mocks.prisma.family.findFirst.mockResolvedValue(null);
    const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}`));
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=error`);
  });

  it('refuses while the IP is locked out', async () => {
    mocks.store.set('ip_lockout:unknown', { kind: 'ip_lockout', key: 'unknown', count: 0, locked: true, expiresAt: new Date(Date.now() + 60000) });
    const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}`));
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=locked`);
  });
});

describe('GET /api/auth/oidc/callback', () => {
  it('verifies the ID token and hands off via an httpOnly cookie, never the URL', async () => {
    const res = await fullCallback((nonce) => ({ nonce, preferred_username: 'Jan' }));
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=ok`);
    const handoff = cookieFrom(res, 'oidc_handoff')!;
    expect(handoff.attrs).toContain('httponly');
    expect(res.headers.get('location')).not.toContain(handoff.value);
    expect(cookieFrom(res, 'oidc_flow')!.attrs).toContain('max-age=0');

    // Confidential client with client_secret_basic + the PKCE verifier
    expect(lastTokenRequest!.headers.get('authorization')).toBe(`Basic ${Buffer.from('sprout:shh').toString('base64')}`);
    expect(lastTokenRequest!.body.get('grant_type')).toBe('authorization_code');
    expect(lastTokenRequest!.body.get('redirect_uri')).toBe(`${APP}/api/auth/oidc/callback`);
    expect(lastTokenRequest!.body.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43,}$/);
  });

  it('sends a verifier matching the challenge it advertised', async () => {
    const { location, flow } = await startFlow();
    stubIdp(() => idTokenWith({ nonce: location.searchParams.get('nonce'), preferred_username: 'jan' }));
    await callback(`code=abc&state=${location.searchParams.get('state')}`, flow.value);
    const verifier = lastTokenRequest!.body.get('code_verifier')!;
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(location.searchParams.get('code_challenge'));
  });

  it('falls back to userinfo when the claim is not in the ID token (Authelia default)', async () => {
    userinfoBody = { sub: 'uuid-of-jan', preferred_username: 'jan' };
    const res = await fullCallback((nonce) => ({ nonce }));
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=ok`);
  });

  it('rejects userinfo for a different subject', async () => {
    userinfoBody = { sub: 'someone-else', preferred_username: 'jan' };
    const res = await fullCallback((nonce) => ({ nonce }));
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=error`);
  });

  const bad: Array<[string, () => Promise<Response>]> = [
    ['a state mismatch', async () => {
      const { location, flow } = await startFlow();
      stubIdp(() => idTokenWith({ nonce: location.searchParams.get('nonce'), preferred_username: 'jan' }));
      return callback('code=abc&state=forged', flow.value);
    }],
    ['a missing flow cookie', async () => {
      const { location } = await startFlow();
      return callback(`code=abc&state=${location.searchParams.get('state')}`);
    }],
    ['a nonce mismatch', () => fullCallback(() => ({ nonce: 'wrong', preferred_username: 'jan' }))],
    ['a wrong audience', () => fullCallback((nonce) => ({ nonce, preferred_username: 'jan' }), { aud: 'other-client' })],
    ['a wrong issuer', () => fullCallback((nonce) => ({ nonce, preferred_username: 'jan' }), { iss: 'https://evil.example.com' })],
    ['an expired ID token', () => fullCallback((nonce) => ({ nonce, preferred_username: 'jan' }), { exp: '-1m' })],
    ['an IdP error response', async () => {
      const { location, flow } = await startFlow();
      return callback(`error=access_denied&state=${location.searchParams.get('state')}`, flow.value);
    }],
  ];
  for (const [name, run] of bad) {
    it(`fails closed on ${name} and counts a failed attempt`, async () => {
      const res = await run();
      // Without the flow cookie the family is unknown, so it falls back to the root.
      expect(res.headers.get('location')).toBe(name === 'a missing flow cookie' ? `${APP}/#sso=error` : `${APP}/${SLUG}#sso=error`);
      expect(cookieFrom(res, 'oidc_handoff')).toBeNull();
      expect(failedAttempts()).toBe(1);
    });
  }

  it('rejects an unsigned (alg none) ID token', async () => {
    const { location, flow } = await startFlow();
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${enc({ alg: 'none' })}.${enc({
      iss: ISSUER, aud: 'sprout', sub: 'x', nonce: location.searchParams.get('nonce'),
      preferred_username: 'jan', exp: Math.floor(Date.now() / 1000) + 300, iat: Math.floor(Date.now() / 1000),
    })}.`;
    stubIdp(async () => none);
    const res = await callback(`code=abc&state=${location.searchParams.get('state')}`, flow.value);
    expect(res.headers.get('location')).toBe(`${APP}/${SLUG}#sso=error`);
  });
});

describe('POST /api/auth/oidc/exchange', () => {
  async function handoffCookie() {
    const res = await fullCallback((nonce) => ({ nonce, preferred_username: 'Jan' }));
    return cookieFrom(res, 'oidc_handoff')!.value;
  }

  it('issues exactly the session the PIN login issues, once', async () => {
    const handoff = await handoffCookie();
    const res = await exchange(handoff);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.data).toMatchObject({ id: 'ct1', name: 'Jan', role: 'ADMIN', familyId: 'fam1', familySlug: SLUG });

    const claims = jwt.verify(body.data.token, 'test-secret') as Record<string, unknown>;
    const { iat: _iat, exp: _exp, ...rest } = claims;
    expect(rest).toEqual(JSON.parse(JSON.stringify(buildCaretakerTokenClaims(caretaker, 'CARETAKER', family.account))));
    expect(cookieFrom(res, 'refreshToken')).not.toBeNull();
    expect(cookieFrom(res, 'oidc_handoff')!.attrs).toContain('max-age=0');

    // Only active, non-deleted, non-system caretakers of this family, matched on the normalized identity
    expect(mocks.prisma.caretaker.findFirst.mock.calls[0][0].where).toMatchObject({
      familyId: 'fam1', oidcSubject: 'jan', inactive: false, deletedAt: null, loginId: { not: '00' },
    });

    const replay = await exchange(handoff);
    expect(replay.status).toBe(401);
  });

  it('401s without a handoff cookie', async () => {
    expect((await exchange()).status).toBe(401);
    expect(failedAttempts()).toBe(1);
  });

  it('401s and counts a failed attempt when no caretaker is linked', async () => {
    const handoff = await handoffCookie();
    mocks.prisma.caretaker.findFirst.mockResolvedValue(null);
    const res = await exchange(handoff);
    expect(res.status).toBe(401);
    expect(failedAttempts()).toBe(1);
  });

  it('401s when the family has been deactivated since the callback', async () => {
    const handoff = await handoffCookie();
    mocks.prisma.family.findFirst.mockResolvedValue(null);
    expect((await exchange(handoff)).status).toBe(401);
  });

  it('refuses a forged handoff signed with the session secret', async () => {
    const forged = jwt.sign({ identity: 'jan', familySlug: SLUG, jti: 'x', aud: 'sprout-oidc-handoff' }, 'test-secret');
    expect((await exchange(forged)).status).toBe(401);
  });
});

// Native app (RFC 8252): the shell runs the flow in the system browser and gets a
// single-use code back on its custom scheme, bound to its own PKCE verifier.
describe('native app flow', () => {
  const appVerifier = 'v'.repeat(43);
  const appChallenge = createHash('sha256').update(appVerifier).digest('base64url');

  async function appCallback(claims: (nonce: string) => Record<string, unknown>) {
    const start = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}&app=${appChallenge}`));
    const location = new URL(start.headers.get('location')!);
    const flow = cookieFrom(start, 'oidc_flow')!;
    stubIdp(() => idTokenWith(claims(location.searchParams.get('nonce')!)));
    return callback(`code=abc&state=${location.searchParams.get('state')}`, flow.value);
  }
  const appCode = async () => {
    const res = await appCallback((nonce) => ({ nonce, preferred_username: 'Jan' }));
    const loc = new URL(res.headers.get('location')!);
    expect(loc.protocol + loc.host + loc.pathname).toBe('sprouttrack:sso');
    expect(cookieFrom(res, 'oidc_handoff')).toBeNull();
    return loc.searchParams.get('code')!;
  };
  const appExchange = (body: unknown) =>
    exchangePOST(new NextRequest(`${APP}/api/auth/oidc/exchange`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));

  it('returns a code on the app scheme that exchanges once, with the matching verifier', async () => {
    const code = await appCode();
    const res = await appExchange({ code, verifier: appVerifier });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: 'ct1', familySlug: SLUG });
    expect((await appExchange({ code, verifier: appVerifier })).status).toBe(401);
  });

  it('refuses the code with a wrong verifier (an intercepted code is useless)', async () => {
    const code = await appCode();
    expect((await appExchange({ code, verifier: 'w'.repeat(43) })).status).toBe(401);
    expect(failedAttempts()).toBe(1);
  });

  it('refuses a browser handoff cookie presented as an app code', async () => {
    const res = await fullCallback((nonce) => ({ nonce, preferred_username: 'Jan' }));
    const handoff = cookieFrom(res, 'oidc_handoff')!.value;
    expect((await appExchange({ code: handoff, verifier: appVerifier })).status).toBe(401);
  });

  it('reports failures on the app scheme', async () => {
    mocks.prisma.family.findFirst.mockResolvedValue(null);
    const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}&app=${appChallenge}`));
    expect(res.headers.get('location')).toBe('sprouttrack://sso?error=error');
  });

  it('rejects a malformed app challenge', async () => {
    const res = await startGET(new NextRequest(`${APP}/api/auth/oidc/start?family=${SLUG}&app=short`));
    expect(res.headers.get('location')).toBe('sprouttrack://sso?error=error');
  });
});
