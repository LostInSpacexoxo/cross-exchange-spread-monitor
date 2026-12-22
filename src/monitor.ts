import { setTimeout as sleep } from 'node:timers/promises';
import { analyzeSpreads, type AnalysisOptions, type SpreadAnalysis } from './analysis.js';
import { decimal, exchanges, normalizeSymbol, type Exchange, type Market, type TopOfBook } from './books.js';
import { fixtureBook } from './fixture.js';

export interface SnapshotOptions extends AnalysisOptions {
  symbol?: string;
  market?: Market;
  exchanges?: readonly Exchange[];
  fixture?: boolean;
}
export interface WatchOptions extends SnapshotOptions {
  interval?: number;
  count?: number;
  signal?: AbortSignal;
}
export interface SpreadSnapshot extends SpreadAnalysis {
  symbol: string;
  market: Market;
  errors: { exchange: Exchange; message: string }[];
}

export function selection(options: SnapshotOptions) {
  const symbol = normalizeSymbol(options.symbol ?? 'BTC/USDT');
  const market = options.market ?? 'spot';
  const selected = [...(options.exchanges ?? exchanges)];
  if (market !== 'spot' && market !== 'perp') throw new Error('Expected market spot or perp');
  if (!selected.length || new Set(selected).size !== selected.length || selected.some(e => !exchanges.includes(e))) {
    throw new Error(`Select distinct exchanges from ${exchanges.join(', ')}`);
  }
  if (options.minBps !== undefined) decimal(options.minBps, 'minBps');
  return { symbol, market, selected };
}

export function polling(options: WatchOptions) {
  const interval = options.interval ?? 5000;
  if (!Number.isSafeInteger(interval) || interval < 1000 || interval > 2147483647) {
    throw new Error('Interval must be an integer from 1000 to 2147483647 ms');
  }
  if (options.count !== undefined && (!Number.isSafeInteger(options.count) || options.count < 1)) {
    throw new Error('Count must be a positive integer');
  }
  return { interval, count: options.count ?? Infinity };
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    for (const key of ['message', 'msg', 'error', 'label'] as const) {
      if (key in error && typeof error[key as keyof typeof error] === 'string') {
        return String(error[key as keyof typeof error]);
      }
    }
    if ('body' in error && error.body && typeof error.body === 'object') {
      return errorMessage(error.body);
    }
  }
  return 'Venue request failed';
}

async function sampler(options: SnapshotOptions) {
  const { symbol, market, selected } = selection(options);
  const read = options.fixture
    ? (exchange: Exchange) => fixtureBook(exchange, market, symbol)
    : (await import('./adapters.js')).liveReader(market, symbol);
  return async (): Promise<SpreadSnapshot> => {
    const results = await Promise.allSettled(selected.map(async exchange => read(exchange)));
    const books: TopOfBook[] = [];
    const errors: SpreadSnapshot['errors'] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') books.push(result.value);
      else errors.push({ exchange: selected[index], message: errorMessage(result.reason) });
    });
    return { symbol, market, ...analyzeSpreads(books, options), errors };
  };
}

export async function fetchSpreadSnapshot(options: SnapshotOptions = {}) {
  const sample = await sampler(options);
  return sample();
}

export async function* watchSpreads(options: WatchOptions = {}): AsyncGenerator<SpreadSnapshot> {
  const { interval, count } = polling(options);
  const sample = await sampler(options);
  for (let poll = 0; poll < count && !options.signal?.aborted; poll++) {
    yield await sample();
    if (poll + 1 >= count || options.signal?.aborted) break;
    try {
      await sleep(interval, undefined, { signal: options.signal });
    } catch (error) {
      if (options.signal?.aborted) break;
      throw error;
    }
  }
}
