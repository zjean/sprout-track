import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { ApiResponse } from '../types';
import { getAccessTokenLife, createRefreshToken, setRefreshTokenCookie, getJwtSecret } from './auth';

// The one place a caretaker session (access JWT + refresh cookie) is minted, shared
// by the PIN login (/api/auth) and the OIDC login (/api/auth/oidc/exchange) so both
// produce exactly the same token.

export type CaretakerAuthType = 'CARETAKER' | 'SYSTEM';

export interface SessionCaretaker {
  id: string;
  name: string;
  type: string | null;
  role?: string | null;
  familyId: string | null;
  family?: { slug: string } | null;
}

export interface SessionAccount {
  betaparticipant: boolean;
  trialEnds: Date | null;
  planExpires: Date | null;
  planType: string | null;
}

// Settings.authType, else auto-detected from the number of regular caretakers.
export function resolveCaretakerAuthType(settingsAuthType: string | null | undefined, caretakerCount: number): string {
  return settingsAuthType || (caretakerCount > 1 ? 'CARETAKER' : 'SYSTEM');
}

export function buildCaretakerTokenClaims(caretaker: SessionCaretaker, authType: string, account?: SessionAccount | null) {
  const claims: Record<string, unknown> = {
    id: caretaker.id,
    name: caretaker.name,
    type: caretaker.type,
    role: caretaker.role || 'USER',
    familyId: caretaker.familyId,
    familySlug: caretaker.family?.slug,
    authType,
    isAccountAuth: false,
  };
  // Subscription data for family context checking (SAAS mode)
  if (account) {
    claims.betaparticipant = account.betaparticipant;
    claims.trialEnds = account.trialEnds?.toISOString();
    claims.planExpires = account.planExpires?.toISOString();
    claims.planType = account.planType;
  }
  return claims;
}

export function issueCaretakerSession(caretaker: SessionCaretaker, authType: string, account?: SessionAccount | null) {
  const token = jwt.sign(buildCaretakerTokenClaims(caretaker, authType, account), getJwtSecret(), { expiresIn: `${getAccessTokenLife()}s` });

  const response = NextResponse.json<ApiResponse<{
    id: string;
    name: string;
    type: string | null;
    role: string;
    token: string;
    familyId: string | null;
    familySlug: string | null;
  }>>({
    success: true,
    data: {
      id: caretaker.id,
      name: caretaker.name,
      type: caretaker.type,
      role: caretaker.role || 'USER',
      token,
      familyId: caretaker.familyId,
      familySlug: caretaker.family?.slug || null,
    },
  });

  setRefreshTokenCookie(response, createRefreshToken({
    userId: caretaker.id,
    authType: authType as CaretakerAuthType,
    familyId: caretaker.familyId,
    accountId: null,
  }));
  return response;
}
