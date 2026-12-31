import {
  COMMODITIES,
  WEST_JAVA_BOUNDS,
} from './types.ts';
import type {
  AdminAnalyticsSummary,
  CashflowEntry,
  CollectorDemand,
  CommodityMarketSummary,
  CommodityType,
  FarmerOffer,
  Transaction,
} from './types.ts';

export function isWithinWestJava(lat: number, lng: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= WEST_JAVA_BOUNDS.minLat &&
    lat <= WEST_JAVA_BOUNDS.maxLat &&
    lng >= WEST_JAVA_BOUNDS.minLng &&
    lng <= WEST_JAVA_BOUNDS.maxLng
  );
}

/**
 * Extracts short city/regency name from a Jawa Barat location label.
 * Example: "Cikajang, Garut" -> "Garut", "Pasar Induk Caringin, Bandung" -> "Bandung".
 */
export function extractRegionName(label: string): string {
  const clean = label.replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : clean || 'Jawa Barat';
}

/**
 * Parses common Indonesian currency shorthand such as:
 *   "150rb" -> 150000
 *   "1.5jt" -> 1500000
 *   "2,5 juta" -> 2500000
 *   "Rp 320.000" -> 320000
 *   "50 ribu" -> 50000
 */
export function parseIndonesianAmount(text: string): number | null {
  const lower = text.toLowerCase();

  // Match explicit millions ("1.5jt", "2,5 juta", "1 jt")
  const jutaMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)\b/);
  if (jutaMatch) {
    const num = Number(jutaMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000_000);
  }

  // Match explicit thousands ("150rb", "75.5 ribu", "200k")
  const ribuMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/);
  if (ribuMatch) {
    const num = Number(ribuMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000);
  }

  // Match formatted Rupiah ("rp 1.500.000" or "rp320000")
  const rpMatch = lower.match(/rp\.?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,})/);
  if (rpMatch) {
    const digits = rpMatch[1].replace(/[.,]/g, '');
    const num = Number(digits);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }

  // Match plain formatted number >= 1000 (avoid grabbing "50kg")
  const plainMatch = lower.match(/(?<!\d)(\d{1,3}(?:\.\d{3})+|\d{4,})(?!\s*(?:kg|gr|g|km|l|liter)\b)/);
  if (plainMatch) {
    const digits = plainMatch[1].replace(/\./g, '');
    const num = Number(digits);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }

  return null;
}

export function detectCommodityInText(text: string): CommodityType | undefined {
  const lower = text.toLowerCase();
  if (lower.includes('cabai') || lower.includes('cabe')) return 'Cabai Merah';
  if (lower.includes('bawang')) return 'Bawang Merah';
  if (lower.includes('jagung')) return 'Jagung';
  if (lower.includes('tomat')) return 'Tomat';
  if (lower.includes('kentang')) return 'Kentang';
  if (lower.includes('beras')) return 'Beras Organik';
  return undefined;
}

export function extractQuantityKg(text: string): number | undefined {
  const match = text.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
  if (!match) return undefined;
  const val = Number(match[1].replace(',', '.'));
  return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : undefined;
}

export interface ParsedCashflowIntent {
  type: 'income' | 'expense';
  amountIdr: number;
  category: string;
  description: string;
  commodity?: CommodityType;
  quantityKg?: number;
}

/**
 * Deterministic fallback parser for Indonesian financial chat / Telegram notes.
 * Examples:
 *   "Beli pupuk 150rb" -> expense, 150000, Sarana Produksi
 *   "Jual cabai 50kg total 1.5jt" -> income, 1500000, Penjualan Panen
 *   "Bayar solar 200rb" -> expense, 200000, BBM & Logistik
 */
