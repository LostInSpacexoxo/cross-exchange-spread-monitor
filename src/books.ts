import { Decimal } from 'decimal.js';

export const exchanges = ['gate', 'kucoin', 'coinbase', 'kraken', 'htx', 'hyperliquid'] as const;
export type Exchange = (typeof exchanges)[number];
export type Market = 'spot' | 'perp';
export type Level = readonly [price: string, baseSize: string];
export interface Depth { bids: readonly Level[]; asks: readonly Level[] }
export interface TopOfBook {
  exchange: Exchange;
  market: Market;
  symbol: string;
  instrument: string;
  bestBid: string;
  bestBidSize: string;
  bestAsk: string;
  bestAskSize: string;
  fetchedAt: string;
  depth?: Depth;
}

// Isolate precision and rounding from the host application's Decimal configuration.
export const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_EVEN });

export function decimal(value: string | number, field: string) {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value))) {
    throw new Error(`Invalid decimal for ${field}`);
  }
  const parsed = new D(value);
  if (!parsed.isFinite()) throw new Error(`Invalid decimal for ${field}`);
  return parsed;
}

export function positive(value: string | number, field: string) {
  const parsed = decimal(value, field);
  if (!parsed.gt(0)) throw new Error(`${field} must be positive`);
  return parsed;
}

export function normalizeSymbol(symbol: string) {
  const normalized = symbol.toUpperCase();
  if (!/^[A-Z0-9]+\/[A-Z0-9]+$/.test(normalized)) throw new Error('Expected symbol BASE/QUOTE');
  return normalized;
}

type RawLevels = readonly (readonly (number | string)[])[];
export interface RawBook { bids: RawLevels; asks: RawLevels }

function sortSide(levels: RawLevels, multiplier: Decimal, descending: boolean): Level[] {
  if (!levels.length) throw new Error('Empty order book side');
  return levels.map(([price, size]): Level => [
    positive(price, 'price').toFixed(), positive(size, 'size').times(multiplier).toFixed(),
  ]).sort(([a], [b]) => descending ? new D(b).cmp(a) : new D(a).cmp(b));
}

export function sortedDepth(book: RawBook, multiplier: string | number = '1'): Depth {
  const factor = positive(multiplier, 'contract multiplier');
  return { bids: sortSide(book.bids, factor, true), asks: sortSide(book.asks, factor, false) };
}

export function normalizeBook(
  identity: Pick<TopOfBook, 'exchange' | 'market' | 'symbol' | 'instrument'>,
  raw: RawBook, multiplier: string | number, fetchedAt = new Date().toISOString(),
): TopOfBook {
  const sorted = sortedDepth(raw, multiplier);
  const depth = { bids: sorted.bids.slice(0, 20), asks: sorted.asks.slice(0, 20) };
  const [bestBid, bestBidSize] = depth.bids[0];
  const [bestAsk, bestAskSize] = depth.asks[0];
  if (new D(bestBid).gt(bestAsk)) throw new Error(`Crossed local book for ${identity.instrument}`);
  return { ...identity, bestBid, bestBidSize, bestAsk, bestAskSize, fetchedAt, depth };
}
