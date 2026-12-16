import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { getJwtSecret } from '../../../utils/auth';
import { getClientInfo } from '../../../utils/api-logger';
import { checkIpLockout } from '../../../utils/ip-lockout';
import { validateSlug } from '../../../utils/slug-validation';
import {
  getOidcConfig, discoverOidc, buildAuthorizeUrl, createPkcePair, randomToken, signOidcPayload, ssoReturnUrl,
  OIDC_FLOW_COOKIE, OIDC_COOKIE_PATH, OIDC_FLOW_TTL,
} from '../../../utils/oidc';

// GET /api/auth/oidc/start?family=<slug> — begins the authorization code flow
// (PKCE S256 + state + nonce) for the family whose login page the user is on.
export async function GET(req: NextRequest) {
  const cfg = getOidcConfig();
  if (!cfg) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

  const slug = req.nextUrl.searchParams.get('family') || '';
  const fail = (result: 'error' | 'locked') => NextResponse.redirect(ssoReturnUrl(cfg.appUrl, slug, result), 302);

  try {
    if ((await checkIpLockout(getClientInfo(req).ip)).locked) return fail('locked');
    if (!validateSlug(slug).isValid) return fail('error');
    const family = await prisma.family.findFirst({ where: { slug, isActive: true }, select: { id: true } });
    if (!family) return fail('error');

    const discovery = await discoverOidc(cfg);
    const state = randomToken();
    const nonce = randomToken();
    const { verifier, challenge } = createPkcePair();

    const res = NextResponse.redirect(buildAuthorizeUrl(discovery.authorization_endpoint, cfg, { state, nonce, challenge }), 302);
    res.cookies.set(OIDC_FLOW_COOKIE, signOidcPayload('flow', { state, nonce, verifier, slug }, OIDC_FLOW_TTL, getJwtSecret()), {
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
