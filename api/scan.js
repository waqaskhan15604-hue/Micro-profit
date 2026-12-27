
const BASE = "https://data-api.binance.vision/api/v3";

async function get(path) {
  const response = await fetch(`${BASE}${path}`, {
    headers: { Accept: "application/json" }
  });

  if (!response.ok) {
    throw new Error(`Binance API error: HTTP ${response.status}`);
  }

  return response.json();
}

// Simulate market execution using order-book depth
function walk(levels, amount, mode) {
  let remaining = amount;
  let totalBase = 0;
  let totalQuote = 0;

  for (const [priceString, quantityString] of levels) {
    const price = Number(priceString);
    const quantity = Number(quantityString);

    if (price <= 0 || quantity <= 0) continue;

    if (mode === "buy") {
      const availableQuote = price * quantity;
      const spend = Math.min(remaining, availableQuote);

      totalBase += spend / price;
      totalQuote += spend;
      remaining -= spend;
    } else {
      const sellQuantity = Math.min(remaining, quantity);

      totalBase += sellQuantity;
      totalQuote += sellQuantity * price;
      remaining -= sellQuantity;
    }

    if (remaining <= 1e-10) break;
  }

  return {
    base: totalBase,
    quote: totalQuote,
    complete: remaining <= Math.max(1e-8, amount * 1e-6)
  };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  try {
    const capital = Math.min(
      10000,
      Math.max(10, Number(req.query.capital) || 100)
    );

    const feeInput = Number(req.query.fee);
    const fee = Math.min(
      0.02,
      Math.max(
        0,
        Number.isFinite(feeInput)
          ? feeInput / 100
          : 0.001
      )
    );

    // Fetch Binance market information
    const [tickers, books] = await Promise.all([
      get("/ticker/24hr"),
      get("/ticker/bookTicker")
    ]);

    const bookMap = new Map(
      books.map(item => [item.symbol, item])
    );

    // Select liquid USDT pairs
    const candidates = tickers
      .filter(item =>
        item.symbol.endsWith("USDT") &&
        Number(item.quoteVolume) >= 1000000
      )
      .sort(
        (a, b) =>
          Number(b.quoteVolume) - Number(a.quoteVolume)
      )
      .slice(0, 35);

    const results = await Promise.all(
      candidates.map(async ticker => {
        const book = bookMap.get(ticker.symbol);

        if (!book) return null;

        const bid = Number(book.bidPrice);
        const ask = Number(book.askPrice);

        if (!(bid > 0 && ask > bid)) return null;

        let depth;

        try {
          depth = await get(
            `/depth?symbol=${ticker.symbol}&limit=100`
          );
        } catch {
          return null;
        }

        // Simulate buying with selected capital
        const buy = walk(depth.asks, capital, "buy");

        if (!buy.complete || buy.base <= 0) return null;

        // Simulate selling the acquired quantity
        const sell = walk(depth.bids, buy.base, "sell");

        if (!sell.complete) return null;

        // Calculate actual estimated trading costs
        const buyFee = capital * fee;
        const sellFee = sell.quote * fee;

        const net =
          sell.quote -
          sellFee -
          capital -
          buyFee;

        const midpoint = (bid + ask) / 2;

        const spreadPct =
          ((ask - bid) / midpoint) * 100;

        // Actual order-book depth in USDT
        const bidUsd = depth.bids.reduce(
          (sum, level) =>
            sum + Number(level[0]) * Number(level[1]),
          0
        );

        const askUsd = depth.asks.reduce(
          (sum, level) =>
            sum + Number(level[0]) * Number(level[1]),
          0
        );

        const imbalance =
          (bidUsd - askUsd) /
          (bidUsd + askUsd || 1);

        const last = Number(ticker.lastPrice);

        const lastVsMid =
          ((last - midpoint) / midpoint) * 100;

        return {
          symbol: ticker.symbol,
          price: last,
          bid,
          ask,
          spreadPct,

          quoteVolume: Number(ticker.quoteVolume),
          changePct: Number(ticker.priceChangePercent),

          net,
          buyFee,
          sellFee,

          bidUsd,
          askUsd,
          imbalance,
          lastVsMid,

          immediateProfitable: net > 0.02,

          errorFlag: Math.abs(lastVsMid) >= 0.5,

          bookSignal: imbalance >= 0.25,

          liquidityOk:
            bidUsd >= 100 && askUsd >= 100
        };
      })
    );

    const clean = results.filter(Boolean);

    return res.status(200).json({
      exchange: "Binance Spot",

      capital,

      assumedTakerFee: fee,

      updatedAt: new Date().toISOString(),

      disclaimer:
        "Estimated profits only. Market prices, fees and liquidity can change before execution. Profit is not guaranteed.",

      rows: clean,

      counts: {
        scanned: clean.length,

        immediate: clean.filter(
          item => item.immediateProfitable
        ).length,

        errors: clean.filter(
          item => item.errorFlag
        ).length,

        imbalance: clean.filter(
          item => item.bookSignal
        ).length
      }
    });

  } catch (error) {
    return res.status(502).json({
      error: error.message || "Market data unavailable"
    });
  }
};
