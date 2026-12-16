import { NextRequest, NextResponse } from 'next/server';
import { getJwtSecret } from '../../../utils/auth';
import { getClientInfo } from '../../../utils/api-logger';
import { checkIpLockout, recordFailedAttempt } from '../../../utils/ip-lockout';
import {
  getOidcConfig, discoverOidc, exchangeCode, verifyIdToken, resolveIdentity, verifyOidcPayload, signOidcPayload,
  safeEqual, ssoReturnUrl, randomToken, appReturnUrl,
  OIDC_FLOW_COOKIE, OIDC_HANDOFF_COOKIE, OIDC_COOKIE_PATH, OIDC_HANDOFF_TTL,
} from '../../../utils/oidc';

interface FlowState { state: string; nonce: string; verifier: string; slug: string; appChallenge?: string }

// GET /api/auth/oidc/callback — the IdP's redirect target. Verifies state, swaps the
// code (with the PKCE verifier) for an ID token, verifies it, and hands the verified
// identity to the login page through a short-lived httpOnly cookie. Whether a
// caretaker is linked is decided at the exchange step, never revealed here.
export async function GET(req: NextRequest) {
  const cfg = getOidcConfig();
  if (!cfg) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

  const { ip } = getClientInfo(req);
  const secret = getJwtSecret();
  const flow = verifyOidcPayload<FlowState>('flow', req.cookies.get(OIDC_FLOW_COOKIE)?.value, secret);
  const done = (url: string) => {
    const res = NextResponse.redirect(url, 302);
    res.cookies.set(OIDC_FLOW_COOKIE, '', { httpOnly: true, secure: cfg.secureCookie, sameSite: 'lax', path: OIDC_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  try {
    const back = (result: 'ok' | 'error' | 'locked') => done(ssoReturnUrl(cfg.appUrl, flow?.slug, result));
    if ((await checkIpLockout(ip)).locked) return flow?.appChallenge ? done(appReturnUrl({ error: 'locked' })) : back('locked');

    const params = req.nextUrl.searchParams;
    const code = params.get('code');
    if (!flow || !safeEqual(params.get('state'), flow.state) || params.get('error') || !code) {
      throw new Error(`OIDC callback rejected: ${params.get('error') || 'bad or missing state'}`);
    }

    const discovery = await discoverOidc(cfg);
    const { idToken, accessToken } = await exchangeCode(cfg, discovery, code, flow.verifier);
    const claims = await verifyIdToken(cfg, discovery, idToken, flow.nonce);
    const identity = await resolveIdentity(cfg, discovery, claims, accessToken);
    if (!identity) throw new Error(`OIDC callback: claim '${cfg.claim}' missing from ID token and userinfo`);

    if (flow.appChallenge) {
      const code = signOidcPayload('appcode', { identity, slug: flow.slug, jti: randomToken(), challenge: flow.appChallenge }, OIDC_HANDOFF_TTL, secret);
      return done(appReturnUrl({ code }));
    }
    const res = back('ok');
    res.cookies.set(OIDC_HANDOFF_COOKIE, signOidcPayload('handoff', { identity, slug: flow.slug, jti: randomToken() }, OIDC_HANDOFF_TTL, secret), {
      httpOnly: true,
      secure: cfg.secureCookie,
      sameSite: 'lax',
      path: OIDC_COOKIE_PATH,
      maxAge: OIDC_HANDOFF_TTL,
    });
    return res;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    await recordFailedAttempt(ip);
    return done(flow?.appChallenge ? appReturnUrl({ error: 'error' }) : ssoReturnUrl(cfg.appUrl, flow?.slug, 'error'));
  }
}
