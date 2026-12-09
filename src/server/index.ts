import { Hono } from 'hono';
import { EntrypointHeight } from '@devvit/reddit';
import { serve } from '@hono/node-server';
import { createServer, getServerPort, context, redis, reddit } from '@devvit/web/server';
import { getNewYorkDateKey, getPromptById, MAX_SCORE, ROUND_SECONDS } from '../shared/game';
import { evaluateAnswer, normalizeAnswer } from '../shared/answerBank';
import { parsePlayerRun, type PlayerRun } from '../shared/playerRun';
import { getRotatedDailySelection, ROTATION_KEY } from './contentRotation';
import { withRedisLock } from './redisLock';

const app = new Hono();

app.onError((error, c) => {
  console.error(`[SIGNAL] ${c.req.method} ${c.req.path} failed:`, error);
  return c.json({
    ok: false,
    valid: false,
    message: error instanceof Error ? error.message : 'SIGNAL encountered an unknown server error.'
  }, 500);
});
const boardKey = (day: string) => 'signal:v1:board:' + day;
const resultsKey = (day: string) => 'signal:v1:results:' + day;
const namesKey = (day: string) => 'signal:v1:names:' + day;
const reportsKey = (day: string) => 'signal:v1:answer-reports:' + day;
const reportReviewsKey = (day: string) => 'signal:v1:answer-report-reviews:' + day;
const approvedAnswersKey = () => 'signal:v1:approved-answer-aliases';
const runKey = (day: string, userId: string) => 'signal:v1:run:' + day + ':' + userId;
const MAX_ATTEMPTS_PER_ROUND = 15;
const MIN_ATTEMPT_INTERVAL_MS = 350;
const RUN_RETENTION_SECONDS = 60 * 60 * 24 * 7;
const clampScore = (value: number) => Number.isFinite(value) ? Math.max(0, Math.min(MAX_SCORE, Math.floor(value))) : 0;
const displayName = (value: unknown) => {
  if (typeof value !== 'string') return 'Explorer';
  const clean = value.replace(/^u\//i, '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24);
  return clean || 'Explorer';
};
const isTestUser = (value: unknown) => displayName(value).toLowerCase() === 'shadow_fen';
const APPROVED_SCORE_TIERS: Record<number, string> = {
  10: 'BACKGROUND',
  15: 'FAMILIAR',
  30: 'UNCOMMON',
  60: 'RARE',
  85: 'DEEP CUT',
  100: 'SIGNAL FOUND'
};

function shiftDayKey(dayKey: string, daysBack: number): string {
  const date = new Date(dayKey + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() - daysBack);
  return date.toISOString().slice(0, 10);
}

type MutationPlan<T> = { write: false; value: T } | { write: true; run: PlayerRun; value: T };

function publicRun(run: PlayerRun | null) {
  if (!run) return null;
  return {
    dateKey: run.dateKey,
    phase: run.phase,
    index: run.index,
    entries: run.entries,
    deadline: run.deadline,
    attemptsRemaining: Math.max(0, MAX_ATTEMPTS_PER_ROUND - run.attempts)
  };
}

async function mutatePlayerRun<T>(
  day: string,
  userId: string,
  update: (current: PlayerRun | null) => MutationPlan<T>
): Promise<{ run: PlayerRun | null; value: T }> {
  const key = runKey(day, userId);
  const lockKey = 'signal:v1:run-lock:' + day + ':' + userId;

  return withRedisLock(redis, lockKey, async () => {
    const currentRaw = await redis.get(key);
    const current = parsePlayerRun(currentRaw ?? null);
    const plan = update(current);

    if (!plan.write) {
      return { run: current, value: plan.value };
    }

    await redis.set(key, JSON.stringify(plan.run), {
      expiration: new Date(Date.now() + RUN_RETENTION_SECONDS * 1000)
    });
    return { run: plan.run, value: plan.value };
  });
}

async function playerRank(day: string, userId: string): Promise<number | null> {
  const [count, rank] = await Promise.all([
    redis.zCard(boardKey(day)),
    redis.zRank(boardKey(day), userId)
  ]);
  return typeof rank === 'number' && rank >= 0 ? count - rank : null;
}

async function leaderboard(day: string) {
  const key = boardKey(day);
  const count = await redis.zCard(key);
  if (!count) return [];
  const rows = await redis.zRange(key, Math.max(0, count - 5), count - 1, { by: 'rank' });
  return Promise.all(rows.reverse().map(async (row) => ({
    name: (await redis.hGet(namesKey(day), row.member)) ?? 'Explorer',
    score: clampScore(row.score)
  })));
}

async function syncLeaderboardEntry(day: string, userId: string, username: string, score: number): Promise<void> {
  // Keep this idempotent so a retry can repair a result that was saved before a
  // transient Redis failure interrupted the name or sorted-set write.
  await Promise.all([
    redis.hSet(namesKey(day), { [userId]: username }),
    redis.zAdd(boardKey(day), { member: userId, score: clampScore(score) })
  ]);
}

async function storeCompletedResult(day: string, userId: string, username: string, run: PlayerRun) {
  const score = run.entries.reduce((sum, entry) => sum + entry.score, 0);
  const result = {
    dateKey: day,
    score,
    entries: run.entries,
    completedAt: run.completedAt ?? new Date().toISOString()
  };
  await redis.hSetNX(resultsKey(day), userId, JSON.stringify(result));

  // A prior completion always wins. Rebuild its leaderboard entry from the
  // stored result rather than trusting the caller's potentially stale run.
  const savedRaw = await redis.hGet(resultsKey(day), userId);
  if (!savedRaw) throw new Error('SIGNAL completed result was not available after saving.');
  const savedResult = JSON.parse(savedRaw) as { score?: unknown; [key: string]: unknown };
  const savedScore = typeof savedResult.score === 'number' ? savedResult.score : score;
  await syncLeaderboardEntry(day, userId, username, savedScore);
  return savedResult;
}

app.post('/api/inline-post-layout', async (c) => {
  const postId = context.postId;
  if (!postId) return c.json({ ok: false, message: 'This request is not attached to a Reddit post.' }, 400);

  try {
    const post = await reddit.getPostById(postId);
    const currentStyles = await post.getCustomPostStyles();
    if (currentStyles.height !== EntrypointHeight.TALL) {
      await post.setCustomPostStyles({
        height: EntrypointHeight.TALL,
        backgroundColorDark: '#06131CFF',
        backgroundColor: '#06131CFF'
      });
    }
    return c.json({ ok: true, height: EntrypointHeight.TALL });
  } catch (error) {
    console.error('[SIGNAL] Could not update inline post height:', error);
    return c.json({ ok: false, message: 'Could not update this post layout.' }, 500);
  }
});

app.get('/api/health', async (c) => {
  const userId = context.userId ?? null;
  const probeKey = 'signal:v1:health:' + Date.now() + ':' + Math.random().toString(36).slice(2);
  const lockKey = probeKey + ':lock';
  const token = 'health-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  let redisRead = false;
  let redisWrite = false;
  let redisLock = false;
  let rotationState: 'missing' | 'valid' | 'invalid-json' | 'invalid-shape' | 'read-failed' = 'missing';
  let rotationValueType = 'missing';

  try {
    await redis.set(probeKey, 'before', {
      expiration: new Date(Date.now() + 60_000)
    });
    redisWrite = true;

    const saved = await redis.get(probeKey);
    if (saved !== 'before') throw new Error('Redis read-back did not return the value just written.');
    redisRead = true;

    const acquired = await redis.set(lockKey, token, {
      nx: true,
      expiration: new Date(Date.now() + 60_000)
    });
    if (acquired !== 'OK') throw new Error('Redis SET NX did not acquire an empty lock key.');

    const duplicate = await redis.set(lockKey, 'second-owner', {
      nx: true,
      expiration: new Date(Date.now() + 60_000)
    });
    if (duplicate === 'OK') throw new Error('Redis SET NX allowed a second lock owner.');

    if ((await redis.get(lockKey)) !== token) {
      throw new Error('Redis lock did not preserve its owner token.');
    }
    redisLock = true;

    const rawRotation = await redis.get(ROTATION_KEY);
    rotationValueType = rawRotation === null || rawRotation === undefined ? 'missing' : typeof rawRotation;
    if (rawRotation === null || rawRotation === undefined || rawRotation === '') {
      rotationState = 'missing';
    } else if (typeof rawRotation !== 'string') {
      rotationState = 'invalid-shape';
    } else {
      try {
        const parsed = JSON.parse(rawRotation) as {
          version?: unknown; daily?: unknown; usedQuestionIds?: unknown; usedAnswerIds?: unknown
        };
        rotationState = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          && parsed.version === 1
          && parsed.daily !== null && typeof parsed.daily === 'object' && !Array.isArray(parsed.daily)
          && parsed.usedQuestionIds !== null && typeof parsed.usedQuestionIds === 'object' && !Array.isArray(parsed.usedQuestionIds)
          && parsed.usedAnswerIds !== null && typeof parsed.usedAnswerIds === 'object' && !Array.isArray(parsed.usedAnswerIds)
          ? 'valid'
          : 'invalid-shape';
      } catch {
        rotationState = 'invalid-json';
      }
    }

    if (rotationState === 'invalid-json' || rotationState === 'invalid-shape') {
      throw new Error('The shared daily rotation key is ' + rotationState + '.');
    }

    try { await redis.del(probeKey, lockKey); } catch (cleanupError) {
      console.error('[SIGNAL] Health probe cleanup failed:', cleanupError);
    }

    return c.json({
      ok: true,
      app: 'SIGNAL',
      server: true,
      redis: true,
      redisRead,
      redisWrite,
      redisLock,
      rotationState,
      rotationValueType,
      authenticated: Boolean(userId)
    });
  } catch (error) {
    console.error('[SIGNAL] Backend health check failed:', error);
    try { await redis.del(probeKey, lockKey); } catch { /* best-effort cleanup */ }

    if (rotationState === 'missing') {
      try {
        const raw = await redis.get(ROTATION_KEY);
        if (typeof raw === 'string') {
          rotationValueType = typeof raw;
          try { JSON.parse(raw); rotationState = 'valid'; }
          catch { rotationState = 'invalid-json'; }
        } else {
          rotationState = raw == null ? 'missing' : 'invalid-shape';
          rotationValueType = raw == null ? 'missing' : typeof raw;
        }
      } catch {
        rotationState = 'read-failed';
      }
    }

    return c.json({
      ok: false,
      app: 'SIGNAL',
      server: true,
      redis: false,
      redisRead,
      redisWrite,
      redisLock,
      rotationState,
      rotationValueType,
      authenticated: Boolean(userId),
      message: error instanceof Error ? error.message : 'Unknown Redis health check error.'
    }, 503);
  }
});

app.get('/api/bootstrap', async (c) => {
  const day = getNewYorkDateKey();
  const daily = await getRotatedDailySelection(day);
  const userId = context.userId ?? null;
  const username = displayName(await reddit.getCurrentUsername());
  const raw = userId ? await redis.hGet(resultsKey(day), userId) : null;
  let result = null;
  if (raw) {
    try { result = JSON.parse(raw); }
    catch (error) { console.error('SIGNAL saved result could not be parsed:', error); }
  }
  let run: PlayerRun | null = null;
  if (userId !== null) {
    run = parsePlayerRun((await redis.get(runKey(day, userId))) ?? null);
  }
  if (!result && run?.phase === 'complete' && userId) {
    result = await storeCompletedResult(day, userId, username, run);
  }
  if (result && userId && typeof result.score === 'number') {
    // Repair leaderboard/name writes if an earlier completion request failed
    // after persisting the result hash.
    await syncLeaderboardEntry(day, userId, username, result.score);
  }
  if (result) run = null;
  return c.json({
    ok: true,
    dateKey: day,
    username,
    playerCount: await redis.zCard(boardKey(day)),
    playerRank: userId ? await playerRank(day, userId) : null,
    leaderboard: await leaderboard(day),
    result,
    run: publicRun(run),
    prompts: daily.prompts,
    selectionMode: daily.mode
  });
});

app.post('/api/start', async (c) => {
  const userId = context.userId;
  if (!userId) return c.json({ ok: false, message: 'Sign in to start a daily scan.' }, 401);
  const day = getNewYorkDateKey();
  const username = displayName(await reddit.getCurrentUsername());
  const saved = await redis.hGet(resultsKey(day), userId);
  if (saved) {
    const result = JSON.parse(saved) as { score?: unknown; [key: string]: unknown };
    if (typeof result.score === 'number') await syncLeaderboardEntry(day, userId, username, result.score);
    return c.json({ ok: true, completed: true, result, playerRank: await playerRank(day, userId) });
  }

  const created = await mutatePlayerRun<'existing' | 'started'>(day, userId, (current) => {
    if (current) return { write: false, value: 'existing' as const };
    const now = Date.now();
    const run: PlayerRun = {
      version: 1,
      dateKey: day,
      phase: 'playing',
      index: 0,
      entries: [],
      deadline: now + ROUND_SECONDS * 1000,
      attempts: 0,
      lastAttemptAt: null,
      lastRejectedAnswer: ''
    };
    return { write: true, run, value: 'started' as const };
  });
  if (!created.run) return c.json({ ok: false, message: 'Could not create the daily run. Please retry.' }, 500);
  if (created.run.phase === 'complete') {
    const result = await storeCompletedResult(day, userId, username, created.run);
    return c.json({ ok: true, completed: true, result });
  }
  return c.json({ ok: true, run: publicRun(created.run), resumed: created.value === 'existing' });
});

app.post('/api/check-answer', async (c) => {
  const userId = context.userId;
  let body: { promptId?: string; answer?: string };
  try { body = await c.req.json(); }
  catch { return c.json({ ok: false, valid: false, message: 'Malformed answer request.' }, 400); }
  const promptId = typeof body.promptId === 'string' ? body.promptId : '';
  const answer = typeof body.answer === 'string' ? body.answer.trim() : '';
  if (!answer || answer.length > 80) {
    return c.json({ ok: false, valid: false, message: answer ? 'Answers must be 80 characters or fewer.' : 'Enter an answer first.' }, 400);
  }
  // Pin the date for the full request. A request that crosses New York
  // midnight must use the same day's prompt selection and player-run key.
  const day = getNewYorkDateKey();
  const daily = await getRotatedDailySelection(day);
  const selectedIndex = daily.prompts.findIndex((prompt) => prompt.id === promptId);
  if (selectedIndex < 0) return c.json({ ok: false, valid: false, message: 'That transmission is not part of today’s scan.' }, 400);
  const selected = daily.selections[selectedIndex];
  let match = evaluateAnswer(selected.questionId, answer);

  if (!userId) return c.json({ ok: false, valid: false, message: 'Sign in to submit a daily answer.' }, 401);

  // Admin-approved submissions join the source question's catalog. Archive
  // selections are rotation seeds only; every accepted catalog answer for the
  // source question remains valid in both regular and archive rounds.
  if (!match) {
    const normalized = normalizeAnswer(answer);
    const approvedRaw = normalized
      ? await redis.hGet(approvedAnswersKey(), selected.questionId + ':' + normalized)
      : null;
    if (approvedRaw) {
      try {
        const approved = JSON.parse(approvedRaw) as {
          id?: string; promptId?: string; normalizedAnswer?: string; score?: number; tier?: string; note?: string;
        };
        if (approved.promptId === selected.questionId
          && approved.normalizedAnswer === normalized
          && typeof approved.score === 'number'
          && Object.prototype.hasOwnProperty.call(APPROVED_SCORE_TIERS, approved.score)
          && typeof approved.tier === 'string') {
          match = {
            score: approved.score,
            tier: approved.tier,
            note: typeof approved.note === 'string' ? approved.note : 'Community-approved answer.'
          };
        }
      } catch (error) {
        console.error('SIGNAL approved answer alias could not be parsed:', error);
      }
    }
  }

  type CheckOutcome =
    | { kind: 'stale' }
    | { kind: 'expired' }
    | { kind: 'limit'; attemptsRemaining: number }
    | { kind: 'fast'; attemptsRemaining: number }
    | { kind: 'accepted'; result: { score: number; tier: string; note: string; matchedAnswer?: string } }
    | { kind: 'rejected'; attemptsRemaining: number };
  const outcome = await mutatePlayerRun<CheckOutcome>(day, userId, (current) => {
    if (!current || current.phase !== 'playing' || current.index !== selectedIndex
      || daily.prompts[current.index]?.id !== promptId) {
      return { write: false, value: { kind: 'stale' as const } };
    }
    const now = Date.now();
    if (current.deadline !== null && now >= current.deadline) {
      const timedOut: PlayerRun = {
        ...current,
        phase: 'reveal',
        deadline: null,
        attempts: 0,
        lastAttemptAt: null,
        lastRejectedAnswer: '',
        entries: [...current.entries, {
          promptId,
          answer: '',
          score: 0,
          tier: 'NO SIGNAL',
          note: 'The transmission window closed before an answer arrived.'
        }]
      };
      return { write: true, run: timedOut, value: { kind: 'expired' as const } };
    }
    if (current.attempts >= MAX_ATTEMPTS_PER_ROUND) {
      return { write: false, value: { kind: 'limit' as const, attemptsRemaining: 0 } };
    }
    if (current.lastAttemptAt !== null && now - current.lastAttemptAt < MIN_ATTEMPT_INTERVAL_MS) {
      return { write: false, value: { kind: 'fast' as const, attemptsRemaining: MAX_ATTEMPTS_PER_ROUND - current.attempts } };
    }
    if (match) {
      const accepted: PlayerRun = {
        ...current,
        phase: 'reveal',
        deadline: null,
        attempts: 0,
        lastAttemptAt: null,
        lastRejectedAnswer: '',
        entries: [...current.entries, {
          promptId,
          answer,
          score: match.score,
          tier: match.tier,
          note: match.note,
          ...(match.matchedAnswer ? { matchedAnswer: match.matchedAnswer } : {})
        }]
      };
      return { write: true, run: accepted, value: { kind: 'accepted' as const, result: match } };
    }
    const attempts = current.attempts + 1;
    const rejected: PlayerRun = {
      ...current,
      attempts,
      lastAttemptAt: now,
      lastRejectedAnswer: answer
    };
    return { write: true, run: rejected, value: { kind: 'rejected' as const, attemptsRemaining: MAX_ATTEMPTS_PER_ROUND - attempts } };
  });

  if (outcome.value.kind === 'accepted') {
    return c.json({ ok: true, valid: true, result: outcome.value.result, run: publicRun(outcome.run) });
  }
  if (outcome.value.kind === 'expired') {
    return c.json({ ok: true, valid: false, expired: true, run: publicRun(outcome.run), message: 'The window closed. This round has been recorded as silence.' });
  }
  if (outcome.value.kind === 'limit') {
    return c.json({
      ok: false,
      valid: false,
      message: 'You have used all 15 attempts for this transmission.',
      attemptsRemaining: 0,
      run: publicRun(outcome.run)
    }, 429);
  }
  if (outcome.value.kind === 'fast') {
    return c.json({
      ok: false,
      valid: false,
      message: 'Give the receiver a moment before trying again.',
      attemptsRemaining: outcome.value.attemptsRemaining,
      run: publicRun(outcome.run)
    }, 429);
  }
  if (outcome.value.kind === 'rejected') {
    return c.json({
      ok: true,
      valid: false,
      message: 'That answer is not in the catalog for this question.',
      attemptsRemaining: outcome.value.attemptsRemaining,
      run: publicRun(outcome.run)
    });
  }
  return c.json({ ok: false, valid: false, message: 'This transmission is no longer active. Refresh to sync your scan.' }, 409);
});

app.post('/api/skip', async (c) => {
  const userId = context.userId;
  if (!userId) return c.json({ ok: false, message: 'Sign in to continue the daily scan.' }, 401);
  let body: { promptId?: string; timeout?: boolean };
  try { body = await c.req.json(); }
  catch { return c.json({ ok: false, message: 'Malformed request.' }, 400); }
  const day = getNewYorkDateKey();
  const daily = await getRotatedDailySelection(day);
  const promptId = typeof body.promptId === 'string' ? body.promptId : '';
  const selectedIndex = daily.prompts.findIndex((prompt) => prompt.id === promptId);
  if (selectedIndex < 0) return c.json({ ok: false, message: 'Unknown transmission.' }, 400);

  const outcome = await mutatePlayerRun<'stale' | 'early' | 'ok'>(day, userId, (current) => {
    if (!current || current.phase !== 'playing' || current.index !== selectedIndex) {
      return { write: false, value: 'stale' as const };
    }
    const expired = current.deadline !== null && Date.now() >= current.deadline;
    if (body.timeout && !expired) return { write: false, value: 'early' as const };
    const run: PlayerRun = {
      ...current,
      phase: 'reveal',
      deadline: null,
      attempts: 0,
      lastAttemptAt: null,
      lastRejectedAnswer: '',
      entries: [...current.entries, {
        promptId,
        answer: '',
        score: 0,
        tier: 'NO SIGNAL',
        note: expired ? 'The transmission window closed before an answer arrived.' : 'You moved on without transmitting an answer.'
      }]
    };
    return { write: true, run, value: 'ok' as const };
  });
  if (outcome.value === 'early') return c.json({ ok: false, message: 'The transmission window is still open.' }, 409);
  if (outcome.value !== 'ok') return c.json({ ok: false, message: 'This transmission is no longer active. Refresh to sync your scan.' }, 409);
  return c.json({ ok: true, run: publicRun(outcome.run) });
});

app.post('/api/next', async (c) => {
  const userId = context.userId;
  if (!userId) return c.json({ ok: false, message: 'Sign in to continue the daily scan.' }, 401);
  const day = getNewYorkDateKey();
  const username = displayName(await reddit.getCurrentUsername());
  const outcome = await mutatePlayerRun<'missing' | 'complete' | 'not-ready' | 'next'>(day, userId, (current) => {
    if (!current) return { write: false, value: 'missing' as const };
    if (current.phase === 'complete') return { write: false, value: 'complete' as const };
    if (current.phase !== 'reveal') return { write: false, value: 'not-ready' as const };
    if (current.index < 6) {
      const next: PlayerRun = {
        ...current,
        phase: 'playing',
        index: current.index + 1,
        deadline: Date.now() + ROUND_SECONDS * 1000,
        attempts: 0,
        lastAttemptAt: null,
        lastRejectedAnswer: ''
      };
      return { write: true, run: next, value: 'next' as const };
    }
    const complete: PlayerRun = {
      ...current,
      phase: 'complete',
      deadline: null,
      completedAt: new Date().toISOString()
    };
    return { write: true, run: complete, value: 'complete' as const };
  });
  if (!outcome.run) return c.json({ ok: false, message: 'Your daily scan could not be found. Refresh the page and retry.' }, 409);
  if (outcome.value === 'not-ready') return c.json({ ok: false, message: 'Finish the current transmission first.' }, 409);
  if (outcome.value === 'missing') return c.json({ ok: false, message: 'Your daily scan could not be found. Refresh the page and retry.' }, 409);
  if (outcome.run.phase === 'complete') {
    const result = await storeCompletedResult(day, userId, username, outcome.run);
    return c.json({
      ok: true,
      run: publicRun(outcome.run),
      result,
      playerCount: await redis.zCard(boardKey(day)),
      playerRank: await playerRank(day, userId),
      leaderboard: await leaderboard(day)
    });
  }
  return c.json({ ok: true, run: publicRun(outcome.run) });
});

app.post('/api/report-answer', async (c) => {
  const userId = context.userId ?? null;
  if (userId === null) return c.json({ ok: false, message: 'Sign in to report a missing answer.' }, 401);
  let body: { promptId?: string; answer?: string };
  try { body = await c.req.json(); }
  catch { return c.json({ ok: false, message: 'Malformed report.' }, 400); }
  const promptId = typeof body.promptId === 'string' ? body.promptId : '';
  const answer = typeof body.answer === 'string' ? body.answer.trim() : '';
  if (!answer || answer.length > 80) return c.json({ ok: false, message: 'Enter an answer of 80 characters or fewer.' }, 400);
  const day = getNewYorkDateKey();
  const run = parsePlayerRun((await redis.get(runKey(day, userId))) ?? null);
  if (!run || run.phase !== 'playing' || run.lastRejectedAnswer.toLowerCase().replace(/\s+/g, ' ') !== answer.toLowerCase().replace(/\s+/g, ' ')
    || run.entries.length !== run.index) {
    return c.json({ ok: false, message: 'Only a just-rejected answer can be reported.' }, 409);
  }
  const daily = await getRotatedDailySelection(day);
  const selected = daily.selections[run.index];
  if (!selected || daily.prompts[run.index]?.id !== promptId) return c.json({ ok: false, message: 'That transmission is no longer active.' }, 409);
  const fingerprint = answer.toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
  const field = userId + ':' + promptId + ':' + fingerprint;
  await redis.hSet(reportsKey(day), {
    [field]: JSON.stringify({
      dateKey: day,
      userId,
      promptId: selected.questionId,
      displayPromptId: promptId,
      answer,
      selectionMode: selected.mode,
      createdAt: new Date().toISOString()
    })
  });
  await redis.expire(reportsKey(day), 60 * 60 * 24 * 30);
  return c.json({ ok: true });
});

app.get('/api/admin/answer-reports', async (c) => {
  const userId = context.userId ?? null;
  const username = await reddit.getCurrentUsername();
  if (userId === null || !isTestUser(username)) {
    return c.json({ ok: false, message: 'Admin access is restricted.' }, 403);
  }

  const today = getNewYorkDateKey();
  const days = Array.from({ length: 14 }, (_, age) => shiftDayKey(today, age));
  const snapshots = await Promise.all(days.map(async (dateKey) => {
    const [reportFields, reviewFields] = await Promise.all([
      redis.hGetAll(reportsKey(dateKey)),
      redis.hGetAll(reportReviewsKey(dateKey))
    ]);
    return { dateKey, reportFields: reportFields ?? {}, reviewFields: reviewFields ?? {} };
  }));

  const reports: Array<{
    id: string;
    dateKey: string;
    promptId: string;
    prompt: string;
    channel: string;
    answer: string;
    createdAt: string;
    selectionMode: 'question' | 'answer' | 'legacy';
    decision: 'pending' | 'approved' | 'rejected' | 'duplicate';
    score?: number;
    tier?: string;
    reviewedAt?: string;
  }> = [];

  for (const snapshot of snapshots) {
    for (const [id, raw] of Object.entries(snapshot.reportFields)) {
      try {
        const report = JSON.parse(raw) as {
          promptId?: string; answer?: string; createdAt?: string; selectionMode?: string;
        };
        if (typeof report.promptId !== 'string' || typeof report.answer !== 'string') continue;
        const reviewRaw = snapshot.reviewFields[id];
        let review: {
          decision?: string; score?: number; tier?: string; reviewedAt?: string;
        } | null = null;
        try { review = reviewRaw ? JSON.parse(reviewRaw) : null; } catch { review = null; }
        const prompt = getPromptById(report.promptId);
        const decision = review?.decision === 'approved' || review?.decision === 'rejected' || review?.decision === 'duplicate'
          ? review.decision
          : 'pending';
        reports.push({
          id,
          dateKey: snapshot.dateKey,
          promptId: report.promptId,
          prompt: prompt?.prompt ?? report.promptId,
          channel: prompt?.channel ?? 'UNKNOWN CHANNEL',
          answer: report.answer,
          createdAt: typeof report.createdAt === 'string' ? report.createdAt : snapshot.dateKey,
          selectionMode: report.selectionMode === 'question' || report.selectionMode === 'answer' ? report.selectionMode : 'legacy',
          decision,
          ...(typeof review?.score === 'number' ? { score: review.score } : {}),
          ...(typeof review?.tier === 'string' ? { tier: review.tier } : {}),
          ...(typeof review?.reviewedAt === 'string' ? { reviewedAt: review.reviewedAt } : {})
        });
      } catch {
        // Ignore malformed historical reports and keep the rest of the queue usable.
      }
    }
  }

  reports.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return c.json({
    ok: true,
    reports: reports.slice(0, 100),
    pendingCount: reports.filter((report) => report.decision === 'pending').length
  });
});

app.post('/api/admin/review-answer-report', async (c) => {
  const userId = context.userId ?? null;
  const username = await reddit.getCurrentUsername();
  if (userId === null || !isTestUser(username)) {
    return c.json({ ok: false, message: 'Admin access is restricted.' }, 403);
  }

  let body: { dateKey?: unknown; reportId?: unknown; decision?: unknown; score?: unknown };
  try { body = await c.req.json(); }
  catch { return c.json({ ok: false, message: 'Malformed review request.' }, 400); }

  const dateKey = typeof body.dateKey === 'string' ? body.dateKey : '';
  const reportId = typeof body.reportId === 'string' ? body.reportId : '';
  const decision = body.decision;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !reportId || reportId.length > 240
    || !['approve', 'reject', 'duplicate'].includes(String(decision))) {
    return c.json({ ok: false, message: 'Invalid report review details.' }, 400);
  }
  const age = Math.floor((Date.parse(getNewYorkDateKey() + 'T00:00:00Z') - Date.parse(dateKey + 'T00:00:00Z')) / 86400000);
  if (!Number.isFinite(age) || age < 0 || age > 13) {
    return c.json({ ok: false, message: 'Reports can only be reviewed during their 14-day retention window.' }, 400);
  }

  const reportRaw = await redis.hGet(reportsKey(dateKey), reportId);
  if (!reportRaw) return c.json({ ok: false, message: 'That report is no longer available.' }, 404);
  let report: { promptId?: string; answer?: string; selectionMode?: string };
  try { report = JSON.parse(reportRaw); }
  catch { return c.json({ ok: false, message: 'That report could not be read.' }, 409); }

  const priorReview = await redis.hGet(reportReviewsKey(dateKey), reportId);
  if (priorReview) return c.json({ ok: false, message: 'That report has already been reviewed.' }, 409);

  let approvedScore: number | null = null;
  let approvedTier: string | null = null;
  if (decision === 'approve') {
    if (typeof report.promptId !== 'string' || typeof report.answer !== 'string') {
      return c.json({ ok: false, message: 'The report is missing its question or answer.' }, 409);
    }
    const score = typeof body.score === 'number' ? body.score : Number(body.score);
    const tier = APPROVED_SCORE_TIERS[score];
    if (!tier) return c.json({ ok: false, message: 'Choose one of the six catalog rarity tiers.' }, 400);
    const normalized = normalizeAnswer(report.answer);
    if (!normalized) return c.json({ ok: false, message: 'That answer cannot be normalized.' }, 400);
    if (!getPromptById(report.promptId)) return c.json({ ok: false, message: 'The source question no longer exists.' }, 409);
    if (evaluateAnswer(report.promptId, report.answer)) {
      return c.json({ ok: false, message: 'That answer is already present in the curated bank.' }, 409);
    }
    const aliasKey = report.promptId + ':' + normalized;
    const answerId = 'community:' + report.promptId + ':' + normalized;
    approvedScore = score;
    approvedTier = tier;
    const inserted = await redis.hSetNX(approvedAnswersKey(), aliasKey, JSON.stringify({
      id: answerId,
      promptId: report.promptId,
      normalizedAnswer: normalized,
      answer: report.answer,
      score,
      tier,
      note: 'Community-approved answer.'
    }));
    if (!inserted) return c.json({ ok: false, message: 'That answer has already been approved.' }, 409);
  }

  const review = {
    decision: decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'duplicate',
    reviewer: displayName(username),
    reviewedAt: new Date().toISOString(),
    ...(approvedScore !== null ? { score: approvedScore, tier: approvedTier } : {})
  };
  await redis.hSet(reportReviewsKey(dateKey), { [reportId]: JSON.stringify(review) });
  await redis.expire(reportReviewsKey(dateKey), 60 * 60 * 24 * 30);
  return c.json({ ok: true, review });
});

