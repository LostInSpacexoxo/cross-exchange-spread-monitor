import { D, decimal, positive, sortedDepth, type Exchange, type Level, type TopOfBook } from './books.js';

export interface VenueMetrics extends TopOfBook {
  midPrice: string;
  spreadAbs: string;
  spreadBps: string;
  topBidNotional: string;
  topAskNotional: string;
  midDiffBps: string;
  depthBidVwap?: string;
  depthAskVwap?: string;
}

export interface Opportunity {
  buyExchange: Exchange;
  sellExchange: Exchange;
  grossSpreadAbs: string;
  grossSpreadBps: string;
  maxTradableBase: string;
  maxTradableNotional: string;
  crossed: boolean;
}

export interface SpreadAnalysis {
  venues: VenueMetrics[];
  medianMid: string | null;
  bestBidVenue: Exchange | null;
  bestAskVenue: Exchange | null;
  topGap: Opportunity | null;
  opportunities: Opportunity[];
}

export interface AnalysisOptions { minBps?: string }

function vwap(levels: readonly Level[]) {
  let total = new D(0);
  let quantity = new D(0);
  for (const [price, size] of levels) {
    total = total.plus(new D(price).times(size));
    quantity = quantity.plus(size);
  }
  return total.div(quantity).toFixed();
}

function metrics(book: TopOfBook): VenueMetrics {
  const bid = positive(book.bestBid, 'bestBid');
  const ask = positive(book.bestAsk, 'bestAsk');
  const bidSize = positive(book.bestBidSize, 'bestBidSize');
  const askSize = positive(book.bestAskSize, 'bestAskSize');
  if (bid.gt(ask)) throw new Error(`Crossed local book for ${book.instrument}`);
  const mid = ask.plus(bid).div(2);
  const spread = ask.minus(bid);
  const venue: VenueMetrics = {
    ...book, midPrice: mid.toFixed(), spreadAbs: spread.toFixed(),
    spreadBps: spread.times(10000).div(mid).toFixed(),
    topBidNotional: bid.times(bidSize).toFixed(), topAskNotional: ask.times(askSize).toFixed(),
    midDiffBps: '0',
  };
  if (book.depth) {
    const depth = sortedDepth(book.depth);
    if (!bid.eq(depth.bids[0][0]) || !bidSize.eq(depth.bids[0][1]) ||
        !ask.eq(depth.asks[0][0]) || !askSize.eq(depth.asks[0][1])) {
      throw new Error('Depth and top of book disagree');
    }
    venue.depth = depth;
    venue.depthBidVwap = vwap(depth.bids);
    venue.depthAskVwap = vwap(depth.asks);
  }
  return venue;
}

function gap(buy: VenueMetrics, sell: VenueMetrics): Opportunity {
  const spread = new D(sell.bestBid).minus(buy.bestAsk);
  const base = D.min(buy.bestAskSize, sell.bestBidSize);
  return {
    buyExchange: buy.exchange, sellExchange: sell.exchange, grossSpreadAbs: spread.toFixed(),
    grossSpreadBps: spread.times(10000).div(buy.bestAsk).toFixed(),
    maxTradableBase: base.toFixed(), maxTradableNotional: base.times(buy.bestAsk).toFixed(),
    crossed: spread.gt(0),
  };
}

export function analyzeSpreads(books: readonly TopOfBook[], options: AnalysisOptions = {}): SpreadAnalysis {
  const threshold = options.minBps === undefined ? undefined : decimal(options.minBps, 'minBps');
  const venues = books.map(metrics);
  if (new Set(venues.map(v => v.exchange)).size !== venues.length ||
      venues.some(v => v.symbol !== venues[0].symbol || v.market !== venues[0].market)) {
    throw new Error('Expected distinct exchanges for one symbol and market');
  }
  if (!venues.length) {
    return { venues, medianMid: null, bestBidVenue: null, bestAskVenue: null, topGap: null, opportunities: [] };
  }
  const mids = venues.map(v => new D(v.midPrice)).sort((a, b) => a.cmp(b));
  const middle = Math.floor(mids.length / 2);
  const median = mids.length % 2 ? mids[middle] : mids[middle].plus(mids[middle - 1]).div(2);
  let bestBid = venues[0];
  let bestAsk = venues[0];
  const pairs: Opportunity[] = [];
  for (const venue of venues) {
    venue.midDiffBps = new D(venue.midPrice).minus(median).times(10000).div(median).toFixed();
    if (new D(venue.bestBid).gt(bestBid.bestBid)) bestBid = venue;
    if (new D(venue.bestAsk).lt(bestAsk.bestAsk)) bestAsk = venue;
    for (const sell of venues) {
      if (venue !== sell) pairs.push(gap(venue, sell));
    }
  }
  pairs.sort((a, b) => new D(b.grossSpreadBps).cmp(a.grossSpreadBps));
  const opportunities = threshold ? pairs.filter(p => threshold.lte(p.grossSpreadBps)) : pairs;
  return {
    venues, medianMid: median.toFixed(), bestBidVenue: bestBid.exchange, bestAskVenue: bestAsk.exchange,
    topGap: opportunities[0] ?? null, opportunities,
  };
}
