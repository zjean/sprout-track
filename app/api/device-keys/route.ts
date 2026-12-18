import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '../db';
import { ApiResponse } from '../types';
import { withAuthContext, AuthResult } from '../utils/auth';
import { checkWritePermission } from '../utils/writeProtection';

// Fork-only: lets any caretaker mint a read+write API key for their own device's widget.
// The admin-only POST /api/api-keys stays untouched.

// The widget is re-minted at the next app login, so a lost phone's key dies on its own.
const KEY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type DeviceKeyData = {
  key: string;
  caretakerName: string | null;
  babies: { id: string; firstName: string }[];
};

const fail = (error: string, status: number) =>
  NextResponse.json<ApiResponse<null>>({ success: false, error }, { status });

async function handlePost(req: NextRequest, authContext: AuthResult) {
  const writeCheck = checkWritePermission(authContext);
  if (!writeCheck.allowed) return writeCheck.response!;

  try {
    // Same family resolution as api-keys/route.ts getFamilyId
    let familyId = authContext.familyId || null;
    if (!familyId && authContext.isSysAdmin) {
      familyId = new URL(req.url).searchParams.get('familyId');
    }
    if (!familyId) return fail('No family context', 403);

    const body = await req.json().catch(() => ({}));
    const deviceName = typeof body?.deviceName === 'string' ? body.deviceName.trim() : '';
    if (deviceName.length < 1 || deviceName.length > 40) {
      return fail('deviceName must be 1-40 characters', 400);
    }

    const caretaker = authContext.caretakerId
      ? await prisma.caretaker.findFirst({
          where: { id: authContext.caretakerId, familyId },
          select: { name: true },
        })
      : null;
    const caretakerName = caretaker?.name ?? null;
    const name = `Widget · ${caretakerName ?? 'Account'} · ${deviceName}`;

    const fullKey = `st_live_${crypto.randomBytes(16).toString('hex')}`;
    const keyPrefix = fullKey.substring(0, 16);
    const keyHash = crypto.createHash('sha256').update(fullKey).digest('hex');

    // Re-login on the same device replaces its previous key
    await prisma.$transaction([
      prisma.apiKey.updateMany({
        where: { familyId, name, revoked: false },
        data: { revoked: true },
      }),
      prisma.apiKey.create({
        data: {
          name,
          keyPrefix,
          keyHash,
          familyId,
          babyId: null,
          scopes: JSON.stringify(['read', 'write']),
          expiresAt: new Date(Date.now() + KEY_TTL_MS),
        },
      }),
    ]);

    const babies = await prisma.baby.findMany({
      where: { familyId, inactive: false },
      orderBy: { birthDate: 'desc' },
      select: { id: true, firstName: true },
    });

    return NextResponse.json<ApiResponse<DeviceKeyData>>({
      success: true,
      data: { key: fullKey, caretakerName, babies },
    });
  } catch (error) {
    console.error('Error creating device key:', error);
    return fail('Failed to create device key', 500);
  }
}

export const POST = withAuthContext(handlePost);