export function parseCashflowFromText(
  text: string,
  ownerRole: 'farmer' | 'collector'
): ParsedCashflowIntent | null {
  const lower = text.toLowerCase().trim();
  const isExpenseKeyword =
    /\b(beli|bayar|keluar|ongkos|biaya|bbm|solar|pertalite|pupuk|pestisida|benih|bibit|upah|buruh|sewa|karung|packing|kirim|transport)\b/.test(
      lower
    );
  const isIncomeKeyword =
    /\b(jual|terima|dapat|masuk|pendapatan|omzet|bayaran|laku|panen terjual)\b/.test(lower);

  if (!isExpenseKeyword && !isIncomeKeyword) {
    return null;
  }

  const amountIdr = parseIndonesianAmount(text);
  if (!amountIdr || amountIdr < 500) {
    return null;
  }

  const type: 'income' | 'expense' =
    isIncomeKeyword && !isExpenseKeyword
      ? 'income'
      : isExpenseKeyword && !isIncomeKeyword
        ? 'expense'
        : ownerRole === 'collector'
          ? 'expense'
          : lower.indexOf('jual') !== -1 && lower.indexOf('jual') < lower.indexOf('beli')
            ? 'income'
            : 'expense';

  let category = type === 'income' ? 'Penjualan Panen' : 'Operasional';
  if (/pupuk|benih|bibit|pestisida|obat|herbisida/.test(lower)) {
    category = 'Sarana Produksi';
  } else if (/solar|bbm|bensin|pertalite|dexlite|pertamax|ongkos|transport|kirim|truk|pikap/.test(lower)) {
    category = 'BBM & Logistik';
  } else if (/upah|buruh|gaji|tenaga|kuli|panen/.test(lower)) {
    category = 'Tenaga Kerja';
  } else if (/karung|keranjang|packing|kemas|plastik|sewa|gudang/.test(lower)) {
    category = 'Kemasan & Gudang';
  } else if (type === 'expense' && ownerRole === 'collector' && detectCommodityInText(lower)) {
    category = 'Pembelian Komoditas';
  } else if (type === 'income' && ownerRole === 'collector') {
    category = 'Penjualan Grosir';
  }

  return {
    type,
    amountIdr,
    category,
    description: text.trim().slice(0, 160),
    commodity: detectCommodityInText(lower),
    quantityKg: extractQuantityKg(lower),
  };
}

export function computeCommodityMarketSummaries(
  offers: FarmerOffer[],
  demands: CollectorDemand[]
): CommodityMarketSummary[] {
  return COMMODITIES.map((commodity) => {
    const cOffers = offers.filter((o) => o.commodity === commodity && o.status === 'ACTIVE' && o.remainingStockKg > 0);
    const cDemands = demands.filter((d) => d.commodity === commodity && d.status === 'ACTIVE' && d.remainingNeededKg > 0);
    const prices = cOffers.map((o) => o.expectedPricePerKg);
    const avg =
      prices.length > 0 ? Math.round(prices.reduce((s, p) => s + p, 0) / prices.length) : 0;
    const regions = Array.from(new Set(cOffers.map((o) => extractRegionName(o.location.label))));

    return {
      commodity,
      averageFarmerPricePerKg: avg,
      minFarmerPricePerKg: prices.length > 0 ? Math.min(...prices) : 0,
      maxFarmerPricePerKg: prices.length > 0 ? Math.max(...prices) : 0,
      totalSupplyKg: cOffers.reduce((s, o) => s + o.remainingStockKg, 0),
      totalDemandKg: cDemands.reduce((s, d) => s + d.remainingNeededKg, 0),
      offerCount: cOffers.length,
      demandCount: cDemands.length,
      regions,
    };
  });
}

