const BASE = "https://data-api.binance.vision/api/v3";
const FEE = 0.001; // default taker fee estimate: 0.10% per side; user can change in UI


async function get(path) {
  const r = await fetch(`${BASE}${path}`, { headers: { "Accept": "application/json" } });
  if (!r.ok) throw new Error(`Binance returned HTTP ${r.status} for ${path}`);
  return r.json();
}
function walk(levels, amount, mode) {
  // mode=buy: amount is quote currency to spend; mode=sell: amount is base quantity
  let remaining = amount, totalBase = 0, totalQuote = 0;
  for (const [ps, qs] of levels) {
    const p = Number(ps), q = Number(qs);
    if (!(p > 0 && q > 0)) continue;
    if (mode === "buy") {
      const spend = Math.min(remaining, p*q);
      totalBase += spend/p; totalQuote += spend; remaining -= spend;
    } else {
      const qty = Math.min(remaining, q);
      totalBase += qty; totalQuote += qty*p; remaining -= qty;
    }
    if (remaining <= 1e-10) break;
  }
  return { base: totalBase, quote: totalQuote, complete: remaining <= Math.max(1e-8, amount*1e-6) };
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const capital = Math.min(10000, Math.max(10, Number(req.query.capital) || 100));
    const fee = Math.min(0.02, Math.max(0, Number(req.query.fee) / 100 || 0.001));
    const [tickers, books] = await Promise.all([
      get("/ticker/24hr"),
      get("/ticker/bookTicker")
    ]);
    const bookMap = new Map(books.map(x => [x.symbol, x]));
    const candidates = tickers
      .filter(t => t.symbol.endsWith("USDT") && Number(t.quoteVolume) >= 1000000)
      .sort((a,b) => Number(b.quoteVolume)-Number(a.quoteVolume))
      .slice(0, 35);
    const rows = await Promise.all(candidates.map(async t => {
      const b = bookMap.get(t.symbol);
      if (!b) return null;
      const bid = Number(b.bidPrice), ask = Number(b.askPrice);
      if (!(bid > 0 && ask > bid)) return null;
      let depth;
      try { depth = await get(`/depth?symbol=${t.symbol}&limit=100`); }
      catch { return null; }
      const buy = walk(depth.asks, capital, "buy");
      if (!buy.complete || buy.base <= 0) return null;
      const sell = walk(depth.bids, buy.base, "sell");
      if (!sell.complete) return null;
      const buyFee = CAPITAL * FEE;
      const sellFee = sell.quote * FEE;
      const net = sell.quote - sellFee - CAPITAL - buyFee;
      const mid = (bid + ask)/2;
      const spreadPct = ((ask-bid)/mid)*100;
      const bidUsd = bid * depth.bids.reduce((s,l)=>s+Number(l[1]),0);
      const askUsd = ask * depth.asks.reduce((s,l)=>s+Number(l[1]),0);
      const imbalance = (bidUsd-askUsd)/(bidUsd+askUsd || 1);
      const last = Number(t.lastPrice);
      const lastVsMid = ((last-mid)/mid)*100;
      return {
        symbol:t.symbol, price:last, bid, ask, spreadPct,
        quoteVolume:Number(t.quoteVolume), changePct:Number(t.priceChangePercent),
        net, buyFee, sellFee, bidUsd, askUsd, imbalance, lastVsMid,
        immediateProfitable: net > 0.02,
        errorFlag: Math.abs(lastVsMid) >= 0.5,
        bookSignal: imbalance >= 0.25,
        liquidityOk: bidUsd >= 100 && askUsd >= 100
      };
    }));
    const clean = rows.filter(Boolean);
    res.status(200).json({
      exchange:"Binance Spot", capital, assumedTakerFee:fee,
      updatedAt:new Date().toISOString(),
      disclaimer:"Estimates only. Public order-book snapshots can change before execution. Fees vary by account and BNB settings.",
      rows:clean,
      counts:{
        scanned:clean.length,
        immediate:clean.filter(x=>x.immediateProfitable).length,
        errors:clean.filter(x=>x.errorFlag).length,
        imbalance:clean.filter(x=>x.bookSignal).length
      }
    });
  } catch(e) {
    res.status(502).json({error:e.message || "Market data unavailable"});
  }
};