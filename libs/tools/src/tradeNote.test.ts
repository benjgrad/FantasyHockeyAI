import { describe, expect, it } from 'vitest';
import { checkTradeNote, TRADE_NOTE_MAX_CHARS } from './tradeNote.js';

/**
 * Replay of the trade notes really filed (D-048), read from the decisions table on 2026-12-22.
 * `who` is the path that wrote it: `assistant` is the chat (plans carry agent 'gm'), `trades`
 * the scheduled trades agent. Each one that leaked our model or pitched stats must be refused.
 */
interface Recorded {
  date: string;
  who: 'assistant' | 'trades';
  status: string;
  note: string;
  /** Text the refusal must quote. */
  leaks: string;
}

const REFUSED: Recorded[] = [
  {
    date: '2026-10-13',
    who: 'assistant',
    status: 'executed',
    note: 'Tom Wilson plus Drake Batherson for Cole Caufield. You get two real starters, with big gains in HIT and PIM, for one scorer. Your side comes out clearly ahead on the numbers.',
    leaks: 'on the numbers',
  },
  {
    date: '2026-10-22',
    who: 'assistant',
    status: 'rejected',
    note: 'Jarvis and Stamkos for Caufield. Near even in value, and it helps both lineups: you get two forwards for one.',
    leaks: 'in value',
  },
  {
    date: '2026-10-27',
    who: 'assistant',
    status: 'executed',
    note: 'Tom Wilson for Cale Makar: a forward with surplus value for a top power-play D. Both sides gain on our models.',
    leaks: 'on our models',
  },
  {
    date: '2026-11-02',
    who: 'assistant',
    status: 'executed',
    note: "Ovechkin + Ullmark (IR, back ~Nov 27) for Draisaitl. You're thin in goal (Markstrom on IR too), so Ullmark helps you, and both sides gain by the model.",
    leaks: 'by the model',
  },
  {
    date: '2026-11-09',
    who: 'assistant',
    status: 'rejected',
    note: 'Zadorov + Hischier for Chychrun. You get two starters for one, we get the D with the power-play role. Both sides gain on the model.',
    leaks: 'on the model',
  },
  {
    date: '2026-11-25',
    who: 'trades',
    status: 'rejected',
    note: "Hey — straight D-for-D. Zadorov is one of the league's top hit/PIM men (168 HIT, 123 PIM projected) with a strong plus-minus, which is where your lineup is thinnest, and you can spare some of the offence from the blue line. Interested?",
    leaks: 'projected',
  },
  {
    date: '2026-12-09',
    who: 'trades',
    status: 'rejected',
    note: "Hi Michael — I'm deep on D and short on hits/penalty minutes is my surplus, so a 2-for-2: Trocheck (hot, C/RW eligible, ~168 hits and 51 PIM pace plus faceoffs) and Zadorov (168 hits, 123 PIM, strong +/-) for Keller and Werenski.",
    leaks: 'surplus',
  },
  {
    date: '2026-12-16',
    who: 'trades',
    status: 'pending',
    note: 'Hi! Straight one-for-one: Schmaltz for Panarin. Schmaltz has been trending up in Utah (VOLS +2.05 since preseason, +0.46 in the last week) and gives you C/RW flexibility.',
    leaks: 'VOLS',
  },
];

const BATHERSON_EICHEL: Recorded[] = [
  {
    date: '2026-10-13',
    who: 'assistant',
    status: 'rejected',
    note: 'Batherson for Eichel + Karlsson. You get a winger with 4 games next week and a roster spot back; it is close to neutral on your categories by our numbers.',
    leaks: 'by our numbers',
  },
  {
    date: '2026-11-02',
    who: 'assistant',
    status: 'executed',
    note: 'Batherson for Eichel, 1-for-1. Small gain for both sides by the model.',
    leaks: 'by the model',
  },
];

