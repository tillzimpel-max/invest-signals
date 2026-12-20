// Welche Werte der Scanner anschaut.
// 1) Feste Basis-Watchlist (große, bei Trade Republic handelbare Werte mit Hebelprodukten)
// 2) Eigene Watchlist aus docs/data/watchlist.json (in der App als Admin pflegbar)
// 3) Yahoo-Screener: Tagesgewinner, aktivste Werte, Small Caps (Runner-/Penny-Kandidaten)

export const BASE_WATCHLIST = [
  // US Tech / Momentum
  'NVDA', 'PLTR', 'TSLA', 'AMD', 'MSFT', 'AAPL', 'AMZN', 'META', 'GOOGL', 'AVGO',
  'TSM', 'ARM', 'MU', 'SMCI', 'NFLX', 'CRWD', 'NET', 'SHOP', 'UBER', 'SNOW',
  'COIN', 'MSTR', 'HOOD', 'SOFI', 'RKLB', 'IONQ', 'ASTS', 'RIVN', 'NIO', 'LLY', 'NVO',
  // Deutschland
  'SAP.DE', 'RHM.DE', 'SIE.DE', 'ALV.DE', 'IFX.DE', 'DTE.DE', 'AIR.DE', 'MBG.DE', 'HAG.DE',
  // Krypto (bei Trade Republic als Krypto handelbar)
  'BTC-USD', 'ETH-USD', 'SOL-USD',
];

export const SCREENERS = [
  'day_gainers',
  'most_actives',
  'small_cap_gainers',
  'aggressive_small_caps',
  'day_losers', // für Short-/Breakdown-Ideen
];

// Für den Tagesausblick
export const MARKET_OVERVIEW = [
  { symbol: '^GSPC', name: 'S&P 500' },
  { symbol: '^IXIC', name: 'Nasdaq' },
  { symbol: '^GDAXI', name: 'DAX' },
  { symbol: 'NQ=F', name: 'Nasdaq-Future' },
  { symbol: '^VIX', name: 'VIX (Angst-Index)' },
  { symbol: 'BTC-USD', name: 'Bitcoin' },
  { symbol: 'EURUSD=X', name: 'EUR/USD' },
];
