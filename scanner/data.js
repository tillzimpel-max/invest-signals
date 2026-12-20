// Kostenlose Datenquellen:
//  - Yahoo Finance (inoffiziell, über das npm-Paket yahoo-finance2): Kurse, Geld/Brief, Volumen,
//    Tageshistorie, Float, Analysten-Kursziele, Termine, News
//  - SEC EDGAR (offiziell, kostenlos): Kapitalerhöhungs-Filings (Verwässerungs-Warnung)
import YahooFinance from 'yahoo-finance2';

const yf = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
const NOVALIDATE = { validateResult: false };
const SEC_UA = process.env.SEC_USER_AGENT || 'invest-signals private-use contact@example.com';

export async function screenerSymbols(scrId, count = 25) {
  try {
    const r = await yf.screener(scrId, { count }, NOVALIDATE);
    return (r?.quotes || []).map((q) => q.symbol).filter(Boolean);
  } catch (e) {
    console.warn(`Screener ${scrId} fehlgeschlagen:`, e.message);
    return [];
  }
}

export async function quotes(symbols) {
  const out = new Map();
  for (let i = 0; i < symbols.length; i += 40) {
    const chunk = symbols.slice(i, i + 40);
    try {
      const r = await yf.quote(chunk, {}, NOVALIDATE);
      for (const q of [].concat(r || [])) if (q?.symbol) out.set(q.symbol, q);
    } catch (e) {
      console.warn('Quote-Abruf fehlgeschlagen:', e.message);
    }
  }
  return out;
}

// ~3 Jahre Tageskerzen (SMA200, RSI, ATR und der Rückblick in scanner/simulate.js)
export async function dailyHistory(symbol) {
  try {
    const period1 = new Date(Date.now() - 1100 * 864e5);
    const r = await yf.chart(symbol, { period1, interval: '1d' }, NOVALIDATE);
    return (r?.quotes || []).filter((c) => c.close != null && c.high != null && c.low != null);
  } catch (e) {
    console.warn(`Historie ${symbol} fehlgeschlagen:`, e.message);
    return [];
  }
}

// Stundenkerzen seit einem Zeitpunkt (für das Nachprüfen alter Signale). Yahoo liefert 1h-Kerzen bis 730 Tage zurück.
export async function hourlyHistory(symbol, since) {
  try {
    const period1 = new Date(new Date(since).getTime() - 864e5);
    const r = await yf.chart(symbol, { period1, interval: '1h' }, NOVALIDATE);
    return (r?.quotes || []).filter((c) => c.high != null && c.low != null);
  } catch (e) {
    console.warn(`Stundenkerzen ${symbol} fehlgeschlagen:`, e.message);
    return [];
  }
}

export async function fundamentals(symbol) {
  try {
    const r = await yf.quoteSummary(symbol, {
      modules: ['defaultKeyStatistics', 'financialData', 'calendarEvents'],
    }, NOVALIDATE);
    const ks = r?.defaultKeyStatistics || {};
    const fd = r?.financialData || {};
    const ce = r?.calendarEvents || {};
    const earnings = (ce.earnings?.earningsDate || []).map((d) => new Date(d)).filter((d) => !isNaN(d));
    return {
      floatShares: num(ks.floatShares),
      shortPercentOfFloat: num(ks.shortPercentOfFloat),
      targetMeanPrice: num(fd.targetMeanPrice),
      analystCount: num(fd.numberOfAnalystOpinions),
      recommendation: fd.recommendationKey || null,
      nextEarnings: earnings.length ? earnings[0].toISOString() : null,
    };
  } catch (e) {
    console.warn(`Fundamentaldaten ${symbol} fehlgeschlagen:`, e.message);
    return {};
  }
}

export async function news(symbol, count = 3) {
  try {
    const r = await yf.search(symbol, { newsCount: count, quotesCount: 0 }, NOVALIDATE);
    return (r?.news || []).map((n) => ({
      title: n.title,
      publisher: n.publisher,
      link: n.link,
      time: n.providerPublishTime ? new Date(n.providerPublishTime).toISOString() : null,
    }));
  } catch (e) {
    console.warn(`News ${symbol} fehlgeschlagen:`, e.message);
    return [];
  }
}

// --- SEC EDGAR: Verwässerungs-Filings der letzten 30 Tage (nur US-Werte) ---
let tickerMap = null;
async function cikFor(symbol) {
  if (!tickerMap) {
    try {
      const r = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: { 'User-Agent': SEC_UA } });
      const j = await r.json();
      tickerMap = new Map(Object.values(j).map((c) => [c.ticker.toUpperCase(), String(c.cik_str).padStart(10, '0')]));
    } catch (e) {
      console.warn('SEC-Tickerliste fehlgeschlagen:', e.message);
      tickerMap = new Map();
    }
  }
  return tickerMap.get(symbol.toUpperCase());
}

const DILUTION_FORMS = /^(S-1|S-3|F-1|F-3|424B\d|S-1\/A|F-1\/A)$/;
export async function dilutionFilings(symbol) {
  if (symbol.includes('.') || symbol.includes('-') || symbol.includes('^')) return [];
  const cik = await cikFor(symbol);
  if (!cik) return [];
  try {
    const r = await fetch(`https://data.sec.gov/submissions/CIK${cik}.json`, { headers: { 'User-Agent': SEC_UA } });
    const j = await r.json();
    const rec = j?.filings?.recent;
    if (!rec) return [];
    const cutoff = Date.now() - 30 * 864e5;
    const out = [];
    for (let i = 0; i < rec.form.length; i++) {
      if (DILUTION_FORMS.test(rec.form[i]) && new Date(rec.filingDate[i]).getTime() >= cutoff) {
        out.push({ form: rec.form[i], date: rec.filingDate[i] });
      }
    }
    return out;
  } catch (e) {
    console.warn(`SEC ${symbol} fehlgeschlagen:`, e.message);
    return [];
  }
}

function num(v) {
  if (v == null) return null;
  if (typeof v === 'object' && 'raw' in v) v = v.raw;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// kleine Parallelitäts-Hilfe, damit Yahoo nicht blockt
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }));
  return out;
}
