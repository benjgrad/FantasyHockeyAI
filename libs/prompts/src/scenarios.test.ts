import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { getPrompt, loadPrompts, PROMPTS_DIR } from './loader.js';

/**
 * The chat-reasoning cases (D-041, D-048) are recorded ahead of the eval runner (M9, spec §20).
 * Until it scores them, this keeps every file in the directory well formed and tied to the prompt
 * it tests.
 */
const DIR = fileURLToPath(new URL('../../../tools/eval/scenarios/assistant/', import.meta.url));
const FILES = readdirSync(DIR)
  .filter((f) => f.endsWith('.yaml'))
  .sort();

const FAILURES = [
  'tool-over-goal',
  'gives-in',
  'stops-early',
  'missing-concept',
  'no-judgement',
  'loose-names',
  'no-memory',
  'stale-state',
  // D-048: scoring, replacement value, lens or horizon quoted one for another.
  'mixed-measures',
  // D-048: on a challenge, the next name swapped in without re-comparing the candidates.
  'shifting-answer',
] as const;

const Rubric = z.array(z.string().min(10));

const Case = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    failure: z.enum(FAILURES),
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
        response: z.object({ shouldCommunicate: Rubric.min(1), shouldNotClaim: Rubric }).strict(),
      })
      .strict(),
    runs: z.number().int().min(5),
    threshold: z.number().min(0).max(1),
  })
  .strict();

const ScenarioFile = z.object({ prompt: z.string(), cases: z.array(Case).min(1) }).strict();

describe('chat reasoning scenarios (D-041, D-048)', () => {
  const files = FILES.map((f) => ({
    name: f,
    ...ScenarioFile.parse(parse(readFileSync(join(DIR, f), 'utf-8'))),
  }));
  const cases = files.flatMap((f) => f.cases);

  it('reads every scenario file, including the 2026-12 cases', () => {
    expect(FILES).toEqual(
      expect.arrayContaining(['chat-reasoning-2026-11.yaml', 'chat-reasoning-2026-12.yaml']),
    );
  });

  it('parses, with ids unique across files and a snapshot for the date each case happened', () => {
    const ids = cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of cases) expect(c.fixture.snapshot, c.id).toBe(`live-${c.date}`);
  });

  it('covers every failure class found in the chats', () => {
    expect(new Set(cases.map((c) => c.failure))).toEqual(new Set(FAILURES));
  });

  it('names a shipped prompt, and every tool a case requires is one that prompt names', () => {
    const prompts = loadPrompts(PROMPTS_DIR);
    for (const f of files) {
      const prompt = getPrompt(prompts, f.prompt);
      for (const c of f.cases) {
        for (const tool of c.expect.tools?.mustCall ?? []) {
          expect(prompt.content, `${f.name} ${c.id}: ${tool}`).toContain(tool);
        }
      }
    }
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
