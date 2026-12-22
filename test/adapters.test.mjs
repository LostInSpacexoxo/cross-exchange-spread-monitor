import test from 'node:test';
import assert from 'node:assert/strict';
import { RestClient as Gate } from 'gateio-api';
import { SpotClient as KuSpot, FuturesClient as KuPerp } from 'kucoin-api';
import { CBAdvancedTradeClient as CbSpot, CBAdvancedTradeGlobalClient as CbPerp } from 'coinbase-api';
import { SpotClient as KrSpot, DerivativesClient as KrPerp } from '@siebly/kraken-api';
import { SpotClient as HtxSpot, FuturesClient as HtxPerp } from '@siebly/htx-api';
import { RestClient as Hl } from '@siebly/hyperliquid-api';
import { liveReader, parseResponse } from '../dist/adapters.js';

const book = { bids: [[98, 1], [99, 2]], asks: [[102, 3], [101, 4]] };
const objects = (price, size) => Object.fromEntries(Object.entries(book).map(([side, rows]) =>
  [side, rows.map(([p, s]) => ({ [price]: String(p), [size]: String(s) }))]));
const settle = { settle: 'usdt', contract: 'BTC_USDT' };
const testCases = [
  ['gate', 'spot', 'BTC/USDT', 'BTC_USDT', '2', '4', Gate, [
    ['getSpotOrderBook', { currency_pair: 'BTC_USDT', limit: 20 }, book],
  ]],
  ['gate', 'perp', 'BTC/USDT', 'BTC_USDT', '0.0002', '0.0004', Gate, [
    ['getFuturesContract', settle, { name: 'BTC_USDT', type: 'direct', quanto_multiplier: '0.0001' }],
    ['getFuturesOrderBook', { ...settle, limit: 20 }, objects('p', 's')],
  ]],
  ['kucoin', 'spot', 'BTC/USDT', 'BTC-USDT', '2', '4', KuSpot, [
    ['getOrderBookLevel20', { symbol: 'BTC-USDT' }, { data: book }],
  ]],
  ['kucoin', 'perp', 'BTC/USDT', 'XBTUSDTM', '0.002', '0.004', KuPerp, [
    ['getSymbols', undefined, { data: [{
      symbol: 'XBTUSDTM', baseCurrency: 'XBT', quoteCurrency: 'USDT', settleCurrency: 'USDT',
      expireDate: null, isInverse: false, status: 'Open', multiplier: 0.001,
    }] }],
    ['getPartOrderBookLevel2Depth20', { symbol: 'XBTUSDTM' }, { data: book }],
  ]],
  ['coinbase', 'spot', 'BTC/USD', 'BTC-USD', '2', '4', CbSpot, [
    ['getPublicProductBook', { product_id: 'BTC-USD', limit: 20 },
      { pricebook: { product_id: 'BTC-USD', ...objects('price', 'size') } }],
  ]],
  ['coinbase', 'perp', 'BTC/USDC', 'BTC_USDC-PERPETUAL', '2', '4', CbPerp, [
    ['getInstruments', { currency: 'USDC', kind: 'future', expired: false }, [{
      base_currency: 'BTC', quote_currency: 'USDC', settlement_currency: 'USDC',
      settlement_period: 'perpetual', instrument_type: 'linear', is_active: true,
      instrument_name: 'BTC_USDC-PERPETUAL', contract_size: 0.0001,
    }]],
    ['getOrderBook', { instrument_name: 'BTC_USDC-PERPETUAL', depth: 20 }, book],
  ]],
  ['kraken', 'spot', 'BTC/USD', 'XXBTZUSD', '2', '4', KrSpot, [
    ['getAssetPairs', { pair: 'XBTUSD' }, { result: { XXBTZUSD: { wsname: 'XBT/USD' } } }],
    ['getOrderBook', { pair: 'XXBTZUSD', count: 20 }, { result: { XXBTZUSD: book } }],
  ]],
  ['kraken', 'perp', 'BTC/USD', 'PF_XBTUSD', '0.02', '0.04', KrPerp, [
    ['getInstruments', undefined, { instruments: [
      { symbol: 'PI_XBTUSD', type: 'futures_inverse', tradeable: true, contractSize: 1 },
      { symbol: 'PF_XBTUSD', type: 'flexible_futures', tradeable: true, contractSize: 0.01 },
    ] }],
    ['getOrderbook', { symbol: 'PF_XBTUSD' }, { orderBook: book }],
  ]],
  ['htx', 'spot', 'BTC/USDT', 'btcusdt', '2', '4', HtxSpot, [
    ['getTradingSymbols', undefined, { data: [{ sc: 'btcusdt', bc: 'btc', qc: 'usdt' }] }],
    ['getMarketDepth', { symbol: 'btcusdt', type: 'step0', depth: 20 }, { tick: book }],
  ]],
  ['htx', 'perp', 'BTC/USDT', 'BTC-USDT', '0.02', '0.04', HtxPerp, [
    ['getLinearSwapContractInfo', { contract_code: 'BTC-USDT' },
      { data: [{ symbol: 'BTC', contract_code: 'BTC-USDT', contract_size: 0.01 }] }],
    ['getLinearSwapMarketDepth', { contract_code: 'BTC-USDT', type: 'step0' }, { tick: book }],
  ]],
  ['hyperliquid', 'spot', 'UBTC/USDC', '@142', '2', '4', Hl, [
    ['getSpotMetadata', undefined, {
      tokens: [{ index: 19, name: 'UBTC' }, { index: 2, name: 'USDC' }],
      universe: [{ name: '@142', tokens: [19, 2] }],
    }],
    ['getOrderBook', { coin: '@142' }, { levels: Object.values(objects('px', 'sz')) }],
  ]],
  ['hyperliquid', 'perp', 'BTC/USDT', 'BTC', '2', '4', Hl, [
    ['getPerpMetadata', undefined, { universe: [{ name: 'BTC' }] }],
    ['getOrderBook', { coin: 'BTC' }, { levels: Object.values(objects('px', 'sz')) }],
  ]],
];

