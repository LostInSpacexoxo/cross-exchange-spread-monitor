import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function cli(...args) {
  const child = spawnSync(process.execPath, ['--import', './test/block-network.mjs', 'dist/cli.js', ...args], { encoding: 'utf8' });
  assert.ifError(child.error);
  return child;
}

test('README contains exact captured fixture command and stdout including the final newline', () => {
  const readme = readFileSync('README.md', 'utf8');
  const match = /\x60\x60\x60sh\nnpx cross-exchange-spread-monitor (--fixture[^\n]*)\n\x60\x60\x60\n\n\x60\x60\x60text\n([\s\S]*?)\x60\x60\x60/.exec(readme);
  assert.ok(match);
  const result = cli(...match[1].split(' '));
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, match[2]);
});

test('perp JSONL watch, count, exchange list and threshold', () => {
  const result = cli('btc/usdt', '--exchanges', 'kucoin,gate', '--market', 'perp', '--min-bps', '-0.5',
    '--fixture', '--watch', '--interval', '1000', '--count', '2', '--format', 'jsonl');
  assert.equal(result.status, 0);
  const lines = result.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, 2);
  for (const s of lines) {
    assert.equal(s.symbol, 'BTC/USDT');
    assert.equal(s.market, 'perp');
    assert.deepEqual(s.venues.map(v => v.exchange), ['kucoin', 'gate']);
    assert.equal(s.opportunities.length, 1);
    assert.deepEqual(s.topGap, s.opportunities[0]);
  }
});

test('JSON document for both single snapshot and finite watch; empty threshold is success', () => {
  const options = ['--fixture', '--exchange', 'htx', '--symbol', 'ETH/USDT', '--format', 'json', '--min-bps', '10'];
  const result = cli(...options);
  assert.equal(result.status, 0);
  const s = JSON.parse(result.stdout);
  assert.equal(s.symbol, 'ETH/USDT');
  assert.deepEqual(s.opportunities, []);
  const watch = cli(...options, '--watch', '--count', '1');
  assert.equal(watch.status, 0);
  assert.deepEqual(JSON.parse(watch.stdout), [s]);
});

test('venue errors produce parsable output and status 1', () => {
  const result = cli('BTC/USD', '--market', 'perp', '--exchange', 'gate', '--format', 'json');
  assert.equal(result.status, 1);
  assert.match(JSON.parse(result.stdout).errors[0].message, /BTC\/USD/);
  const blocked = cli('--exchange', 'gate', '--format', 'jsonl');
  assert.equal(blocked.status, 1);
  assert.equal(JSON.parse(blocked.stdout).errors[0].exchange, 'gate');
});

test('malformed arguments exit 2 before polling', () => {
  for (const args of [
    ['--format', 'csv'], ['--market', 'future'], ['--exchange', 'gate,htx'], ['--exchanges', 'kucoin,'],
    ['--watch', '--interval', '999'], ['--watch', '--count', '0'], ['--count', '3'],
    ['--exchange', 'gate', '--exchanges', 'htx'], ['--exchange'], ['--min-bps', 'Infinity'],
    ['--min-bps', '1.4x'], ['--symbol', 'BTCUSD'], ['--symbol', 'BTC/USD', 'ETH/USD'],
    ['--api-key', 'placeholder'], ['--format', 'json', '--format', 'table'],
  ]) {
    const result = cli('--fixture', ...args);
    assert.equal(result.status, 2, args.join(' '));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /--help/);
  }
  assert.equal(cli('--help').status, 0);
});
