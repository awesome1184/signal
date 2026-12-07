import { QUESTION_SUBMISSIONS } from './questionSubmissions/agent-gpt-2026-11-15.js';
import { QUESTION_SUBMISSIONS_BATCH_2 } from './questionSubmissions/agent-gpt-2026-11-15-second-batch.js';
import { QUESTION_SUBMISSIONS_BATCH_3 } from './questionSubmissions/agent-gpt-2026-11-16.js';
import { QUESTION_SUBMISSIONS_EVENING_BATCH } from './questionSubmissions/agent-gpt-2026-11-16-evening-batch.js';
import { QUESTION_SUBMISSIONS_LATE_BATCH } from './questionSubmissions/agent-gpt-2026-11-16-late-batch.js';
import { QUESTION_SUBMISSIONS_DAILY_2026_11_17 } from './questionSubmissions/agent-gpt-2026-11-17-evening-batch.js';
import { QUESTION_SUBMISSIONS_DAILY_2026_11_18 } from './questionSubmissions/agent-gpt-2026-11-18-batch.js';
import { QUESTION_SUBMISSIONS_DAILY_2026_11_19 } from './questionSubmissions/agent-gpt-2026-11-19-batch.js';

export type Prompt = {
  id: string;
  channel: string;
  prompt: string;
  context: string;
  hint: string;
  /** Local preview metadata; archiveSeedId never restricts accepted answers. */
  sourcePromptId?: string;
  archiveSeedId?: string;
};

export type PromptSelectionMode = 'question' | 'answer';

export type DailyPromptSelection = {
  id: string;
  questionId: string;
  mode: PromptSelectionMode;
  /** Random rotation seed only. All accepted catalog answers remain valid. */
  archiveSeedId?: string;
};

