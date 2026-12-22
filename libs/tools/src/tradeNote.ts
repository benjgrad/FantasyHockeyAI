/**
 * The note on a trade proposal goes word for word to another manager (D-048b). It is optional,
 * and when present it is a short casual line about the deal. Style (greetings, closers, roster
 * critiques) is the prompt's job; this check refuses what must never leave the building: our
 * model, its numbers and values, the strategy, and stat sales pitches. A refused note is always
 * fixable by leaving it out.
 */

export const TRADE_NOTE_MAX_CHARS = 200;

export interface NoteRule {
  /** What the matched text gives away, for the rejection message. */
  why: string;
  pattern: RegExp;
}

/** Internal references: never in a note. */
export const INTERNAL_REFERENCES: readonly NoteRule[] = [
  { why: 'one of our value measures', pattern: /\b(?:VOLS|VOFA|VORP|CWA|ROS)\b/i },
  { why: 'one of our value measures', pattern: /\bz-?scores?\b/i },
  {
    why: 'our model or its numbers',
    pattern:
      /\b(?:by|on|per|from|according to)\s+(?:our|the|my)\s+(?:models?|numbers|projections?|maths?|analysis|metrics)\b/i,
  },
  {
    why: 'internal analysis',
    pattern:
      /\b(?:models?|numbers?|maths?|analysis|analytics|metrics?|valuations?|ratings?|rankings?)\b/i,
  },
  { why: 'our valuation', pattern: /\b(?:in|surplus|trade)\s+value\b/i },
  { why: 'our trade evaluation', pattern: /\bevaluateTrade\b|\bcategories won\b|\bP\(win/i },
  {
    why: 'our strategy',
    pattern: /\b(?:surplus|saturated|punt(?:s|ing|ed)?|tank(?:ing|ed)?|strateg(?:y|ies))\b/i,
  },
  { why: 'the software behind it', pattern: /\bAI\b|\balgorithms?\b/i },
];

/** Stat sales pitches: projections, paces and stat lines. "1-for-1" and "2-for-2" stay legal. */
export const STAT_PITCHES: readonly NoteRule[] = [
  {
    why: 'a projection',
    pattern: /\b(?:project(?:s|ed|ing|ions?)?|pace|on track|forecast(?:s|ed)?)\b/i,
  },
  { why: 'a stat figure', pattern: /\d+\.\d+|(?:^|[\s(])[+-]\d/ },
  {
    why: 'a stat line',
    pattern:
      /\b\d+\+?[\s\p{Pd}]*(?:G|A|PTS?|W|SV|BLK|hits?|PIM|SOG|shots?|goals?|assists?|points?|PPP|blocks?|saves?|wins?|shutouts?|GWG|FOW|GAA)\b/iu,
  },
  {
    // Also catch spelled-out totals and implied units ("put up 80"). A trade side
    // has at most four players, so two-digit totals cannot describe the swap.
    why: 'a performance pitch',
    pattern:
      /\d{2,}|\b(?:goals|assists|points|hits|shots|blocks|saves|wins|shutouts|scorer|point[ -]per[ -]game)\b/i,
  },
];

const FIX =
  "Leave the note out, or send one short casual question about the deal (e.g. 'Batherson for Eichel?'). " +
  'Never mention our model, numbers, values or strategy. Dropping the note always passes.';

export type TradeNoteCheck = { ok: true; note?: string } | { ok: false; problems: string[] };

/**
 * Check a note before it is filed. Undefined, empty or blank means no note (`{ ok: true }` with
 * no `note`); otherwise the trimmed note, or every problem found and how to fix it.
 */
export function checkTradeNote(raw: string | undefined): TradeNoteCheck {
  const note = (raw ?? '').trim();
  if (note === '') return { ok: true };
  const problems: string[] = [];
  if (note.length > TRADE_NOTE_MAX_CHARS) {
    problems.push(
      `The note is ${note.length} characters; keep it to one short sentence (at most ${TRADE_NOTE_MAX_CHARS}).`,
    );
  }
  for (const rule of [...INTERNAL_REFERENCES, ...STAT_PITCHES]) {
    const m = rule.pattern.exec(note);
    if (m !== null) problems.push(`The note mentions "${m[0]}" (${rule.why}).`);
  }
  if (problems.length === 0) return { ok: true, note };
  return { ok: false, problems: [`Trade note refused: ${problems.join(' ')} ${FIX}`] };
}
