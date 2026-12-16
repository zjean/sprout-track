import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { normalizeFormulaBrand, showsFormulaBrand, uniqueFormulaBrands } from '@/src/utils/formulaBrand';

/** Formula brand on bottle feeds (#300): helpers and /api/feed-log persistence + family-scoped suggestions. */

const mocks = vi.hoisted(() => ({
  prisma: {
    baby: { findFirst: vi.fn() },
    feedLog: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
  },
  familyId: 'fam-1' as string | null,
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));
vi.mock('../app/api/utils/auth', () => ({
  withAuthContext: (handler: (req: NextRequest, ctx: unknown) => unknown) => (req: NextRequest) =>
    handler(req, { authenticated: true, familyId: mocks.familyId, caretakerId: 'ct-1' }),
}));
vi.mock('../app/api/utils/writeProtection', () => ({ checkWritePermission: () => ({ allowed: true }) }));
vi.mock('@/src/lib/notifications/activityHook', () => ({
  notifyActivityCreated: () => Promise.resolve(),
  resetTimerNotificationState: () => Promise.resolve(),
}));

import { GET, POST, PUT } from '../app/api/feed-log/route';

const request = (method: string, body?: unknown, query = '') =>
  new NextRequest(`http://localhost/api/feed-log${query}`, {
    method,
    ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
const echo = ({ data }: { data: Record<string, unknown> }) =>
  Promise.resolve({ id: 'log-1', time: new Date(), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...data });
const baseBody = { babyId: 'baby-1', time: '2026-12-01T12:00:00.000Z', type: 'BOTTLE', amount: 4, bottleType: 'Formula' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.familyId = 'fam-1';
  mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1', familyId: 'fam-1' });
  mocks.prisma.feedLog.create.mockImplementation(echo);
  mocks.prisma.feedLog.update.mockImplementation(echo);
  mocks.prisma.feedLog.findUnique.mockResolvedValue({ id: 'log-1', familyId: 'fam-1' });
});

describe('formula brand helpers', () => {
  it('shows the brand field only for bottle types that contain formula', () => {
    expect(['Formula', 'Formula/Breast', 'formula'].map(showsFormulaBrand)).toEqual([true, true, true]);
    expect(['Breast Milk', 'Milk', 'Other', '', null, undefined].map(showsFormulaBrand)).toEqual([false, false, false, false, false, false]);
  });

  it('normalizes to a trimmed brand or null', () => {
    expect(normalizeFormulaBrand('  Aptamil ')).toBe('Aptamil');
    expect([' ', '', null, undefined, 42].map(normalizeFormulaBrand)).toEqual([null, null, null, null, null]);
  });

  it('dedupes suggestions case-insensitively, drops blanks, and sorts', () => {
    expect(uniqueFormulaBrands(['Similac', ' aptamil', 'Aptamil', null, '  ', 'cow & gate'])).toEqual(['aptamil', 'cow & gate', 'Similac']);
    expect(uniqueFormulaBrands([])).toEqual([]);
  });
});

describe('/api/feed-log formulaBrand', () => {
  it('POST stores a trimmed brand, and null when blank or absent', async () => {
    await POST(request('POST', { ...baseBody, formulaBrand: '  Aptamil  ' }));
    await POST(request('POST', { ...baseBody, formulaBrand: '   ' }));
    await POST(request('POST', baseBody));
    expect(mocks.prisma.feedLog.create.mock.calls.map(c => c[0].data.formulaBrand)).toEqual(['Aptamil', null, null]);
  });

  it('PUT clears the brand with an empty string and leaves it alone when absent', async () => {
    await PUT(request('PUT', { formulaBrand: '' }, '?id=log-1'));
    await PUT(request('PUT', { notes: 'x' }, '?id=log-1'));
    expect(mocks.prisma.feedLog.update.mock.calls[0][0].data.formulaBrand).toBeNull();
    expect(mocks.prisma.feedLog.update.mock.calls[1][0].data).not.toHaveProperty('formulaBrand');
  });

  it('GET ?formulaBrands=true returns deduped brands scoped to the caller’s family', async () => {
    mocks.prisma.feedLog.findMany.mockResolvedValue([{ formulaBrand: 'Similac' }, { formulaBrand: 'similac ' }, { formulaBrand: 'Aptamil' }]);
    const res = await GET(request('GET', undefined, '?formulaBrands=true'));
    expect((await res.json()).data).toEqual(['Aptamil', 'Similac']);
    expect(mocks.prisma.feedLog.findMany.mock.calls[0][0].where).toMatchObject({ familyId: 'fam-1', deletedAt: null });
  });

  it('GET ?formulaBrands=true without a family returns nothing and does not query', async () => {
    mocks.familyId = null;
    const res = await GET(request('GET', undefined, '?formulaBrands=true'));
    expect((await res.json()).data).toEqual([]);
    expect(mocks.prisma.feedLog.findMany).not.toHaveBeenCalled();
  });
});
