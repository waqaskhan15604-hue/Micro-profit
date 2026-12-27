# MicroProfit Pro — Binance Spot

A manual-only scanner for Binance public Spot market data. It never places orders and does not need an API key.

## Deploy to Vercel
1. Download and unzip this project.
2. Create a new GitHub repository named `microprofit-pro`.
3. Upload the contents of this folder (the `api` folder, `index.html`, and this README) to the repository root.
4. In Vercel choose **Add New → Project**, import `microprofit-pro`, and deploy. No environment variables or `vercel.json` are required.
5. Open the deployed URL and press **Scan Binance now**.

## What it does
- Scans liquid USDT spot pairs (24h quote volume at least $1 million).
- Uses Binance public bookTicker and order-book depth.
- Simulates a $100 market buy across asks, then sells the acquired quantity across bids.
- Estimates fees at 0.10% per side by default; edit the fee input to your actual taker rate.
- Flags last-trade vs midpoint gaps, bid/ask depth imbalance, and short-term RSI recovery candidates.
- No orders, API key, account access, withdrawals, or automatic trading.

## Important limitations
- No strategy guarantees profit.
- The immediate buy/sell calculation is a snapshot and will normally be negative after spread and fees. A displayed positive result is only a candidate and can disappear before execution.
- The scanner's price-gap and imbalance flags are not confirmed mispricings or executable arbitrage.
- RSI is a simple 1-minute indicator, not a prediction.
- The "pair discrepancy" category is represented by price-gap diagnostics, not a complete triangular-arbitrage engine. Do not treat it as a completed arbitrage route.
- Fee rate is an editable estimate; Binance fees depend on account tier, region, and discounts.
- Depth is fetched for the top 35 liquid USDT pairs, so a full scan may take several seconds and may be affected by Binance rate limits or network availability.
- The API uses Binance's public market-data-only host: https://data-api.binance.vision.
