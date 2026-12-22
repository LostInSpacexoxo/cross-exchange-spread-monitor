import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpreads } from '../dist/index.js';

const book = (exchange, bestBid, bestAsk) => ({
  exchange, market: 'spot', symbol: 'BTC/USDT', instrument: 'BTC_USDT',
  bestBid, bestBidSize: '0.125', bestAsk, bestAskSize: '0.52', fetchedAt: '2026-01-01T00:00:00.000Z',
});

test('directed gaps use the buy ask, base liquidity and median mid', () => {
  const a = book('gate', '99', '100');
  const b = book('htx', '100.25', '100.75');
  const result = analyzeSpreads([a, b]);
  assert.equal(result.bestAskVenue, 'gate');
  assert.equal(result.bestBidVenue, 'htx');
  assert.equal(result.medianMid, '100');
  assert.deepEqual(result.topGap, {
    buyExchange: 'gate', sellExchange: 'htx', grossSpreadAbs: '0.25', grossSpreadBps: '25',
    maxTradableBase: '0.125', maxTradableNotional: '12.5', crossed: true,
  });
  assert.equal(result.opportunities[1].crossed, false);
  assert.equal(result.venues[0].midDiffBps, '-50');
  assert.equal(result.venues[0].topBidNotional, '12.375');
  assert.equal(result.venues[0].topAskNotional, '52');
  assert.deepEqual(analyzeSpreads([a, b], { minBps: '25' }).opportunities, [result.topGap]);
  assert.equal(analyzeSpreads([a, b], { minBps: '25.00001' }).opportunities.length, 0);
});

test('exact decimal ticks, locked books, median of three and no self trades', () => {
  const a = book('gate', '9999.00000000000000000001', '9999.00000000000000000003');
  const b = book('htx', '10000', '10000');
  const c = book('kraken', '10100', '10100');
  const result = analyzeSpreads([a, b, c]);
  assert.equal(result.venues[0].spreadAbs, '0.00000000000000000002');
  assert.equal(result.venues[0].midPrice, '9999.00000000000000000002');
  assert.equal(result.medianMid, '10000');
  assert.equal(result.venues[1].spreadBps, '0');
  assert.equal(result.opportunities.length, 6);
  assert.equal(analyzeSpreads([a]).topGap, null);
  const tie = analyzeSpreads([b, { ...b, exchange: 'gate' }]);
  assert.equal(tie.topGap.crossed, false);
});

test('validates books, units and optional sorted depth; reports size-weighted prices', () => {
  const a = book('gate', '99', '100');
  const depth = { bids: [['98', '0.125'], ['99', '0.125']], asks: [['100', '0.52']] };
  const [venue] = analyzeSpreads([{ ...a, depth }]).venues;
  assert.equal(venue.depthBidVwap, '98.5');
  assert.equal(venue.depthAskVwap, '100');
  assert.deepEqual(venue.depth.bids[0], ['99', '0.125']);
  for (const patch of [{ bestBid: '101' }, { bestAskSize: '0' }, { bestBid: 'Infinity' },
    { bestBidSize: '-1' }, { depth: { ...depth, asks: [['90', '1']] } }]) {
    assert.throws(() => analyzeSpreads([{ ...a, ...patch }]));
  }
  assert.throws(() => analyzeSpreads([a, a]));
  for (const patch of [{ market: 'perp' }, { symbol: 'BTC/USD' }]) {
    assert.throws(() => analyzeSpreads([a, { ...a, ...patch, exchange: 'htx' }]));
  }
});
