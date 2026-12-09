import test from 'node:test';
import assert from 'node:assert/strict';
import { withRedisLock } from '../node_modules/.cache/signal-test-dist/redisLock.js';

class FakeRedis {
  values = new Map();

  async set(key, value, options = {}) {
    const current = this.values.get(key);
    if (current && current.expiresAt !== null && current.expiresAt <= Date.now()) {
      this.values.delete(key);
    }

    if (options.nx && this.values.has(key)) return '';

    this.values.set(key, {
      value,
      expiresAt: options.expiration instanceof Date ? options.expiration.getTime() : null
    });
    return 'OK';
  }

  async get(key) {
    const current = this.values.get(key);
    if (!current) return undefined;
    if (current.expiresAt !== null && current.expiresAt <= Date.now()) {
      this.values.delete(key);
      return undefined;
    }
    return current.value;
  }

  async del(...keys) {
    for (const key of keys) this.values.delete(key);
  }
}

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

test('Redis lock serializes simultaneous player-state mutations', async () => {
  const redis = new FakeRedis();
  await redis.set('counter', '0');

  await Promise.all(Array.from({ length: 12 }, () =>
    withRedisLock(redis, 'player-lock', async () => {
      const current = Number(await redis.get('counter'));
      await pause(2);
      await redis.set('counter', String(current + 1));
    }, { waitMs: 10_000, leaseMs: 30_000 })
  ));

  assert.equal(await redis.get('counter'), '12');
});

test('Redis lock does not delete a lease acquired by a different owner', async () => {
  const redis = new FakeRedis();

  await withRedisLock(redis, 'shared-lock', async () => {
    await redis.del('shared-lock');
    await redis.set('shared-lock', 'next-owner', {
      nx: true,
      expiration: new Date(Date.now() + 30_000)
    });
  }, { waitMs: 1_000, leaseMs: 30_000 });

  assert.equal(await redis.get('shared-lock'), 'next-owner');
});

test('Redis lock reports a bounded timeout when another owner holds the key', async () => {
  const redis = new FakeRedis();
  await redis.set('held-lock', 'existing-owner', {
    nx: true,
    expiration: new Date(Date.now() + 30_000)
  });

  await assert.rejects(
    withRedisLock(redis, 'held-lock', async () => {}, { waitMs: 20, leaseMs: 30_000 }),
    /busy updating shared state/
  );
});
