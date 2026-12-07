import test from 'node:test';
import assert from 'node:assert/strict';
import { getDailyQuestionBank, getAnswerableDailyQuestionBank, getQuestionBank } from '../node_modules/.cache/signal-test-dist/game.js';
import { getAnswerEntries } from '../node_modules/.cache/signal-test-dist/answerBank.js';

test('public daily rotation uses approachable questions and excludes obscure checklist prompts', () => {
  const allIds = new Set(getQuestionBank().map((prompt) => prompt.id));
  const daily = getDailyQuestionBank();
  const dailyIds = new Set(daily.map((prompt) => prompt.id));

  assert.ok(daily.length >= 50, 'the public pool should support varied daily sets');
  assert.equal(dailyIds.size, daily.length, 'daily question IDs must be unique');
  assert.ok(daily.every((prompt) => allIds.has(prompt.id)), 'every daily prompt must exist in the full archive');

  for (const excluded of [
    'moss-species',
    'fungus-species',
    'algal-species',
    'polychaete-species',
    'marine-crab-species',
    'fern-species',
    'cactus-species',
    'ich-heritage-element',
    'biosphere-reserve',
    'unesco-creative-city',
    'ramsar-wetland-site',
    'unesco-global-geopark',
    'glims-glacier',
    'geonames-peninsula',
    'university-whed'
  ]) {
    assert.equal(dailyIds.has(excluded), false, excluded + ' must not enter the public rotation');
  }

  const answerableIds = new Set(getAnswerEntries().map((entry) => entry.promptId));
  const selectable = getAnswerableDailyQuestionBank(answerableIds);
  assert.ok(selectable.length >= 7,
    'the answerable general-audience pool must always be large enough to fill a seven-question daily set');
  assert.ok(selectable.every((prompt) => answerableIds.has(prompt.id)),
    'the actual selectable daily pool must have an accepted catalog answer for every question');
});
