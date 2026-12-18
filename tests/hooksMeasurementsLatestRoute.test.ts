import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    apiKey: { findUnique: vi.fn(), update: vi.fn() },
    baby: { findFirst: vi.fn(), findUnique: vi.fn() },
    measurement: { findFirst: vi.fn() },
  },
}));

vi.mock('../app/api/db', () => ({ default: mocks.prisma }));

import { NextRequest } from 'next/server';
import { GET } from '../app/api/hooks/v1/babies/[babyId]/measurements/latest/route';

const routeContext = { params: Promise.resolve({ babyId: 'baby-1' }) };

function getRequest() {
  return new NextRequest('http://localhost/api/hooks/v1/babies/baby-1/measurements/latest', {
    headers: { authorization: 'Bearer st_live_test' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.apiKey.findUnique.mockResolvedValue({
    id: `key-${crypto.randomUUID()}`, familyId: 'family-1', babyId: null,
    scopes: JSON.stringify(['read']), revoked: false, expiresAt: null,
  });
  mocks.prisma.apiKey.update.mockResolvedValue({});
  mocks.prisma.baby.findFirst.mockResolvedValue({ id: 'baby-1', familyId: 'family-1' });
  mocks.prisma.measurement.findFirst.mockResolvedValue(null);
});

describe('hooks measurements/latest route', () => {
  it('adds a full ISO time next to the date for each measurement', async () => {
    const date = new Date('2026-12-18T03:12:00.000Z');
    mocks.prisma.measurement.findFirst.mockImplementation(async ({ where }: any) =>
      where.type === 'TEMPERATURE' ? { value: 37.1, unit: 'C', date } : null
    );

    const payload = await (await GET(getRequest() as any, routeContext)).json();

    expect(payload.data.measurements.TEMPERATURE.time).toBe('2026-12-18T03:12:00.000Z');
    expect(payload.data.measurements.TEMPERATURE.date).toBe('2026-12-18');
    expect(payload.data.measurements.WEIGHT).toBeNull();
  });
});
