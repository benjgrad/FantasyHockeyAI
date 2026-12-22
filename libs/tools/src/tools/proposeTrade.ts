import { z } from 'zod';
import type { ToolResult } from '@fha/llm';
import { defineTool } from '../context.js';
import { rejectAttempt, submitProposal, type ProposalResult } from '../submit.js';
import { checkTradeNote } from '../tradeNote.js';
import { assessTrade, describeEvaluation, tradeSides } from './trades.js';

/**
 * Trade propose tools. The partner's key comes from resolving his team *name* (P8), the expected
 * gain from evaluateTrade's own maths, and a response's players from the pending trade itself.
 * The model supplies intent and an optional note; code supplies every value the gate reads, and
 * refuses a note that would give away our model, numbers or strategy (D-048, `tradeNote.ts`).
 */

const Reason = z
  .string()
  .min(1)
  .describe(
    'Why, citing the evaluateTrade figures. For Ben only: this is where the analysis goes.',
  );

const NOTE_RULES =
  "Usually leave it out: the offer speaks for itself. If you add one, make it one short casual question about this deal, manager to manager (e.g. 'Batherson for Eichel?' or 'Would you do two centres for Caufield?'): no greeting or sign-off, no manager names, no critique of his roster, no stats or sales pitch, and never our model, numbers, values or strategy. Use only the players in the swap and simple trade wording. If refused, retry without a note.";

const Note = z
  .string()
  .optional()
  .describe(`Optional question for the other manager (200 characters max). Usually omit it.`);

export const proposeTrade = defineTool({
  name: 'proposeTrade',
  description:
    'Propose a trade to another team, named as getLeagueContext lists it. give = our playerKeys, get = theirs. Call evaluateTrade first and propose only a gain for us. The note is optional and goes to the other manager as written. ' +
    NOTE_RULES,
  input: z.object({
    partnerTeamName: z.string().min(1),
    give: z.array(z.string()).min(1).max(4),
    get: z.array(z.string()).min(1).max(4),
    note: Note,
    reason: Reason,
  }),
  risk: 'propose',
  execute: async (input, ctx): Promise<ToolResult<ProposalResult>> => {
    const a = assessTrade(ctx.view, input.partnerTeamName, input.give, input.get);
    if (!a.ok) return rejectAttempt(ctx, 'tradePropose', [a.error]);
    const names = [...input.give, ...input.get].map((key) => ctx.view.player(key)?.name ?? '');
    const note = checkTradeNote(input.note, names);
    if (!note.ok) return rejectAttempt(ctx, 'tradePropose', note.problems);
    const res = await submitProposal(ctx, 'proposeTrade', input.reason, {
      kind: 'tradePropose',
      partnerTeamKey: a.value.team.teamKey,
      give: input.give,
      get: input.get,
      ...(note.note === undefined ? {} : { note: note.note }),
      expectedGain: a.value.evaluation.deltaUs,
    });
    return res.ok
      ? { ...res, summary: `${res.summary ?? ''}\n${describeEvaluation(a.value)}` }
      : res;
  },
});

export const proposeTradeResponse = defineTool({
  name: 'proposeTradeResponse',
  description:
    'Accept or reject a pending trade offered to us, by its transactionKey from getPendingTrades. Evaluate it with evaluateTrade first; accept only a gain for us. The note is optional and goes to the other manager as written. ' +
    NOTE_RULES,
  input: z.object({
    transactionKey: z.string().min(1),
    action: z.enum(['accept', 'reject']),
    note: Note,
    reason: Reason,
  }),
  risk: 'propose',
  execute: async (input, ctx): Promise<ToolResult<ProposalResult>> => {
    const { view } = ctx;
    const offered = view.pendingTradesForUs().filter((t) => t.tradeeTeamKey === view.teamKey);
    const t = offered.find((x) => x.transactionKey === input.transactionKey);
    if (t === undefined) {
      const keys = offered.map((x) => x.transactionKey).join(', ') || 'none';
      return rejectAttempt(ctx, 'tradeRespond', [
        `${input.transactionKey} is not a pending trade offered to us (offered: ${keys}). Call getPendingTrades.`,
      ]);
    }
    const sides = tradeSides(view, t);
    const names = [...sides.give, ...sides.get].map((key) => view.player(key)?.name ?? '');
    const note = checkTradeNote(input.note, names);
    if (!note.ok) return rejectAttempt(ctx, 'tradeRespond', note.problems);
    return submitProposal(ctx, 'proposeTradeResponse', input.reason, {
      kind: 'tradeRespond',
      transactionKey: t.transactionKey,
      action: input.action,
      ...sides,
      ...(note.note === undefined ? {} : { note: note.note }),
    });
  },
});
