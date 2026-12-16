import { NextResponse } from 'next/server';
import { ApiResponse } from '../../types';
import { getOidcConfig } from '../../utils/oidc';

// Public: tells the login page whether to show the SSO button, and its label.
export async function GET() {
  const cfg = getOidcConfig();
  return NextResponse.json<ApiResponse<{ enabled: boolean; label: string | null }>>({
    success: true,
    data: { enabled: !!cfg, label: cfg?.buttonLabel ?? null },
  });
}
