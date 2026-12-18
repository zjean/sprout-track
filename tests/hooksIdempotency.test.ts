import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { withIdempotency, resetIdempotencyCache } from '../app/api/hooks/v1/idempotency';

const ok = () => vi.fn(async () => NextResponse.json({ success: true, data: { id: 'd1' } }));

beforeEach(() => resetIdempotencyCache());
afterEach(() => vi.useRealTimers());

describe('withIdempotency', () => {
  it('just runs when there is no key', async () => {
    const run = ok();
    await withIdempotency('k1', null, run);
    await withIdempotency('k1', null, run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('runs once for two calls with the same key and replays the body', async () => {
    const run = ok();
    const a = await withIdempotency('k1', 'abc', run);
    const b = await withIdempotency('k1', 'abc', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await b.json()).toEqual(await a.json());
    expect(b.headers.get('Idempotent-Replayed')).toBe('true');
    expect(a.headers.get('Idempotent-Replayed')).toBeNull();
  });

  it('shares one run between concurrent duplicates', async () => {
    const run = ok();
    const [a, b] = await Promise.all([withIdempotency('k1', 'abc', run), withIdempotency('k1', 'abc', run)]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await b.json()).toEqual(await a.json());
  });

  it('scopes keys per API key', async () => {
    const run = ok();
    await withIdempotency('k1', 'abc', run);
    await withIdempotency('k2', 'abc', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not cache failures', async () => {
    const run = vi.fn()
      .mockResolvedValueOnce(NextResponse.json({ success: false }, { status: 500 }))
      .mockResolvedValueOnce(NextResponse.json({ success: true }));
    expect((await withIdempotency('k1', 'abc', run)).status).toBe(500);
    expect((await withIdempotency('k1', 'abc', run)).status).toBe(200);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('does not cache a thrown run', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(NextResponse.json({ success: true }));
    await expect(withIdempotency('k1', 'abc', run)).rejects.toThrow('boom');
    expect((await withIdempotency('k1', 'abc', run)).status).toBe(200);
  });

  it('treats an empty key as absent', async () => {
    const run = ok();
    await withIdempotency('k1', '  ', run);
    await withIdempotency('k1', '  ', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('after a failed first run, waiters elect one new owner and the result is cached', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = vi.fn()
      .mockImplementationOnce(async () => { await gate; return NextResponse.json({ success: false }, { status: 500 }); })
      .mockImplementation(async () => NextResponse.json({ success: true }));
    const calls = [1, 2, 3].map(() => withIdempotency('k1', 'abc', run));
    release();
    const results = await Promise.all(calls);
    expect(results.map((r) => r.status)).toEqual([500, 200, 200]);
    expect(run).toHaveBeenCalledTimes(2);
    await withIdempotency('k1', 'abc', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects keys longer than 128 chars', async () => {
    const run = ok();
    const res = await withIdempotency('k1', 'x'.repeat(129), run);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('INVALID_IDEMPOTENCY_KEY');
    expect(run).not.toHaveBeenCalled();
  });

  it('expires after 24h', async () => {
    vi.useFakeTimers();
    const run = ok();
    await withIdempotency('k1', 'abc', run);
    vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
    await withIdempotency('k1', 'abc', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('evicts the oldest entry beyond 5000', async () => {
    const run = ok();
    for (let i = 0; i <= 5000; i++) await withIdempotency('k1', `key-${i}`, run);
    run.mockClear();
    await withIdempotency('k1', 'key-0', run);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
