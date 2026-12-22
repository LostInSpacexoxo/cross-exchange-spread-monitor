import { RestClient as Gate } from 'gateio-api';
import { SpotClient as KucoinSpot, FuturesClient as KucoinPerp } from 'kucoin-api';
import { CBAdvancedTradeClient, CBAdvancedTradeGlobalClient } from 'coinbase-api';
import { SpotClient as KrakenSpot, DerivativesClient } from '@siebly/kraken-api';
import { SpotClient as HtxSpot, FuturesClient as HtxPerp } from '@siebly/htx-api';
import { RestClient as Hyperliquid } from '@siebly/hyperliquid-api';
import { parse } from 'lossless-json';
import { normalizeBook, type Exchange, type Market, type RawBook } from './books.js';

// Keep price/size JSON tokens lossless, including on venues that send bare numbers.
// Small integer metadata (e.g. spot token indices) retains the SDK's native type.
export function parseResponse(body: string) {
  return parse(body, null, token => {
    if (/^-?\d+$/.test(token) && Number.isSafeInteger(Number(token))) return Number(token);
    return token;
  });
}
const network = { timeout: 10000, transformResponse: [parseResponse] };

interface Listing { instrument: string; read: () => Promise<RawBook>; multiplier: string | number }
function listing(instrument: string, read: () => Promise<RawBook>, multiplier: string | number = '1'): Listing {
  return { instrument, read, multiplier };
}
function unavailable(base: string, quote: string): never {
  throw new Error(`No matching market for ${base}/${quote}`);
}
function levels<T>(book: { bids: readonly T[]; asks: readonly T[] }, convert: (row: T) => (string | number)[]) {
  return { bids: book.bids.map(convert), asks: book.asks.map(convert) };
}

async function gate(market: Market, base: string, quote: string) {
  const instrument = `${base}_${quote}`;
  if (market === 'spot') {
    const client = new Gate({}, network);
    return listing(instrument, () => client.getSpotOrderBook({ currency_pair: instrument, limit: 20 }));
  }
  if (quote !== 'USDT') return unavailable(base, quote);
  // Gate truncates fractional contract sizes unless this header is set.
  const client = new Gate({}, {
    ...network,
    transformRequest: [(body, headers) => {
      headers.set('X-Gate-Size-Decimal', '1');
      return body;
    }],
  });
  const params = { settle: 'usdt', contract: instrument } as const;
  const meta = await client.getFuturesContract(params);
  if (meta.name !== instrument || meta.type !== 'direct') return unavailable(base, quote);
  if (meta.quanto_multiplier == null) throw new Error('Missing Gate contract multiplier');
  return listing(instrument, async () => {
    const book = await client.getFuturesOrderBook({ ...params, limit: 20 });
    return levels(book, row => [row.p, row.s]);
  }, meta.quanto_multiplier);
}

const bitcoinAlias = (asset: string) => asset === 'XBT' ? 'BTC' : asset;

async function kucoin(market: Market, base: string, quote: string) {
  if (market === 'spot') {
    const symbol = `${base}-${quote}`;
    const client = new KucoinSpot({}, network);
    return listing(symbol, async () => (await client.getOrderBookLevel20({ symbol })).data);
  }
  const client = new KucoinPerp({}, network);
  const { data } = await client.getSymbols();
  const contract = data.find(c => bitcoinAlias(c.baseCurrency) === base && c.quoteCurrency === quote &&
    c.settleCurrency === quote && c.expireDate === null && c.isInverse === false && c.status === 'Open');
  if (!contract) return unavailable(base, quote);
  if (contract.multiplier == null) throw new Error('Missing KuCoin contract multiplier');
  return listing(contract.symbol, async () =>
    (await client.getPartOrderBookLevel2Depth20({ symbol: contract.symbol })).data, contract.multiplier);
}

async function coinbase(market: Market, base: string, quote: string) {
  if (market === 'spot') {
    const client = new CBAdvancedTradeClient({}, network);
    const instrument = `${base}-${quote}`;
    return listing(instrument, async () => {
      const { pricebook } = await client.getPublicProductBook({ product_id: instrument, limit: 20 });
      if (pricebook.product_id !== instrument) return unavailable(base, quote);
      return levels(pricebook, row => [row.price, row.size]);
    });
  }
  const client = new CBAdvancedTradeGlobalClient({}, network);
  const instruments = await client.getInstruments({ currency: quote, kind: 'future', expired: false });
  const contract = instruments.find(c => c.base_currency === base && c.quote_currency === quote &&
    c.settlement_currency === quote && c.settlement_period === 'perpetual' && c.is_active &&
    (c.instrument_type ?? c.future_type) === 'linear');
  if (!contract) return unavailable(base, quote);
  // Global Derivatives linear book amounts are already in the base currency.
  return listing(contract.instrument_name, () =>
    client.getOrderBook({ instrument_name: contract.instrument_name, depth: 20 }));
}

