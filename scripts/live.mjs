import { exchanges, fetchSpreadSnapshot } from '../dist/index.js';

// Select native listings for coverage. Each result retains its own quote currency.
const symbols = {
  gate: ['BTC/USDT', 'BTC/USDT'],
  kucoin: ['BTC/USDT', 'BTC/USDT'],
  coinbase: ['BTC/USD', 'BTC/USDC'],
  kraken: ['BTC/USD', 'BTC/USD'],
  htx: ['BTC/USDT', 'BTC/USDT'],
  hyperliquid: ['UBTC/USDC', 'BTC/USDT'],
};

for (const [i, market] of ['spot', 'perp'].entries()) {
  await Promise.all(exchanges.map(async exchange => {
    const symbol = symbols[exchange][i];
    const { venues, errors } = await fetchSpreadSnapshot({ symbol, market, exchanges: [exchange] });
    const venue = venues[0];
    const summary = venue && {
      instrument: venue.instrument, bid: venue.bestBid, bidSize: venue.bestBidSize,
      ask: venue.bestAsk, askSize: venue.bestAskSize, fetchedAt: venue.fetchedAt,
    };
    console.log(JSON.stringify({ exchange, market, symbol, book: summary ?? null, errors }));
    if (!venue || errors.length) process.exitCode = 1;
  }));
}
