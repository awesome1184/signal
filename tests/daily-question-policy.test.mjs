import test from 'node:test';
import assert from 'node:assert/strict';
import { getDailyQuestionBank, getQuestionBank } from '../node_modules/.cache/signal-test-dist/game.js';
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
  assert.ok(daily.every((prompt) => answerableIds.has(prompt.id)), 'every eligible daily question needs a curated answer catalog');
});
