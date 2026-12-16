import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { getJwtSecret } from '../../../utils/auth';
import { getClientInfo } from '../../../utils/api-logger';
import { checkIpLockout } from '../../../utils/ip-lockout';
import { validateSlug } from '../../../utils/slug-validation';
import {
  getOidcConfig, discoverOidc, buildAuthorizeUrl, createPkcePair, randomToken, signOidcPayload, ssoReturnUrl,
  appReturnUrl, isPkceChallenge,
  OIDC_FLOW_COOKIE, OIDC_COOKIE_PATH, OIDC_FLOW_TTL,
} from '../../../utils/oidc';

// GET /api/auth/oidc/start?family=<slug>[&app=<S256 challenge>] — begins the
// authorization code flow (PKCE S256 + state + nonce) for the family whose login
// page the user is on. `app` is the native shell's own PKCE challenge: the flow
// then ends on its custom scheme instead of the login page.
export async function GET(req: NextRequest) {
  const cfg = getOidcConfig();
  if (!cfg) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

  const slug = req.nextUrl.searchParams.get('family') || '';
  const appChallenge = req.nextUrl.searchParams.get('app');
  const fail = (result: 'error' | 'locked') =>
    NextResponse.redirect(appChallenge !== null ? appReturnUrl({ error: result }) : ssoReturnUrl(cfg.appUrl, slug, result), 302);

  try {
    if ((await checkIpLockout(getClientInfo(req).ip)).locked) return fail('locked');
    if (!validateSlug(slug).isValid) return fail('error');
    if (appChallenge !== null && !isPkceChallenge(appChallenge)) return fail('error');
    const family = await prisma.family.findFirst({ where: { slug, isActive: true }, select: { id: true } });
    if (!family) return fail('error');

    const discovery = await discoverOidc(cfg);
    const state = randomToken();
    const nonce = randomToken();
    const { verifier, challenge } = createPkcePair();

    const res = NextResponse.redirect(buildAuthorizeUrl(discovery.authorization_endpoint, cfg, { state, nonce, challenge }), 302);
    res.cookies.set(OIDC_FLOW_COOKIE, signOidcPayload('flow', { state, nonce, verifier, slug, ...(appChallenge !== null && { appChallenge }) }, OIDC_FLOW_TTL, getJwtSecret()), {
      httpOnly: true,
      secure: cfg.secureCookie,
      sameSite: 'lax', // must survive the top-level redirect back from the IdP
      path: OIDC_COOKIE_PATH,
      maxAge: OIDC_FLOW_TTL,
    });
    return res;
  } catch (error) {
    console.error('OIDC start failed:', error);
    return fail('error');
  }
}
