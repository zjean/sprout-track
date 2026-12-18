import { NextResponse } from 'next/server';
import { hookError } from './response';

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 5000;
const MAX_KEY_LENGTH = 128;

type Snapshot = { status: number; body: unknown; headers: [string, string][] } | null;

// ponytail: in-memory, lost on restart and per-process; move to a table if the server ever runs >1 instance
const cache = new Map<string, { expires: number; snapshot: Promise<Snapshot> }>();

export function resetIdempotencyCache() {
  cache.clear();
}

function replay(s: NonNullable<Snapshot>) {
  const res = NextResponse.json(s.body, { status: s.status, headers: s.headers });
  res.headers.set('Idempotent-Replayed', 'true');
  return res;
}

export async function withIdempotency(
  keyId: string,
  idempotencyKey: string | null,
  run: () => Promise<NextResponse>
): Promise<NextResponse> {
  if (idempotencyKey === null || idempotencyKey.trim() === '') return run();
  if (idempotencyKey.length > MAX_KEY_LENGTH) {
    return hookError('INVALID_IDEMPOTENCY_KEY', `Idempotency-Key must be at most ${MAX_KEY_LENGTH} characters`, 400);
  }

  const k = `${keyId}:${idempotencyKey}`;
  const hit = cache.get(k);
  if (hit && hit.expires > Date.now()) {
    const snap = await hit.snapshot.catch(() => null);
    return snap ? replay(snap) : withIdempotency(keyId, idempotencyKey, run);
  }

  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  let res!: NextResponse;
  const snapshot = run().then(
    async (r) => {
      res = r;
      if (r.status < 200 || r.status >= 300) {
        cache.delete(k);
        return null;
      }
      return { status: r.status, body: await r.clone().json(), headers: [...r.headers.entries()] };
    },
    (e) => {
      cache.delete(k);
      throw e;
    }
  );
  cache.set(k, { expires: Date.now() + TTL_MS, snapshot });
  await snapshot;
  return res;
}
