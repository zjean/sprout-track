import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// The caretaker API's handling of the admin-set SSO link (Caretaker.oidcSubject).

const mocks = vi.hoisted(() => ({
  prisma: {
    caretaker: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    familyMember: { create: vi.fn(), deleteMany: vi.fn() },
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({
  withAuthContext: (handler: any) => (req: NextRequest) =>
    handler(req, { authenticated: true, caretakerId: 'admin', caretakerRole: 'ADMIN', familyId: 'fam1' }),
}));

import { POST, PUT, DELETE } from '../app/api/caretaker/route';

const send = (method: 'POST' | 'PUT', body: object) =>
  (method === 'POST' ? POST : PUT)(new NextRequest('http://localhost/api/caretaker', {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));

const row = (over: object = {}) => ({
  id: 'c1', loginId: '12', name: 'Jan', securityPin: 'x', familyId: 'fam1',
  createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.caretaker.create.mockImplementation(async ({ data }: any) => row(data));
  mocks.prisma.caretaker.update.mockImplementation(async ({ data }: any) => row(data));
});

describe('caretaker oidcSubject', () => {
  it('stores the identity normalized on create', async () => {
    mocks.prisma.caretaker.findFirst.mockResolvedValue(null);
    const res = await send('POST', { loginId: '12', name: 'Jan', securityPin: '123456', oidcSubject: '  Jan ' });
    expect(res.status).toBe(200);
    expect(mocks.prisma.caretaker.create.mock.calls[0][0].data.oidcSubject).toBe('jan');
  });

  it('rejects an identity already linked to another caretaker in the family', async () => {
    mocks.prisma.caretaker.findFirst
      .mockResolvedValueOnce(row({ id: 'c1' })) // existing caretaker
      .mockResolvedValueOnce(row({ id: 'c2' })); // identity taken
    const res = await send('PUT', { id: 'c1', oidcSubject: 'JAN' });
    expect(res.status).toBe(400);
    expect(mocks.prisma.caretaker.findFirst.mock.calls[1][0].where).toEqual({ familyId: 'fam1', oidcSubject: 'jan', id: { not: 'c1' } });
    expect(mocks.prisma.caretaker.update).not.toHaveBeenCalled();
  });

  it('unlinks on a blank value', async () => {
    mocks.prisma.caretaker.findFirst.mockResolvedValueOnce(row());
    await send('PUT', { id: 'c1', oidcSubject: '  ' });
    expect(mocks.prisma.caretaker.update.mock.calls[0][0].data.oidcSubject).toBeNull();
  });

  it('leaves the link alone when the field is absent', async () => {
    mocks.prisma.caretaker.findFirst.mockResolvedValueOnce(row());
    await send('PUT', { id: 'c1', name: 'Jan W' });
    expect('oidcSubject' in mocks.prisma.caretaker.update.mock.calls[0][0].data).toBe(false);
  });

  it('never links the system caretaker', async () => {
    mocks.prisma.caretaker.findFirst.mockResolvedValueOnce(row({ loginId: '00' }));
    await send('PUT', { id: 'c1', oidcSubject: 'jan' });
    expect('oidcSubject' in mocks.prisma.caretaker.update.mock.calls[0][0].data).toBe(false);
  });

  it('frees the identity when the caretaker is deleted', async () => {
    mocks.prisma.caretaker.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(row({ oidcSubject: 'jan' }));
    await DELETE(new NextRequest('http://localhost/api/caretaker?id=c1', { method: 'DELETE' }));
    expect(mocks.prisma.caretaker.update.mock.calls[0][0].data).toMatchObject({ oidcSubject: null });
  });
});
