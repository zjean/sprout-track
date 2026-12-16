import { NextRequest, NextResponse } from 'next/server';
import prisma from '../../../db';
import { ApiResponse } from '../../../types';
import { getJwtSecret } from '../../../utils/auth';
import { getClientInfo } from '../../../utils/api-logger';
import { checkIpLockout, recordFailedAttempt, resetFailedAttempts } from '../../../utils/ip-lockout';
import { issueCaretakerSession, resolveCaretakerAuthType } from '../../../utils/caretaker-session';
import { getOidcConfig, verifyOidcPayload, pkceMatches, OIDC_HANDOFF_COOKIE, OIDC_COOKIE_PATH, OIDC_HANDOFF_TTL } from '../../../utils/oidc';

interface Handoff { identity: string; slug: string; jti: string }
interface AppCode extends Handoff { challenge: string }

const HANDOFF_KIND = 'oidc_handoff';

// POST /api/auth/oidc/exchange — swaps the single-use handoff cookie set by the
// callback (browser), or the native shell's `{ code, verifier }` body, for the same
// session the PIN login issues, if an active caretaker of that family is linked to
// the identity.
export async function POST(req: NextRequest) {
  const cfg = getOidcConfig();
  if (!cfg) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

  const { ip } = getClientInfo(req);
  const reject = async (status: number, error: string) => {
    if (status === 401) await recordFailedAttempt(ip);
    const res = NextResponse.json<ApiResponse<null>>({ success: false, error }, { status });
    res.cookies.set(OIDC_HANDOFF_COOKIE, '', { httpOnly: true, secure: cfg.secureCookie, sameSite: 'lax', path: OIDC_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  try {
    const { locked, remainingTime } = await checkIpLockout(ip);
    if (locked) {
      return reject(429, `You have been locked out due to too many failed attempts. Please try again in ${Math.ceil(remainingTime / 60000)} minutes.`);
    }

    const body = req.headers.get('content-type')?.includes('application/json') ? await req.json().catch(() => null) : null;
    let handoff: Handoff | null;
    if (body?.code) {
      const app = verifyOidcPayload<AppCode>('appcode', String(body.code), getJwtSecret());
      handoff = app && pkceMatches(body.verifier, app.challenge) ? app : null;
    } else {
      handoff = verifyOidcPayload<Handoff>('handoff', req.cookies.get(OIDC_HANDOFF_COOKIE)?.value, getJwtSecret());
    }
    if (!handoff?.jti || !handoff.identity || !handoff.slug) return reject(401, 'Single sign-on failed');

    // Single use: the unique (kind, key) index makes a replayed handoff fail here.
    const now = new Date();
    await prisma.securityEvent.deleteMany({ where: { kind: HANDOFF_KIND, expiresAt: { lte: now } } }).catch(() => {});
    try {
      await prisma.securityEvent.create({
        data: { kind: HANDOFF_KIND, key: handoff.jti, expiresAt: new Date(now.getTime() + OIDC_HANDOFF_TTL * 1000) },
      });
    } catch {
      return reject(401, 'Single sign-on failed');
    }

    const family = await prisma.family.findFirst({
      where: { slug: handoff.slug, isActive: true },
      include: { account: { select: { id: true, betaparticipant: true, trialEnds: true, planType: true, planExpires: true } } },
    });
    const caretaker = family && await prisma.caretaker.findFirst({
      where: {
        familyId: family.id,
        oidcSubject: handoff.identity,
        inactive: false,
        deletedAt: null,
        loginId: { not: '00' }, // never the system caretaker
      },
      include: { family: true },
    });
    const settings = family && await prisma.settings.findFirst({ where: { familyId: family.id } });
    if (!family || !caretaker || !settings) return reject(401, 'Single sign-on failed');

    const caretakerCount = await prisma.caretaker.count({
      where: { deletedAt: null, loginId: { not: '00' }, familyId: family.id },
    });

    await resetFailedAttempts(ip);
    const res = issueCaretakerSession(caretaker, resolveCaretakerAuthType(settings.authType, caretakerCount), family.account);
    res.cookies.set(OIDC_HANDOFF_COOKIE, '', { httpOnly: true, secure: cfg.secureCookie, sameSite: 'lax', path: OIDC_COOKIE_PATH, maxAge: 0 });
    return res;
  } catch (error) {
    console.error('OIDC exchange failed:', error);
    return reject(500, 'Single sign-on failed');
  }
}