export function computeAdminAnalytics(
  offers: FarmerOffer[],
  demands: CollectorDemand[],
  transactions: Transaction[]
): AdminAnalyticsSummary {
  const commoditySummaries = computeCommodityMarketSummaries(offers, demands);
  const completed = transactions.filter(
    (t) => t.status === 'DEAL' || t.status === 'IN_TRANSIT' || t.status === 'DELIVERED' || t.status === 'COMPLETED_REVIEWED'
  );

  const regionMap = new Map<
    string,
    { region: string; commodity: CommodityType; totalPrice: number; supplyKg: number; count: number }
  >();

  for (const offer of offers) {
    const region = extractRegionName(offer.location.label);
    const key = `${region}__${offer.commodity}`;
    const existing = regionMap.get(key) || {
      region,
      commodity: offer.commodity,
      totalPrice: 0,
      supplyKg: 0,
      count: 0,
    };
    existing.totalPrice += offer.expectedPricePerKg;
    existing.supplyKg += offer.remainingStockKg;
    existing.count += 1;
    regionMap.set(key, existing);
  }

  return {
    region: 'Jawa Barat',
    totalTransactions: transactions.length,
    completedTransactions: completed.length,
    totalVolumeKg: completed.reduce((s, t) => s + t.volumeKg, 0),
    totalTransactionValueIdr: completed.reduce((s, t) => s + t.volumeKg * t.dealPricePerKg, 0),
    commoditySummaries,
    regionPriceRows: Array.from(regionMap.values())
      .map((r) => ({
        region: r.region,
        commodity: r.commodity,
        averagePricePerKg: Math.round(r.totalPrice / r.count),
        supplyKg: r.supplyKg,
        listingCount: r.count,
      }))
      .sort((a, b) => a.commodity.localeCompare(b.commodity) || a.region.localeCompare(b.region)),
  };
}

export interface MonthlyCashflowSummary {
  monthKey: string; // YYYY-MM
  totalIncomeIdr: number;
  totalExpenseIdr: number;
  netCashflowIdr: number;
  entryCount: number;
  byCategory: Record<string, number>;
}

export function summarizeMonthlyCashflow(
  entries: CashflowEntry[],
  monthKey?: string
): MonthlyCashflowSummary {
  const targetMonth = monthKey || new Date().toISOString().slice(0, 7);
  const filtered = entries.filter((e) => e.date.startsWith(targetMonth));
  let totalIncomeIdr = 0;
  let totalExpenseIdr = 0;
  const byCategory: Record<string, number> = {};

  for (const e of filtered) {
    if (e.type === 'income') {
      totalIncomeIdr += e.amountIdr;
    } else {
      totalExpenseIdr += e.amountIdr;
    }
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amountIdr;
  }

  return {
    monthKey: targetMonth,
    totalIncomeIdr,
    totalExpenseIdr,
    netCashflowIdr: totalIncomeIdr - totalExpenseIdr,
    entryCount: filtered.length,
    byCategory,
  };
}

/**
 * Compares current West Java market price per 1 kg against a collector's historical purchases.
 */