const PACKS: Prompt[][] = [
  [
    { id: 'night-bird', channel: 'FIELD BIOLOGY', prompt: 'Name a bird that is active at night.', context: 'Think beyond the first bird that comes to mind. The answer must be a real nocturnal bird species or a recognized kind of nocturnal bird. Mythical creatures do not qualify.', hint: 'Listen for the unusual calls of the night.' },
    { id: 'blue-mineral', channel: 'EARTH SCIENCE', prompt: 'Name a naturally blue mineral.', context: 'A mineral species or mineral variety with a naturally blue color qualifies; a rock made from multiple minerals or a manufactured pigment does not.', hint: 'Some minerals are named for their color.' },
    { id: 'echo-place', channel: 'ACOUSTICS', prompt: 'Name a place where an echo can be especially clear.', context: 'Think about the shape and surfaces of the space.', hint: 'Hard surfaces and enclosed spaces help.' },
    { id: 'string-instrument', channel: 'SOUND ARCHIVE', prompt: 'Name a stringed musical instrument.', context: 'Any genuine instrument with vibrating strings counts.', hint: 'Look beyond the familiar orchestra.' },
    { id: 'winter-constellation', channel: 'NIGHT SKY', prompt: 'Name a constellation prominent in the Northern Hemisphere winter sky.', context: 'Use the constellation name, not an individual star.', hint: 'There are small constellations near Orion.' },
    { id: 'radio-receiver', channel: 'RADIO HISTORY', prompt: 'Name a device or technology used to receive radio signals.', context: 'The answer must be a device or component used to receive or detect radio signals, not a broadcaster or transmitter.', hint: 'Early radio used a very simple detector.' },
    { id: 'night-wait', channel: 'HUMAN GEOGRAPHY', prompt: 'Name a place where someone might wait late at night.', context: 'A specific kind of public place is better than a vague location.', hint: 'Think about travel, food, or overnight work.' }
  ],
  [
    { id: 'natural-glow', channel: 'NATURAL PHENOMENA', prompt: 'Name something in nature that can produce its own visible light.', context: 'The light must be produced by the thing itself, not just reflected.', hint: 'Look in the sea, forest, or night sky.' },
    { id: 'faint-sound', channel: 'LANGUAGE', prompt: 'Name a word for a soft, quiet, or rustling sound.', context: 'A real word for a quiet, soft, or rustling sound is required. Exact spelling matters.', hint: 'There is a wonderfully old-fashioned word for whispering leaves.' },
    { id: 'distant-view', channel: 'OPTICS', prompt: 'Name an instrument used to view distant objects.', context: 'It can be scientific, navigational, or historical.', hint: 'Some early versions were handheld.' },
    { id: 'many-sides', channel: 'GEOMETRY', prompt: 'Name a polygon with more than six sides.', context: 'Give the name of the shape, not just its number of sides.', hint: 'Try a shape with nine, eleven, or twelve sides.' },
    { id: 'lighthouse-place', channel: 'COASTAL ATLAS', prompt: 'Name a kind of place or a specific landmark associated with lighthouses.', context: 'The answer must be either a type of coastal setting where lighthouses are commonly located or a specifically named lighthouse or location associated with one. Generic unrelated locations do not qualify.', hint: 'Some stand on dangerous rocks far offshore.' },
    { id: 'rotating-blades', channel: 'ENGINEERING', prompt: 'Name a machine that uses a rotating mechanism.', context: 'The machine must rely on a rotating assembly, such as blades, a rotor, or rotating cups, as part of its operation.', hint: 'Think about air, water, or industrial processes.' },
    { id: 'signal-distortion', channel: 'RADIO SCIENCE', prompt: 'Name a phenomenon that can distort a radio signal.', context: 'Think about how a signal travels from transmitter to receiver.', hint: 'The atmosphere itself can bend radio waves.' }
  ],
  [
    { id: 'meteorite-feature', channel: 'SPACE GEOLOGY', prompt: 'Name something that can be found in a meteorite.', context: 'A mineral, structure, or characteristic feature is acceptable.', hint: 'Some meteorites contain tiny rounded grains.' },
    { id: 'shelled-animal', channel: 'FIELD BIOLOGY', prompt: 'Name an animal that has a shell.', context: 'The answer must be a shelled animal or a recognized group of shelled animals. A shell or shell plates must be part of the animal itself, not a human-made enclosure.', hint: 'There are shelled animals in the sea that look almost prehistoric.' },
    { id: 'old-machine', channel: 'SOUND ARCHIVE', prompt: 'Name a sound an old machine might make.', context: 'Use a recognizable sound word or onomatopoeia.', hint: 'Think of gears, bearings, and moving parts.' },
    { id: 'navigation-tool', channel: 'EXPLORATION', prompt: 'Name an instrument used for navigation.', context: 'It can be modern or historical, on land, at sea, or in the air.', hint: 'Before GPS, navigators used the stars.' },
    { id: 'lens-object', channel: 'OPTICS', prompt: 'Name an optical device or component that uses a lens.', context: 'A lens must be a functional optical element of the device or component.', hint: 'Some lenses are used to make tiny things visible.' },
    { id: 'ring-forming', channel: 'ASTRONOMY', prompt: 'Name something in nature or space that forms a ring.', context: 'A named structure or phenomenon is ideal.', hint: 'The rings do not have to be around a planet.' },
    { id: 'weather-event', channel: 'ATMOSPHERIC SCIENCE', prompt: 'Name a weather or atmospheric phenomenon.', context: 'A specific, recognized phenomenon is better than a broad weather condition.', hint: 'Some appear as halos, colors, or flashes high above storms.' }
  ]
];

