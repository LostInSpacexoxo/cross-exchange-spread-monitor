import test from 'node:test';
import assert from 'node:assert/strict';
import { RestClient as Gate } from 'gateio-api';
import { SpotClient as Kucoin } from 'kucoin-api';
import { exchanges, fetchSpreadSnapshot, watchSpreads } from 'cross-exchange-spread-monitor';

test('default fixture compares all venues in stable order', async () => {
  const snapshot = await fetchSpreadSnapshot({ fixture: true });
  assert.deepEqual(snapshot.venues.map(v => v.exchange), exchanges);
  assert.equal(snapshot.opportunities.length, 30);
  assert.deepEqual(snapshot.errors, []);
});

test('one slow venue cannot block other requests; crossed and unavailable books are isolated', async t => {
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  t.mock.method(Gate.prototype, 'getSpotOrderBook', () => slow);
  t.mock.method(Kucoin.prototype, 'getOrderBookLevel20', async () => {
    release({ bids: [['100', '2']], asks: [['101', '1']] });
    return { data: { bids: [['100', '1']], asks: [['99', '1']] } };
  });
  const result = await fetchSpreadSnapshot({ exchanges: ['gate', 'kucoin'] });
  assert.equal(result.bestBidVenue, 'gate');
  assert.equal(result.bestAskVenue, 'gate');
  assert.deepEqual(result.opportunities, []);
  assert.equal(result.errors[0].exchange, 'kucoin');
  assert.match(result.errors[0].message, /Crossed local book/);
  const none = await fetchSpreadSnapshot({ exchanges: ['gate'], symbol: 'BTC/USD', market: 'perp' });
  assert.equal(none.venues.length, 0);
  assert.equal(none.topGap, null);
  assert.match(none.errors[0].message, /BTC\/USD/);
});

test('watch stops after count and permits early cancellation', async () => {
  const options = { fixture: true, exchanges: ['gate'], count: 2, interval: 1000 };
  const snapshots = [];
  for await (const s of watchSpreads(options)) snapshots.push(s);
  assert.equal(snapshots.length, 2);
  assert.deepEqual(snapshots[0], snapshots[1]);
  const controller = new AbortController();
  const stream = watchSpreads({ ...options, signal: controller.signal });
  await stream.next();
  const waiting = stream.next();
  controller.abort();
  assert.equal((await waiting).done, true);
});

test('library rejects invalid market selection, threshold, interval and count', async () => {
  for (const options of [{ exchanges: [] }, { exchanges: ['gate', 'gate'] }, { market: 'inverse' },
    { minBps: 'NaN' }, { symbol: 'BTC' }]) {
    await assert.rejects(fetchSpreadSnapshot({ fixture: true, ...options }));
  }
  for (const options of [{ interval: 999 }, { count: 1.5 }, { count: 0 }]) {
    await assert.rejects(watchSpreads({ fixture: true, ...options }).next());
  }
});