export function buildCollectorPriceComparisons(
  collectorId: string,
  offers: FarmerOffer[],
  transactions: Transaction[]
): Array<{
  commodity: CommodityType;
  currentLowestPricePerKg: number;
  currentAveragePricePerKg: number;
  historicalAvgPricePerKg: number | null;
  historicalMinPricePerKg: number | null;
  isLowestEver: boolean;
  diffPercentVsHistory: number | null;
  recommendation: string;
}> {
  const myTxs = transactions.filter(
    (t) => t.collectorId === collectorId && t.status !== 'REJECTED'
  );

  return COMMODITIES.map((commodity) => {
    const activeOffers = offers.filter(
      (o) => o.commodity === commodity && o.status === 'ACTIVE' && o.remainingStockKg > 0
    );
    if (activeOffers.length === 0) return null;

    const currentLowestPricePerKg = Math.min(...activeOffers.map((o) => o.expectedPricePerKg));
    const currentAveragePricePerKg = Math.round(
      activeOffers.reduce((s, o) => s + o.expectedPricePerKg, 0) / activeOffers.length
    );

    const pastForCommodity = myTxs.filter((t) => t.commodity === commodity);
    if (pastForCommodity.length === 0) {
      return {
        commodity,
        currentLowestPricePerKg,
        currentAveragePricePerKg,
        historicalAvgPricePerKg: null,
        historicalMinPricePerKg: null,
        isLowestEver: false,
        diffPercentVsHistory: null,
        recommendation: 'Belum ada riwayat pembelian Anda untuk komoditas ini.',
      };
    }

    const histAvg = Math.round(
      pastForCommodity.reduce((s, t) => s + t.dealPricePerKg, 0) / pastForCommodity.length
    );
    const histMin = Math.min(...pastForCommodity.map((t) => t.dealPricePerKg));
    const diffPercent = Math.round(((currentLowestPricePerKg - histAvg) / histAvg) * 1000) / 10;
    const isLowestEver = currentLowestPricePerKg < histMin;

    let recommendation = 'Harga relatif stabil dibanding riwayat pembelian Anda.';
    if (isLowestEver) {
      recommendation = 'Paling murah dibanding seluruh pembelian Anda sebelumnya — waktu tepat untuk membeli.';
    } else if (diffPercent <= -3) {
      recommendation = `Lebih rendah ${Math.abs(diffPercent)}% dari rata-rata pembelian Anda — cocok untuk stok.`;
    } else if (diffPercent >= 5) {
      recommendation = `Lebih tinggi ${diffPercent}% dari rata-rata pembelian Anda — pertimbangkan negosiasi atau tunggu panen baru.`;
    }

    return {
      commodity,
      currentLowestPricePerKg,
      currentAveragePricePerKg,
      historicalAvgPricePerKg: histAvg,
      historicalMinPricePerKg: histMin,
      isLowestEver,
      diffPercentVsHistory: diffPercent,
      recommendation,
    };
  }).filter((item): item is NonNullable<typeof item> => item !== null);
}

/**
 * Evaluates fair selling price for a farmer based on cost basis, harvest timing, and Jawa Barat market avg per 1 kg.
 */
export function evaluateFarmerFairPrice(params: {
  modalPerKg: number;
  targetPricePerKg?: number;
  marketAvgPerKg: number;
  harvestDaysFromNow?: number;
}): {
  recommendedMinPerKg: number;
  recommendedIdealPerKg: number;
  recommendedMaxPerKg: number;
  verdict: 'terlalu_murah' | 'ideal' | 'terlalu_mahal';
  note: string;
} {
  const { modalPerKg, marketAvgPerKg, targetPricePerKg, harvestDaysFromNow = 0 } = params;
  // Minimum 15% margin over production cost
  const recommendedMinPerKg = Math.round((modalPerKg * 1.15) / 100) * 100;
  // Slight freshness adjustment if harvest is immediate vs upcoming
  const timingFactor = harvestDaysFromNow <= 2 ? 1.0 : harvestDaysFromNow <= 7 ? 0.99 : 0.98;
  const adjustedMarket = Math.round((marketAvgPerKg * timingFactor) / 100) * 100;
  const recommendedIdealPerKg = Math.max(recommendedMinPerKg, adjustedMarket);
  const recommendedMaxPerKg = Math.round((recommendedIdealPerKg * 1.08) / 100) * 100;

  const checkPrice = targetPricePerKg ?? recommendedIdealPerKg;
  let verdict: 'terlalu_murah' | 'ideal' | 'terlalu_mahal' = 'ideal';
  let note = 'Harga berada di kisaran wajar pasar Jawa Barat dan memberi margin sehat.';

  if (checkPrice < recommendedMinPerKg || checkPrice < marketAvgPerKg * 0.9) {
    verdict = 'terlalu_murah';
    note = 'Harga berpotensi terlalu murah dibanding modal tanam atau rata-rata Jawa Barat.';
  } else if (checkPrice > recommendedMaxPerKg) {
    verdict = 'terlalu_mahal';
    note = 'Harga cukup tinggi dibanding rata-rata Jawa Barat, berisiko lebih lama terjual.';
  }

  return {
    recommendedMinPerKg,
    recommendedIdealPerKg,
    recommendedMaxPerKg,
    verdict,
    note,
  };
}