// Legacy client-side final submissions are intentionally disabled. The server now
// records each round as it happens, so a client cannot invent a completed score.
app.post('/api/complete', (c) => c.json({
  ok: false,
  message: 'Daily results are recorded by the server as you play. Refresh to sync your scan.'
}, 410));

const dailyPostKey = (day: string) => 'signal:v1:daily-post:' + day;
const dailyPostLockKey = (day: string) => 'signal:v1:daily-post-lock:' + day;

/** Creates one shared post for the New York calendar day. */
async function ensureDailyPost(day = getNewYorkDateKey()): Promise<{ postId: string; url: string; created: boolean }> {
  const subredditName = context.subredditName;
  if (!subredditName) throw new Error('Missing subreddit context.');

  const existing = await redis.get(dailyPostKey(day));
  if (existing) {
    return {
      postId: existing,
      url: 'https://www.reddit.com/r/' + subredditName + '/comments/' + existing.replace(/^t3_/, ''),
      created: false
    };
  }

  const token = `signal:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  await redis.set(dailyPostLockKey(day), token, {
    nx: true,
    expiration: new Date(Date.now() + 60_000)
  });
  const owner = await redis.get(dailyPostLockKey(day));

  if (owner !== token) {
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const winner = await redis.get(dailyPostKey(day));
      if (winner) {
        return {
          postId: winner,
          url: 'https://www.reddit.com/r/' + subredditName + '/comments/' + winner.replace(/^t3_/, ''),
          created: false
        };
      }
    }
    throw new Error(`Daily SIGNAL post creation is already in progress for ${day}.`);
  }

  try {
    const raced = await redis.get(dailyPostKey(day));
    if (raced) {
      return {
        postId: raced,
        url: 'https://www.reddit.com/r/' + subredditName + '/comments/' + raced.replace(/^t3_/, ''),
        created: false
      };
    }

    // Reserve today's seven prompts before the thread is opened by players.
    await getRotatedDailySelection(day);
    const post = await reddit.submitCustomPost({
      subredditName,
      title: 'SIGNAL // Find the signal in the noise',
      entry: 'default'
    });
    await redis.set(dailyPostKey(day), post.id);

    return {
      postId: post.id,
      url: 'https://www.reddit.com/r/' + subredditName + '/comments/' + post.id.replace(/^t3_/, ''),
      created: true
    };
  } finally {
    const currentOwner = await redis.get(dailyPostLockKey(day));
    if (currentOwner === token) await redis.del(dailyPostLockKey(day));
  }
}

app.post('/internal/menu/create-post', async (c) => {
  try {
    const post = await ensureDailyPost();
    return c.json({ navigateTo: post.url });
  } catch (error) {
    console.error('SIGNAL post creation failed:', error);
    return c.json({ showToast: 'Could not create the SIGNAL post.' }, 400);
  }
});

app.post('/internal/triggers/on-app-install', async (c) => {
  try {
    const post = await ensureDailyPost();
    console.log(`SIGNAL install: ${post.created ? 'created' : 'already had'} daily post ${post.postId}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error('SIGNAL install post creation failed:', error);
    return c.json({ status: 'error' }, 500);
  }
});

app.post('/internal/triggers/on-app-upgrade', async (c) => {
  try {
    const post = await ensureDailyPost();
    console.log(`SIGNAL upgrade: ${post.created ? 'created' : 'already had'} daily post ${post.postId}`);
    return c.json({ status: 'ok' }, 200);
  } catch (error) {
    console.error('SIGNAL upgrade post creation failed:', error);
    return c.json({ status: 'error' }, 500);
  }
});

app.post('/internal/scheduler/daily-post', async (c) => {
  // Run throughout the day in UTC. The post key uses New York date, so the
  // first successful check after midnight creates today's post.
  const day = getNewYorkDateKey();
  try {
    const post = await ensureDailyPost(day);
    if (post.created) console.log(`SIGNAL scheduled post created for ${day}: ${post.postId}`);
    return c.json({ status: 'ok', dateKey: day, created: post.created }, 200);
  } catch (error) {
    console.error(`SIGNAL scheduled post creation failed for ${day}:`, error);
    return c.json({ status: 'error', dateKey: day }, 500);
  }
});

serve({ fetch: app.fetch, createServer, port: getServerPort() });
