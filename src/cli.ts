#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { once } from 'node:events';
import { fetchSpreadSnapshot, polling, selection, watchSpreads, type WatchOptions } from './monitor.js';
import { renderTable } from './table.js';
import type { Exchange, Market } from './books.js';

const help = `Usage: cross-exchange-spread-monitor [BASE/QUOTE] [options]

  --symbol BASE/QUOTE            Trading pair (default BTC/USDT)
  --market spot|perp             Market type (default spot)
  --exchange NAME                Select one exchange
  --exchanges NAME,NAME          Select gate,kucoin,coinbase,kraken,htx,hyperliquid
  --min-bps N                    Minimum directed gap in bps (inclusive)
  --watch                        Poll until interrupted
  --interval MS                  Delay between polls (default 5000, minimum 1000)
  --count N                      Stop watch after N snapshots
  --format table|json|jsonl      Output format (default table)
  --fixture                      Use deterministic offline books
  --help                         Show usage`;

function argumentsFor(args: string[]) {
  // Support signed thresholds with either "--min-bps -2" or "--min-bps=-2".
  const argv = [...args];
  const i = argv.indexOf('--min-bps');
  if (i !== -1 && /^-[.\d]/.test(argv[i + 1] ?? '')) argv.splice(i, 2, `--min-bps=${argv[i + 1]}`);
  const { values, positionals, tokens } = parseArgs({
    args: argv, allowPositionals: true, tokens: true,
    options: {
      symbol: { type: 'string' }, market: { type: 'string' }, exchange: { type: 'string' },
      exchanges: { type: 'string' }, 'min-bps': { type: 'string' }, watch: { type: 'boolean' },
      interval: { type: 'string' }, count: { type: 'string' }, format: { type: 'string' },
      fixture: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  const keys = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(keys).size !== keys.length) throw new Error('Repeated option');
  if (positionals.length + Number(values.symbol !== undefined) > 1) throw new Error('Specify one symbol');
  if (values.exchange !== undefined && values.exchanges !== undefined) throw new Error('Select one exchange option');
  if (!values.watch && (values.count !== undefined || values.interval !== undefined)) throw new Error('Count and interval require --watch');
  const format = values.format ?? 'table';
  if (!['table', 'json', 'jsonl'].includes(format)) throw new Error('Expected format table, json or jsonl');
  const venues = values.exchange !== undefined ? [values.exchange] : values.exchanges?.split(',');
  const options: WatchOptions = {
    symbol: values.symbol ?? positionals[0], market: values.market as Market | undefined,
    exchanges: venues as Exchange[] | undefined, minBps: values['min-bps'], fixture: values.fixture,
    count: values.count === undefined ? undefined : integer(values.count),
    interval: values.interval === undefined ? undefined : integer(values.interval),
  };
  selection(options);
  polling(options);
  return { options, watch: values.watch, format, help: values.help };
}

function integer(value: string) {
  if (!/^\d+$/.test(value)) throw new Error('Expected an unsigned integer');
  return Number(value);
}

async function write(output: string) {
  if (!process.stdout.write(output)) await once(process.stdout, 'drain');
}

async function main() {
  let args;
  try {
    args = argumentsFor(process.argv.slice(2));
  } catch (error) {
    console.error(`${(error as Error).message}\nUse --help for usage.`);
    return 2;
  }
  if (args.help) {
    console.log(help);
    return 0;
  }
  const { options, watch, format } = args;
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (watch) process.once('SIGINT', stop);
  let status = 0;
  let first = true;
  try {
    const snapshots = watch ? watchSpreads({ ...options, signal: controller.signal }) : [await fetchSpreadSnapshot(options)];
    if (watch && format === 'json') await write('[\n');
    for await (const s of snapshots) {
      if (s.errors.length || !s.venues.length) status = 1;
      if (format === 'table') await write(`${first ? '' : '\n'}${renderTable(s)}\n`);
      if (format === 'jsonl') await write(JSON.stringify(s) + '\n');
      if (format === 'json') await write((first ? '' : ',\n') + JSON.stringify(s, null, 2));
      first = false;
    }
    if (format === 'json') await write(watch ? '\n]\n' : '\n');
    return status;
  } finally {
    if (watch) process.removeListener('SIGINT', stop);
  }
}

main().then(status => { process.exitCode = status; }).catch(error => {
  console.error(error instanceof Error ? error.message : 'Snapshot failed');
  process.exitCode = 1;
});
