import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  prisma: {
    apiKey: { updateMany: vi.fn(), create: vi.fn() },
    caretaker: { findFirst: vi.fn() },
    baby: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({
  withAuthContext: (handler: (req: Request, auth: unknown) => unknown) => (req: Request) =>
    handler(req, mocks.auth),
}));

import { POST } from '../app/api/device-keys/route';

const req = (body: unknown) =>
  new Request('http://localhost/api/device-keys', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as any;

beforeEach(() => {
  vi.clearAllMocks();
  Object.keys(mocks.auth).forEach((k) => delete mocks.auth[k]);
  Object.assign(mocks.auth, {
    authenticated: true,
    caretakerId: 'ct-1',
    caretakerRole: 'USER',
    familyId: 'fam-1',
  });
  mocks.prisma.caretaker.findFirst.mockResolvedValue({ name: 'Sam' });
  mocks.prisma.baby.findMany.mockResolvedValue([{ id: 'b1', firstName: 'Mia' }]);
  mocks.prisma.apiKey.updateMany.mockReturnValue('revoke-op');
  mocks.prisma.apiKey.create.mockReturnValue('create-op');
  mocks.prisma.$transaction.mockResolvedValue([{ count: 0 }, { id: 'k1' }]);
});

describe('POST /api/device-keys', () => {
  it('mints a read+write key named after caretaker and device, for a non-admin caretaker', async () => {
    const res = await POST(req({ deviceName: 'Pixel 9' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.key).toMatch(/^st_live_[0-9a-f]{32}$/);
    expect(body.data.caretakerName).toBe('Sam');
    expect(body.data.babies).toEqual([{ id: 'b1', firstName: 'Mia' }]);
    expect(mocks.prisma.baby.findMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', inactive: false },
      orderBy: { birthDate: 'desc' },
      select: { id: true, firstName: true },
    });
    expect(mocks.prisma.apiKey.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: 'Widget · Sam · Pixel 9',
          familyId: 'fam-1',
          scopes: '["read","write"]',
          babyId: null,
        }),
      })
    );
  });

  it('expires the minted key after 30 days', async () => {
    const before = Date.now();
    await POST(req({ deviceName: 'Pixel 9' }));
    const at = mocks.prisma.apiKey.create.mock.calls[0][0].data.expiresAt.getTime();
    const ms = 30 * 24 * 60 * 60 * 1000;
    expect(at).toBeGreaterThanOrEqual(before + ms);
    expect(at).toBeLessThanOrEqual(Date.now() + ms);
  });

  it('revokes earlier live keys with the same name before minting', async () => {
    await POST(req({ deviceName: 'Pixel 9' }));
    expect(mocks.prisma.apiKey.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', name: 'Widget · Sam · Pixel 9', revoked: false },
      data: { revoked: true },
    });
    expect(mocks.prisma.$transaction).toHaveBeenCalledWith(['revoke-op', 'create-op']);
  });

  it('uses "Account" in the key name and returns caretakerName null when the session has no caretaker', async () => {
    mocks.auth.caretakerId = null;
    const res = await POST(req({ deviceName: 'Pixel 9' }));
    const body = await res.json();
    expect(body.data.caretakerName).toBeNull();
    expect(mocks.prisma.caretaker.findFirst).not.toHaveBeenCalled();
    expect(mocks.prisma.apiKey.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ name: 'Widget · Account · Pixel 9' }) })
    );
  });

  it.each(['', '   ', 'x'.repeat(41), undefined, 5])('rejects deviceName %j with 400', async (deviceName) => {
    const res = await POST(req({ deviceName }));
    expect(res.status).toBe(400);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects read-only sessions via checkWritePermission', async () => {
    mocks.auth.isExpired = true;
    const res = await POST(req({ deviceName: 'Pixel 9' }));
    expect(res.status).toBe(403);
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns 403 without a family context', async () => {
    mocks.auth.familyId = null;
    const res = await POST(req({ deviceName: 'Pixel 9' }));
    expect(res.status).toBe(403);
  });
});