for (const [exchange, market, symbol, instrument, bidSize, askSize, Client, calls] of testCases) {
  test(`${exchange} ${market} resolves the instrument and sorts and scales book levels`, async t => {
    const mocks = calls.map(([method, params, response]) =>
      t.mock.method(Client.prototype, method, async actual => {
        assert.deepEqual(actual, params);
        return response;
      }));
    const read = liveReader(market, symbol);
    const result = await read(exchange);
    assert.deepEqual([result.exchange, result.market, result.symbol, result.instrument], [exchange, market, symbol, instrument]);
    assert.deepEqual([result.bestBid, result.bestBidSize, result.bestAsk, result.bestAskSize], ['99', bidSize, '101', askSize]);
    assert.deepEqual(result.depth.bids.map(level => level[0]), ['99', '98']);
    await read(exchange);
    assert.deepEqual(mocks.map(mock => mock.mock.callCount()), calls.map((_, i) => i === calls.length - 1 ? 2 : 1));
  });
}

test('retains decimal tokens from SDK HTTP responses before JavaScript can round them', () => {
  assert.deepEqual(parseResponse('{"bids":[[99.000000000000000000001,9007199254740993]],"index":2}'),
    { bids: [['99.000000000000000000001', '9007199254740993']], index: 2 });
});

test('missing multipliers, inverse contracts, wrong quotes and wrapped-token substitutions fail', async t => {
  const mock = t.mock.method(Gate.prototype, 'getFuturesContract', async () => ({ name: 'BTC_USDT', type: 'direct' }));
  await assert.rejects(liveReader('perp', 'BTC/USDT')('gate'), /multiplier/);
  mock.mock.mockImplementation(async () => ({ name: 'BTC_USDT', type: 'inverse', quanto_multiplier: '1' }));
  await assert.rejects(liveReader('perp', 'BTC/USDT')('gate'), /No matching/);
  await assert.rejects(liveReader('perp', 'BTC/USD')('gate'), /No matching/);
  t.mock.method(Hl.prototype, 'getSpotMetadata', async () => testCases[10][7][0][2]);
  await assert.rejects(liveReader('spot', 'BTC/USDC')('hyperliquid'), /No matching/);
});

test('Gate requests fractional contract counts and preserves ticks through SDK HTTP parsing', async t => {
  const { default: axios } = await import('axios');
  let requests = 0;
  const previous = axios.defaults.adapter;
  t.after(() => { axios.defaults.adapter = previous; });
  axios.defaults.adapter = async config => {
    requests++;
    assert.equal(config.headers.get('X-Gate-Size-Decimal'), '1');
    assert.equal(config.method, 'get');
    const data = config.url.endsWith('/contracts/BTC_USDT')
      ? '{"name":"BTC_USDT","type":"direct","quanto_multiplier":"0.001"}'
      : '{"bids":[{"p":"99","s":0.1234567890123456789}],"asks":[{"p":"100","s":"2.55"}]}';
    return { data, status: 200, headers: {}, config };
  };
  const s = await liveReader('perp', 'BTC/USDT')('gate');
  assert.equal(requests, 2);
  assert.equal(s.bestBidSize, '0.0001234567890123456789');
  assert.equal(s.bestAskSize, '0.00255');
});

test('Hyperliquid preserves native case when resolving a normalized ticker', async t => {
  t.mock.method(Hl.prototype, 'getPerpMetadata', async () => ({ universe: [{ name: 'kPEPE' }] }));
  t.mock.method(Hl.prototype, 'getOrderBook', async ({ coin }) => {
    assert.equal(coin, 'kPEPE');
    return { levels: [[{ px: '0.01', sz: '4' }], [{ px: '0.02', sz: '8' }]] };
  });
  const result = await liveReader('perp', 'KPEPE/USDT')('hyperliquid');
  assert.equal(result.instrument, 'kPEPE');
  assert.equal(result.bestBidSize, '4');
});
