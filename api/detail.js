const BASE = "https://data-api.binance.vision/api/v3";
async function get(path) {
  const r = await fetch(`${BASE}${path}`, {headers:{"Accept":"application/json"}});
  if (!r.ok) throw new Error(`Binance returned HTTP ${r.status}`);
  return r.json();
}
module.exports = async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  try {
    const symbol = String(req.query.symbol || "").toUpperCase();
    if (!/^[A-Z0-9]{5,20}$/.test(symbol) || !symbol.endsWith("USDT")) {
      return res.status(400).json({error:"Invalid USDT spot symbol"});
    }
    const [klines, depth] = await Promise.all([
      get(`/klines?symbol=${symbol}&interval=1m&limit=60`),
      get(`/depth?symbol=${symbol}&limit=100`)
    ]);
    const closes = klines.map(k=>Number(k[4]));
    let gains=0, losses=0;
    for(let i=closes.length-14;i<closes.length;i++){
      const d=closes[i]-closes[i-1];
      if(d>0) gains+=d; else losses-=d;
    }
    const rs = losses===0 ? 100 : gains/losses;
    const rsi = 100-(100/(1+rs));
    const bidUsd = depth.bids.slice(0,20).reduce((s,l)=>s+Number(l[0])*Number(l[1]),0);
    const askUsd = depth.asks.slice(0,20).reduce((s,l)=>s+Number(l[0])*Number(l[1]),0);
    const imbalance=(bidUsd-askUsd)/(bidUsd+askUsd || 1);
    const first=closes[0], last=closes[closes.length-1];
    const momentumPct=(last/first-1)*100;
    res.status(200).json({
      symbol,rsi,imbalance,momentumPct,bidUsd,askUsd,
      recoverySignal:rsi<32 && momentumPct>-0.8,
      pressureSignal:imbalance>0.25,
      note:"RSI and order-book imbalance are indicators, not proof of a rebound or profit."
    });
  } catch(e) { res.status(502).json({error:e.message || "Detail data unavailable"}); }
};