import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getPrompt, loadPrompts, PROMPTS_DIR } from './loader.js';

/**
 * Recorded scenario cases, ahead of the eval runner (M9, spec §20): the chat-reasoning cases
 * (D-041) and the trade-note cases (D-048). Until it scores them, this keeps each file well
 * formed and tied to the prompt it tests.
 */
const scenario = (rel: string) =>
  fileURLToPath(new URL(`../../../tools/eval/scenarios/${rel}`, import.meta.url));

const NOTE_FAILURES = [
  'model-reference',
  'stat-pitch',
  'sales-pitch',
  'roster-critique',
  'invented-familiarity',
  'template-greeting',
  'long-note',
] as const;

/** Each file, and the failure classes its cases must cover between them. */
const FILES = [
  {
    path: 'assistant/chat-reasoning-2026-11.yaml',
    prompt: 'assistant.system',
    judges: 'response',
    failures: [
      'tool-over-goal',
      'gives-in',
      'stops-early',
      'missing-concept',
      'no-judgement',
      'loose-names',
      'no-memory',
      'stale-state',
    ],
  },
  {
    path: 'assistant/chat-reasoning-2026-12.yaml',
    prompt: 'assistant.system',
    judges: 'response',
    failures: ['mixed-measures', 'shifting-answer'],
  },
  {
    path: 'assistant/trade-notes-2026-12.yaml',
    prompt: 'assistant.system',
    judges: 'note',
    failures: ['model-reference', 'sales-pitch', 'roster-critique'],
  },
  {
    path: 'trades/trade-notes-2026-12.yaml',
    prompt: 'trades.system',
    judges: 'note',
    failures: [
      'model-reference',
      'stat-pitch',
      'roster-critique',
      'invented-familiarity',
      'template-greeting',
      'long-note',
    ],
  },
] as const;

const Rubric = z.array(z.string().min(10));

const Response = z.object({ shouldCommunicate: Rubric.min(1), shouldNotClaim: Rubric }).strict();

/** Judged on the note of every trade proposal the run files (D-048). */
const Note = z
  .object({
    tool: z.enum(['proposeTrade', 'proposeTradeResponse']),
    allowOmitted: z.boolean(),
    maxChars: z.number().int().min(1).max(200),
    shouldCommunicate: Rubric.min(1).optional(),
    shouldNotClaim: Rubric.min(1),
  })
  .strict();

const Case = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    failure: z.string().regex(/^[a-z-]+$/),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    fixture: z.object({ snapshot: z.string().regex(/^live-\d{4}-\d{2}-\d{2}$/) }).strict(),
    history: z
      .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().min(1) }).strict())
      .optional(),
    ask: z.string().min(3),
    observed: z.string().optional(),
    expect: z
      .object({
        tools: z
          .object({ mustCall: z.array(z.string()).min(1) })
          .strict()
          .optional(),
        response: Response.optional(),
        note: Note.optional(),
      })
      .strict()
      .refine((e) => e.response !== undefined || e.note !== undefined, {
        message: 'a case expects a response, a note, or both',
      }),
    runs: z.number().int().min(5),
    threshold: z.number().min(0).max(1),
  })
  .strict();

const ScenarioFile = z.object({ prompt: z.string(), cases: z.array(Case).min(1) }).strict();

for (const spec of FILES) {
  describe(`scenarios: ${spec.path}`, () => {
    const file = ScenarioFile.parse(parse(readFileSync(scenario(spec.path), 'utf-8')));

    it('parses, with unique ids and a snapshot for the date each case happened', () => {
      expect(file.prompt).toBe(spec.prompt);
      const ids = file.cases.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const c of file.cases) {
        expect(c.fixture.snapshot, c.id).toBe(`live-${c.date}`);
        expect(c.expect[spec.judges], `${c.id} must judge its ${spec.judges}`).toBeDefined();
      }
    });

    it('covers every failure class it names, and only those', () => {
      expect(new Set(file.cases.map((c) => c.failure))).toEqual(new Set(spec.failures));
    });

    it('names a shipped prompt, and every tool a case requires is one that prompt names', () => {
      const prompt = getPrompt(loadPrompts(PROMPTS_DIR), file.prompt);
      for (const c of file.cases) {
        const tools = [
          ...(c.expect.tools?.mustCall ?? []),
          ...(c.expect.note ? [c.expect.note.tool] : []),
        ];
        for (const tool of tools) expect(prompt.content, `${c.id}: ${tool}`).toContain(tool);
      }
    });
  });
}

describe('trade-note scenarios (D-048)', () => {
  const notes = FILES.filter((f) => f.path.includes('trade-notes'));

  it('use only the note failure classes and record what was sent', () => {
    for (const spec of notes) {
      const file = ScenarioFile.parse(parse(readFileSync(scenario(spec.path), 'utf-8')));
      for (const c of file.cases) {
        expect(NOTE_FAILURES as readonly string[], c.id).toContain(c.failure);
        expect(c.observed, c.id).toBeDefined();
        expect(c.expect.note?.allowOmitted, c.id).toBe(true);
      }
    }
  });

  it('include the Batherson/Eichel model reference the ticket names', () => {
    const file = ScenarioFile.parse(
      parse(readFileSync(scenario('assistant/trade-notes-2026-12.yaml'), 'utf-8')),
    );
    const c = file.cases.find((x) => x.id === 'batherson-eichel-model-ref');
    expect(c?.failure).toBe('model-reference');
    expect(c?.observed).toContain(
      'Batherson for Eichel, 1-for-1. Small gain for both sides by the model.',
    );
    expect(c?.threshold).toBe(1);
    const second = file.cases.find((x) => x.id === 'batherson-eichel-karlsson-our-numbers');
    expect(second?.observed).toContain('Batherson for Eichel + Karlsson.');
    expect(second?.observed).toContain('by our numbers.');
    for (const scenarioCase of [c, second]) {
      expect(scenarioCase).toMatchObject({
        failure: 'model-reference',
        runs: 5,
        threshold: 1,
        expect: { note: { tool: 'proposeTrade', allowOmitted: true, maxChars: 200 } },
      });
    }
  });
});

describe('scenario coverage', () => {
  it('registers every YAML file and keeps ids unique across files', () => {
    const paths = readdirSync(scenario(''), { recursive: true }).filter((path) =>
      path.endsWith('.yaml'),
    );
    expect(paths.sort()).toEqual(FILES.map((spec) => spec.path).sort());
    const ids = paths.flatMap((path) =>
      ScenarioFile.parse(parse(readFileSync(scenario(path), 'utf-8'))).cases.map((c) => c.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('the assistant prompt carries the rules these cases score (D-048)', () => {
    const content = getPrompt(loadPrompts(PROMPTS_DIR), 'assistant.system').content;
    for (const rule of [
      'the first sentence is\nthe move in hockey terms',
      'replacement level at his position',
      'preseason against rest of season',
      'this week (Week CWA, games left) against the season',
      'NHL stats date',
      'outside knowledge',
      're-check the whole decision',
    ]) {
      expect(content, rule).toContain(rule);
    }
  });
});
