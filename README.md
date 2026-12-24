# cross-exchange-spread-monitor

```sh
npm install cross-exchange-spread-monitor
# or run directly:
npx cross-exchange-spread-monitor --fixture --min-bps 1
# or install from GitHub:
npm install github:LostInSpacexoxo/cross-exchange-spread-monitor
```

Compare spot or linear perpetual books across Gate, KuCoin, Coinbase, Kraken, HTX and Hyperliquid. The Node.js 20+ ESM library and CLI use public REST endpoints, accept no API credentials and collect no telemetry.

## Try it offline

Show the six sample books and every directed gap of at least one basis point. The fixture uses synthetic instruments and a fixed timestamp for any requested pair.

```sh
npx cross-exchange-spread-monitor --fixture --min-bps 1
```

```text
BTC/USDT spot | median mid 100002.25 | best ask gate | best bid kucoin
Exchange        Bid     Ask       Mid  Spread bps  Mid Δ bps
gate          99995  100000   99997.5        0.50      -0.47
kucoin       100015  100020  100017.5        0.50       1.52
coinbase      99997  100005    100001        0.80      -0.12
kraken        99999  100010  100004.5        1.10       0.22
htx           99990  100003   99996.5        1.30      -0.57
hyperliquid  100001  100006  100003.5        0.50       0.12

Buy     Sell  Gap  Gap bps  Max base  Buy notional
gate  kucoin   15     1.50      0.15         15000
htx   kucoin   12     1.20      0.15      15000.45
```

Here, buying 0.15 BTC at Gate's ask costs 15,000 USDT. KuCoin's displayed bid covers that quantity at a price 15 USDT per BTC higher. The 1.50 bps gap is gross of fees, funding, latency and slippage.

## Live snapshots and polling

```sh
npx cross-exchange-spread-monitor BTC/USD --market spot --exchanges coinbase,kraken
npx cross-exchange-spread-monitor BTC/USDT --market perp --exchanges gate,kucoin,htx,hyperliquid --min-bps 0 --format json
npx cross-exchange-spread-monitor UBTC/USDC --exchange hyperliquid
npx cross-exchange-spread-monitor BTC/USDT --exchanges gate,kucoin --watch --interval 5000 --count 3 --format jsonl
```

| Argument | Behavior |
| --- | --- |
| `BASE/QUOTE` or `--symbol BASE/QUOTE` | Defaults to `BTC/USDT`. Symbols are case-insensitive. |
| `--market spot\|perp` | Defaults to spot. Perp selects linear perpetuals. |
| `--exchange NAME` or `--exchanges A,B` | Defaults to all six venues. Use the lowercase names in the fixture table. |
| `--min-bps N` | Keep directed opportunities with gap bps ≥ N. Accepts signed decimals. Without a threshold, all pairs appear. |
| `--watch` | Repeat until interrupted. |
| `--interval MS`, `--count N` | Watch options. Wait 5000 ms by default between completed polls, minimum 1000 ms. Count includes the first poll. |
| `--format table\|json\|jsonl` | Defaults to table. JSON emits an object for one shot or an array for a watch. JSONL emits one complete snapshot per line. |
| `--fixture` | Use deterministic in-memory books. |
| `--help` | Print usage. |

A poll requests the selected venues concurrently. Each successful book carries its own local receipt time (`fetchedAt`, ISO 8601 UTC). A watch refreshes instrument metadata every minute. A missing listing, timeout, empty side or invalid book produces a venue-specific error alongside the usable results. Exit status is **0** for success (including no qualifying gaps), **1** if any poll has a venue error or no usable venues, and **2** for malformed arguments.

### Instruments and size units

The requested base and quote identify the comparison. USD, USDT and USDC are distinct. Wrapped spot tokens use their native symbols. Choose a subset of venues when a listing is available on only some exchanges.

| Venue | Example spot | Example perp | Perp size in base units |
| --- | --- | --- | --- |
| Gate | BTC/USDT | BTC/USDT | Contract count × `quanto_multiplier` for direct USDT contracts |
| KuCoin | BTC/USDT | BTC/USDT | Contract count × `multiplier`; resolves XBT contracts from the catalog |
| Coinbase | BTC/USD | BTC/USDC | Global Derivatives linear book amounts are already in base coins |
| Kraken | BTC/USD | BTC/USD | Linear perpetual contracts × `contractSize`; resolves the XBT instrument |
| HTX | BTC/USDT | BTC/USDT | Linear swap contracts × `contract_size` |
| Hyperliquid | UBTC/USDC | BTC/USDT | One unit of the underlying per unit of book size |