/** Short, natural notes, including the near-misses from the record. */
const PLAYERS = [
  'Batherson',
  'Eichel',
  'Celebrini',
  'Caufield',
  'Zadorov',
  'Werenski',
  'Wilson',
  'Hischier',
];
const ACCEPTED = [
  'Batherson for Eichel?',
  'Batherson for Eichel, 1-for-1?',
  'Would you move Celebrini for the pair?',
  'Two centres for Caufield?',
  '1-for-1: Zadorov for Werenski?',
  'Would you do 2-for-2 here?',
  'Any interest in Wilson and Hischier for one of your forwards?',
];

describe('checkTradeNote replays the real notes (D-048)', () => {
  it.each(BATHERSON_EICHEL)(
    'rejects the $date Batherson/Eichel note even with all players resolved',
    ({ note, leaks }) => {
      const result = checkTradeNote(note, ['Drake Batherson', 'Jack Eichel', 'Erik Karlsson']);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.problems.join(' ')).toContain(`"${leaks}"`);
    },
  );

  for (const r of REFUSED) {
    it(`refuses the ${r.date} ${r.who} note that says "${r.leaks}"`, () => {
      const res = checkTradeNote(r.note);
      expect(res.ok).toBe(false);
      const text = res.ok ? '' : res.problems.join(' ');
      expect(text).toContain(`"${r.leaks}"`);
      expect(text).toContain('Leave the note out');
    });
  }

  it('refuses the Trocheck pace and stat line as a sales pitch', () => {
    const res = checkTradeNote('Trocheck is on a ~168 hits and 51 PIM pace. Want him?');
    expect(res.ok).toBe(false);
    expect(res.ok ? '' : res.problems.join()).toMatch(/pace|168 hits/);
  });

  it.each(['Our numbers agree', 'Model says yes', 'vols', 'vofa', 'cwa', 'Our strategy', 'AI'])(
    'rejects internal references in "%s"',
    (note) => expect(checkTradeNote(note).ok).toBe(false),
  );

  it.each([
    'He’ll be a 40-goal scorer next season',
    'How about a 90‑point winger?',
    'Expect 30–35 goals.',
    'Good for 60+ assists',
    'He should hit forty goals.',
    'He’ll put up 80 this year.',
    'A 25–win goalie?',
    'On track for 30G/60A',
  ])('refuses a projected stat pitch: %s', (note) => {
    expect(checkTradeNote(note).ok).toBe(false);
  });

  it('limits names to players in this deal', () => {
    expect(checkTradeNote('Batherson for Eichel?', ['Batherson', 'Makar']).ok).toBe(false);
  });

  it.each([
    'We want to get four goalies. Interested?',
    'We want to get four goalies?',
    'Interested? We want four goalies?',
    'Batherson for Eichel? We want four goalies.',
  ])('rejects strategy even with only swap words: %s', (note) => {
    expect(checkTradeNote(note, PLAYERS).ok).toBe(false);
  });

  for (const note of ACCEPTED) {
    it(`accepts "${note}"`, () => {
      expect(checkTradeNote(note, PLAYERS)).toEqual({ ok: true, note });
    });
  }

  it('treats no note, an empty one and a blank one as no note', () => {
    for (const raw of [undefined, '', '   ', '\n\t'])
      expect(checkTradeNote(raw)).toEqual({ ok: true });
  });

  it('trims what it keeps', () => {
    expect(checkTradeNote('  Batherson for Eichel?  ', PLAYERS)).toEqual({
      ok: true,
      note: 'Batherson for Eichel?',
    });
  });

  it('refuses a note over the length cap, and accepts one at it', () => {
    const at = 'Straight' + ' '.repeat(TRADE_NOTE_MAX_CHARS - 13) + 'swap?';
    expect(checkTradeNote(at)).toEqual({ ok: true, note: at });
    const over = checkTradeNote(`${at}b`);
    expect(over.ok).toBe(false);
    expect(over.ok ? '' : over.problems.join()).toContain(`${TRADE_NOTE_MAX_CHARS + 1} characters`);
  });
});