const QUESTION_BANK: Prompt[] = [
  ...PACKS.flat(),
  ...QUESTION_SUBMISSIONS,
  ...QUESTION_SUBMISSIONS_BATCH_2,
  ...QUESTION_SUBMISSIONS_BATCH_3,
  ...QUESTION_SUBMISSIONS_EVENING_BATCH,
  ...QUESTION_SUBMISSIONS_LATE_BATCH,
  ...QUESTION_SUBMISSIONS_DAILY_2026_11_17,
  ...QUESTION_SUBMISSIONS_DAILY_2026_11_18,
  ...QUESTION_SUBMISSIONS_DAILY_2026_11_19
];
// Only prompts with an obvious, widely accessible starting answer enter the public daily rotation.
 // The complete archive remains available for historical selections and catalog review.
 const DAILY_QUESTION_IDS = [
   'night-bird', 'blue-mineral', 'echo-place', 'string-instrument', 'winter-constellation',
   'radio-receiver', 'night-wait', 'natural-glow', 'faint-sound', 'distant-view',
   'many-sides', 'lighthouse-place', 'rotating-blades', 'signal-distortion',
   'shelled-animal', 'old-machine', 'navigation-tool', 'lens-object', 'ring-forming', 'weather-event',
   'french-official-country', 'animal-logo-brand', 'uniformed-occupation', 'time-travel-film',
   'video-game-company', 'programming-language', 'culinary-spice-plant', 'international-river',
   'holocene-volcano', 'solar-system-moon', 'unesco-world-heritage', 'shark-species',
   'akc-dog-breed', 'nobel-physics-laureate', 'dinosaur-genus', 'mars-exploration-mission',
   'space-observatory', 'metro-city', 'woodwind-instrument', 'board-game',
   'frog-species', 'snake-species', 'swallowtail-species', 'wine-grape-variety',
   'bird-species', 'lizard-species', 'freshwater-fish-species', 'animated-tv-series',
   'video-game-series', 'pasta-shape', 'car-model', 'mammal-species', 'national-capital-city',
   'academy-award-winning-film', 'nba-player', 'emmy-nominated-series',
   'usgs-waterfall', 'geonames-island', 'geonames-cave', 'geonames-dam',
   'grammy-winning-album', 'olympic-medalist', 'ngc-ic-galaxy',
   'tree-species', 'marine-mammal-species', 'nfl-player', 'oscar-acting-nominee'
 ] as const;
 const DAILY_QUESTION_ID_SET = new Set<string>(DAILY_QUESTION_IDS);
 const missingDailyQuestionIds = DAILY_QUESTION_IDS.filter((id) => !QUESTION_BANK.some((prompt) => prompt.id === id));
 if (missingDailyQuestionIds.length) {
   throw new Error('SIGNAL daily question policy references missing IDs: ' + missingDailyQuestionIds.join(', '));
 }
 const DAILY_QUESTION_BANK = QUESTION_BANK.filter((prompt) => DAILY_QUESTION_ID_SET.has(prompt.id));
 
const QUESTION_BY_ID = new Map(QUESTION_BANK.map((prompt) => [prompt.id, prompt]));

/** All approved questions available to the server-side daily rotation. */
export function getQuestionBank(): Prompt[] {
  return [...QUESTION_BANK];
}

/** General-audience questions eligible for future shared daily rotations. */
export function getDailyQuestionBank(): Prompt[] {
  return [...DAILY_QUESTION_BANK];
}

/** Return only public questions that currently have at least one accepted catalog answer. */
export function getAnswerableDailyQuestionBank(answerableQuestionIds: ReadonlySet<string>): Prompt[] {
  return DAILY_QUESTION_BANK.filter((prompt) => answerableQuestionIds.has(prompt.id));
}

/** Resolve a stable question ID without rebuilding and scanning the full bank. */
export function getPromptById(id: string): Prompt | undefined {
  return QUESTION_BY_ID.get(id);
}

/**
 * Static local-preview fallback. The Devvit game replaces this with the
 * Redis-backed, shared daily selection returned by /api/bootstrap.
 */
export function getDailyPrompts(dateKey: string): Prompt[] {
  const timestamp = Date.parse(dateKey + 'T00:00:00Z');
  const dayNumber = Number.isFinite(timestamp) ? Math.floor(timestamp / 86400000) : 0;
  const packIndex = ((dayNumber % PACKS.length) + PACKS.length) % PACKS.length;
  return PACKS[packIndex];
}

export function getNewYorkDateKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return part('year') + '-' + part('month') + '-' + part('day');
}

export function formatDay(dateKey: string): string {
  const date = new Date(dateKey + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(date);
}

export const ROUND_SECONDS = 25;
export const MAX_SCORE = 700;
