import { D } from './books.js';
import type { SpreadSnapshot } from './monitor.js';

function table(rows: string[][]) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map(row => row[i].length)));
  return rows.map(row => row.map((cell, i) => i === 0 ? cell.padEnd(widths[i]) : cell.padStart(widths[i])).join('  ').trimEnd()).join('\n');
}

const bps = (value: string) => new D(value).toFixed(2);

export function renderTable(s: SpreadSnapshot) {
  const lines = [`${s.symbol} ${s.market} | median mid ${s.medianMid ?? '—'} | best ask ${s.bestAskVenue ?? '—'} | best bid ${s.bestBidVenue ?? '—'}`];
  if (s.venues.length) {
    lines.push(table([
      ['Exchange', 'Bid', 'Ask', 'Mid', 'Spread bps', 'Mid Δ bps'],
      ...s.venues.map(v => [v.exchange, v.bestBid, v.bestAsk, v.midPrice, bps(v.spreadBps), bps(v.midDiffBps)]),
    ]));
  }
  if (s.opportunities.length) {
    lines.push('', table([
      ['Buy', 'Sell', 'Gap', 'Gap bps', 'Max base', 'Buy notional'],
      ...s.opportunities.map(p => [p.buyExchange, p.sellExchange, p.grossSpreadAbs, bps(p.grossSpreadBps),
        p.maxTradableBase, p.maxTradableNotional]),
    ]));
  } else {
    lines.push('', 'No qualifying cross-exchange opportunities.');
  }
  for (const { exchange, message } of s.errors) lines.push(`Error (${exchange}): ${message}`);
  return lines.join('\n');
}
