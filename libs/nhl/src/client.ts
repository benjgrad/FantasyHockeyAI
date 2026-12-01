/**
 * Minimal client for the NHL's public stats API (§11.1). No authentication.
 *
 * Every read pages by `start` offset until it holds the response's own `total` (D-046).
 * `limit=-1` once returned a whole result set in one response [V 2026-09-24, 2026-10-02]; by
 * 2026-12-01 it is capped at 100 rows like an explicit `limit` [V], which silently cut season
 * reports to 100 players and failed every per-game pull. We still ask for `limit=-1`, so if the
 * API honours it again a read is one request; nothing assumes a page size.
 */
const BASE = 'https://api.nhle.com/stats/rest/en';

export interface NhlResponse<T> {
  data: T[];
  total: number;
}

export class NhlApiError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'NhlApiError';
  }
}

export interface FetchOptions {
  /** Cancellable per-attempt timeout. Never a Promise.race (§24.6). */
  timeoutMs?: number;
  attempts?: number;
  /** Pause between pages of one report, to stay under the API's burst limit. Default 200. */
  pageDelayMs?: number;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A hard ceiling on pages per read: 500 × 100 rows is far beyond any window we ask for. */
const MAX_PAGES = 500;

interface ReportQuery<T> {
  path: string;
  isGame: boolean;
  cayenne: string;
  /** Properties to order by, so offset pages neither skip nor repeat rows [V 2026-12-01]. */
  sort: string[];
  /** Identity of a row; a row seen on two pages is kept once. */
  key: (row: T) => string;
}

function reportUrl(q: Omit<ReportQuery<never>, 'key'>, start: number): string {
  const sort = JSON.stringify(q.sort.map((property) => ({ property, direction: 'ASC' })));
  return (
    `${BASE}/${q.path}?isAggregate=false&isGame=${q.isGame}&start=${start}&limit=-1` +
    `&sort=${encodeURIComponent(sort)}&cayenneExp=${encodeURIComponent(q.cayenne)}`
  );
}

/**
 * Every row of a report, page by page. A result short of its own `total` (a page that comes back
 * empty early, or rows lost to an unstable order) is an error, never a silently partial history.
 */
async function fetchAll<T>(q: ReportQuery<T>, opts: FetchOptions): Promise<NhlResponse<T>> {
  const rows = new Map<string, T>();
  let start = 0;
  let total = 0;
  let url = reportUrl(q, start);
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page > 0 && (opts.pageDelayMs ?? 200) > 0) await sleep(opts.pageDelayMs ?? 200);
    url = reportUrl(q, start);
    const res = await fetchReport<T>(url, opts);
    total = res.total;
    for (const row of res.data) rows.set(q.key(row), row);
    start += res.data.length;
    if (start >= total) {
      if (rows.size !== total) {
        throw new NhlApiError(`got ${rows.size} of ${total} rows after paging`, url);
      }
      return { data: [...rows.values()], total };
    }
    if (res.data.length === 0) {
      throw new NhlApiError(`paging stalled at ${rows.size} of ${total} rows`, url);
    }
  }
  throw new NhlApiError(`gave up after ${MAX_PAGES} pages at ${rows.size} of ${total} rows`, url);
}

/** A season report for the regular season (`gameTypeId=2`): one row per player. */
export async function getReport<T extends { playerId: number }>(
  path: string,
  seasonId: string,
  opts: FetchOptions = {},
): Promise<NhlResponse<T>> {
  return fetchAll<T>(
    {
      path,
      isGame: false,
      cayenne: `seasonId=${seasonId} and gameTypeId=2`,
      sort: ['playerId'],
      key: (r) => String(r.playerId),
    },
    opts,
  );
}

/**
 * Every row of a per-game report (`isGame=true`: one row per player per game) matching a
 * cayenne filter. Retries per page on network errors, 5xx and 429; a 4xx is our bug.
 */
export async function getGameRows<T extends { playerId: number; gameId: number }>(
  path: string,
  cayenne: string,
  opts: FetchOptions = {},
): Promise<T[]> {
  const res = await fetchAll<T>(
    {
      path,
      isGame: true,
      cayenne,
      sort: ['gameId', 'playerId'],
      key: (r) => `${r.playerId}:${r.gameId}`,
    },
    opts,
  );
  return res.data;
}

async function fetchReport<T>(url: string, opts: FetchOptions): Promise<NhlResponse<T>> {
  const { timeoutMs = 30_000, attempts = 3, fetchImpl = fetch } = opts;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) {
        if (res.status === 429) {
          // Rate limited: wait as asked (or back off) and try again; it is not our bug.
          lastError = new NhlApiError('NHL API returned 429', url, 429);
          const after = Number(res.headers.get('retry-after'));
          if (attempt < attempts)
            await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : 5000 * attempt);
          continue;
        }
        if (res.status < 500) {
          throw new NhlApiError(`NHL API returned ${res.status}`, url, res.status);
        }
        lastError = new NhlApiError(`NHL API returned ${res.status}`, url, res.status);
      } else {
        const body = (await res.json()) as NhlResponse<T>;
        if (!Array.isArray(body.data)) {
          throw new NhlApiError('response had no data array', url);
        }
        return body;
      }
    } catch (err) {
      if (
        err instanceof NhlApiError &&
        err.status !== undefined &&
        err.status < 500 &&
        err.status !== 429
      ) {
        throw err;
      }
      lastError = err;
    }
    if (attempt < attempts) await sleep(Math.min(2000, 250 * 2 ** (attempt - 1)));
  }
  throw new NhlApiError(`NHL API failed after ${attempts} attempts: ${String(lastError)}`, url);
}

/** "ARI,EDM" for a traded player: the last entry is where he ended up. */
export function currentTeam(teamAbbrevs: string | undefined): string {
  if (!teamAbbrevs) return 'UNK';
  const parts = teamAbbrevs
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.at(-1) ?? 'UNK';
}