Hyperliquid spot resolves both token indices to the native pair identifier. For the default crypto perp DEX, BTC uses a USDT oracle with USDC collateral. HYPE and PURR use USDC-denominated oracles. Coinbase Global Derivatives expresses linear order amounts in the underlying coin even when a contract has a smaller lot size. [Hyperliquid contract specifications](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/contract-specifications) and [Global Derivatives instrument conventions](https://docs.deribit.com/articles/intx-api-migration).

## ESM library

```js
import {
  analyzeSpreads, fetchSpreadSnapshot, watchSpreads,
} from 'cross-exchange-spread-monitor';

const sample = await fetchSpreadSnapshot({ fixture: true, minBps: '1' });
console.log(sample.topGap, sample.errors);

const ownBook = {
  exchange: 'gate', market: 'spot', symbol: 'BTC/USDT', instrument: 'BTC_USDT',
  bestBid: '99995', bestBidSize: '0.75', bestAsk: '100000', bestAskSize: '0.25',
  fetchedAt: '2026-01-01T00:00:00.000Z',
};
const comparison = analyzeSpreads([ownBook, sample.venues[1]], { minBps: '0' });
console.log(comparison.bestAskVenue, comparison.bestBidVenue);

for await (const poll of watchSpreads({ fixture: true, count: 2, interval: 1000 })) {
  console.log(poll.opportunities.length);
}
```

`analyzeSpreads` takes one normalized book per exchange for the same symbol and market. Supply financial inputs as decimal strings and sizes as base quantities. Optional `depth: { bids, asks }` contains arrays of `[price, baseSize]` strings. The calculator sorts both sides and requires the top levels to match the supplied best prices and sizes. It rejects nonpositive prices or quantities and crossed local books. A locked local book has zero spread.

| Output | Calculation |
| --- | --- |
| `midPrice`, `spreadAbs`, `spreadBps` | Mid = (bid + ask) / 2. Spread = ask − bid. Spread bps = 10,000 × spread / mid. |
| `topBidNotional`, `topAskNotional` | Side's best price × displayed base size. |
| `medianMid`, `midDiffBps` | Median of venue mids (average the two middle mids for an even count). Deviation = 10,000 × (mid − median) / median. |
| `depthBidVwap`, `depthAskVwap` | Sum of price × size divided by total size on each supplied side. Live adapters retain up to 20 levels per side. |
| `grossSpreadAbs`, `grossSpreadBps`, `crossed` | Sell bid − buy ask, scaled by 10,000 / buy ask for bps. A strictly positive gap sets `crossed` to true. |
| `maxTradableBase`, `maxTradableNotional` | Smaller of buy ask size and sell bid size, valued at the buy ask. |
| `bestAskVenue`, `bestBidVenue`, `topGap` | Lowest ask, highest bid and first qualifying ordered pair. Ties follow input order. Missing results are `null`. |

Financial calculations use decimal.js with 80 significant digits and half-even rounding. The SDK HTTP response parser preserves decimal tokens before arithmetic. JSON exposes decimal strings, and the table rounds bps to two decimal places. Opportunities use distinct venues and are sorted by descending gross spread bps. Thresholds apply before display rounding. An async watch accepts an optional `AbortSignal` and completes an in-flight poll before stopping.

## SDKs

This project uses the Siebly TypeScript SDKs because they are easy to use. Typed request and response models expose each venue's book shape and method parameters. The SDKs also handle request signing for authenticated applications and reconnect their WebSocket clients after disconnects. This monitor calls their keyless REST market-data methods.

| SDK | Package | Source |
| --- | --- | --- |
| gateio-api | [npm](https://www.npmjs.com/package/gateio-api) | [GitHub](https://github.com/sieblyio/gateio-api) |
| kucoin-api | [npm](https://www.npmjs.com/package/kucoin-api) | [GitHub](https://github.com/sieblyio/kucoin-api) |
| coinbase-api | [npm](https://www.npmjs.com/package/coinbase-api) | [GitHub](https://github.com/sieblyio/coinbase-api) |
| @siebly/kraken-api | [npm](https://www.npmjs.com/package/@siebly/kraken-api) | [GitHub](https://github.com/sieblyio/kraken-api) |
| @siebly/htx-api | [npm](https://www.npmjs.com/package/@siebly/htx-api) | [GitHub](https://github.com/sieblyio/htx-api) |
| @siebly/hyperliquid-api | [npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [GitHub](https://github.com/sieblyio/hyperliquid-api) |

## Development

From a clone, run `npm ci`, `npm run typecheck` and `npm test`. The offline suite blocks outbound connections. Run `npm run test:live` for the public REST smoke check. It requests a native spot and perpetual listing per venue and prints twelve JSON summaries with prices, sizes or venue errors.

MIT licensed.
