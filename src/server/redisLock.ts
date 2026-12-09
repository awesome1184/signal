export type RedisLockClient = {
  set(
    key: string,
    value: string,
    options?: { nx?: boolean; expiration?: Date }
  ): Promise<string>;
  get(key: string): Promise<string | undefined>;
  del(...keys: string[]): Promise<void>;
};

export type RedisLockOptions = {
  waitMs?: number;
  leaseMs?: number;
};

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

let lockSequence = 0;

/**
 * Runs a short critical section behind an atomic Redis SET NX lease.
 *
 * Devvit's TxClient.get() currently returns its transaction client rather than
 * the GET result, so reads inside WATCH transactions cannot safely be consumed.
 * This helper uses the supported ordinary GET/SET operations instead.
 */
export async function withRedisLock<T>(
  redis: RedisLockClient,
  lockKey: string,
  work: () => Promise<T>,
  options: RedisLockOptions = {}
): Promise<T> {
  const waitMs = options.waitMs ?? 8_000;
  const leaseMs = options.leaseMs ?? 30_000;
  const waitUntil = Date.now() + waitMs;
  const token = [
    Date.now().toString(36),
    (++lockSequence).toString(36),
    Math.random().toString(36).slice(2)
  ].join('-');

  let leaseExpiresAt = 0;
  let acquired = false;

  while (Date.now() <= waitUntil) {
    const expiresAt = Date.now() + leaseMs;
    const result = await redis.set(lockKey, token, {
      nx: true,
      expiration: new Date(expiresAt)
    });

    if (result === 'OK') {
      leaseExpiresAt = expiresAt;
      acquired = true;
      break;
    }

    const remaining = waitUntil - Date.now();
    if (remaining <= 0) break;
    await delay(Math.min(40, remaining));
  }

  if (!acquired) {
    throw new Error('SIGNAL is busy updating shared state. Please retry in a moment.');
  }

  try {
    return await work();
  } finally {
    // Never delete a lease that has nearly expired: another request may already
    // have acquired the key after its TTL elapsed. Expiration is the fallback.
    if (Date.now() < leaseExpiresAt - 1_000) {
      try {
        if ((await redis.get(lockKey)) === token) {
          await redis.del(lockKey);
        }
      } catch (error) {
        // The lease expires automatically if best-effort release fails.
        console.error('[SIGNAL] Redis lock release failed:', error);
      }
    }
  }
}