async function kraken(market: Market, base: string, quote: string) {
  if (market === 'spot') {
    const client = new KrakenSpot({}, network);
    const pair = `${base === 'BTC' ? 'XBT' : base}${quote === 'BTC' ? 'XBT' : quote}`;
    const metadata = await client.getAssetPairs({ pair });
    const asset = Object.entries(metadata.result).find(([, info]) =>
      info.wsname?.split('/').map(bitcoinAlias).join('/') === `${base}/${quote}`);
    if (!asset) return unavailable(base, quote);
    const [instrument] = asset;
    return listing(instrument, async () => {
      const { result } = await client.getOrderBook({ pair: instrument, count: 20 });
      if (!result[instrument]) return unavailable(base, quote);
      return result[instrument];
    });
  }
  const client = new DerivativesClient({}, network);
  const { instruments } = await client.getInstruments();
  const contract = instruments.find(c => c.tradeable && c.type === 'flexible_futures' &&
    [`PF_${base}${quote}`, `PF_${base === 'BTC' ? 'XBT' : base}${quote}`].includes(c.symbol.toUpperCase()));
  if (!contract) return unavailable(base, quote);
  if (contract.contractSize == null) throw new Error('Missing Kraken contract size');
  return listing(contract.symbol, async () =>
    (await client.getOrderbook({ symbol: contract.symbol })).orderBook, contract.contractSize);
}

async function htx(market: Market, base: string, quote: string) {
  if (market === 'spot') {
    const client = new HtxSpot({}, network);
    const { data } = await client.getTradingSymbols();
    const pair = data.find(p => p.bc.toUpperCase() === base && p.qc.toUpperCase() === quote);
    if (!pair) return unavailable(base, quote);
    return listing(pair.sc, async () => (await client.getMarketDepth({ symbol: pair.sc, type: 'step0', depth: 20 })).tick);
  }
  const client = new HtxPerp({}, network);
  const contract_code = `${base}-${quote}`;
  const { data } = await client.getLinearSwapContractInfo({ contract_code });
  const contract = data.find(c => c.contract_code === contract_code && c.symbol === base);
  if (!contract) return unavailable(base, quote);
  if (contract.contract_size == null) throw new Error('Missing HTX contract size');
  return listing(contract_code, async () =>
    (await client.getLinearSwapMarketDepth({ contract_code, type: 'step0' })).tick, contract.contract_size);
}

async function hyperliquid(market: Market, base: string, quote: string) {
  const client = new Hyperliquid({}, network);
  let coin = base;
  if (market === 'spot') {
    const meta = await client.getSpotMetadata();
    const tokens = new Map(meta.tokens.map(t => [t.index, t.name.toUpperCase()]));
    const pair = meta.universe.find(p => tokens.get(p.tokens[0]) === base && tokens.get(p.tokens[1]) === quote);
    if (!pair) return unavailable(base, quote);
    coin = pair.name;
  } else {
    // Default crypto perp DEX: oracle denomination and collateral can differ.
    const denomination = ['PURR', 'HYPE'].includes(base) ? 'USDC' : 'USDT';
    if (quote !== denomination) return unavailable(base, quote);
    const meta = await client.getPerpMetadata();
    const asset = meta.universe.find(c => c.name.toUpperCase() === base && !c.isDelisted);
    if (!asset) return unavailable(base, quote);
    coin = asset.name;
  }
  return listing(coin, async () => {
    const { levels: [bids, asks] } = await client.getOrderBook({ coin });
    return levels({ bids, asks }, row => [row.px, row.sz]);
  });
}

const adapters = { gate, kucoin, coinbase, kraken, htx, hyperliquid };

// A poll session has a fixed symbol and market. Refresh instrument specifications
// periodically while always reading a new order book for each sample.
export function liveReader(market: Market, symbol: string) {
  const [base, quote] = symbol.split('/');
  const cache = new Map<Exchange, { listing: Listing; expires: number }>();
  return async (exchange: Exchange) => {
    let entry = cache.get(exchange);
    if (!entry || entry.expires <= Date.now()) {
      const resolved = await adapters[exchange](market, base, quote);
      entry = { listing: resolved, expires: Date.now() + 60000 };
      cache.set(exchange, entry);
    }
    const { instrument, read, multiplier } = entry.listing;
    const book = await read();
    return normalizeBook({ exchange, market, symbol, instrument }, book, multiplier);
  };
}
