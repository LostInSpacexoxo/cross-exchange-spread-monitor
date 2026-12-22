import { D, normalizeBook, type Exchange, type Market } from './books.js';

const samples = {
  gate: ['99995', '100000', '0.75', '0.25'],
  kucoin: ['100015', '100020', '0.15', '0.5'],
  coinbase: ['99997', '100005', '0.8', '0.1'],
  kraken: ['99999', '100010', '1.2', '0.4'],
  htx: ['99990', '100003', '0.3', '0.22'],
  hyperliquid: ['100001', '100006', '0.05', '0.6'],
};

export function fixtureBook(exchange: Exchange, market: Market, symbol: string) {
  const [bid, ask, bidSize, askSize] = samples[exchange];
  return normalizeBook({ exchange, market, symbol, instrument: `fixture/${symbol}/${market}` }, {
    bids: [[bid, bidSize], [new D(bid).minus(5).toFixed(), '1']],
    asks: [[ask, askSize], [new D(ask).plus(5).toFixed(), '1']],
  }, '1', '2026-01-01T00:00:00.000Z');
}
