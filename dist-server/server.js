// server.ts
import "dotenv/config";
import crypto5 from "crypto";
import path2 from "path";
import express from "express";

// src/domain/types.ts
var PERTAMINA_WEST_JAVA_PRICES = [
  {
    product: "Bio Solar",
    pricePerLiterIdr: 6800,
    region: "Jawa Barat",
    category: "Subsidi",
    recommendedFor: "Truk Engkel / Logistik Berat"
  },
  {
    product: "Pertalite",
    pricePerLiterIdr: 1e4,
    region: "Jawa Barat",
    category: "Subsidi",
    recommendedFor: "Pikap Bensin / Armada Ringan"
  },
  {
    product: "Pertamax",
    pricePerLiterIdr: 12100,
    region: "Jawa Barat",
    category: "Non-Subsidi",
    recommendedFor: "Pikap Bensin / Kurir Cepat"
  },
  {
    product: "Dexlite",
    pricePerLiterIdr: 13500,
    region: "Jawa Barat",
    category: "Non-Subsidi",
    recommendedFor: "Truk Ringan / Pikap L300"
  },
  {
    product: "Pertamina Dex",
    pricePerLiterIdr: 14e3,
    region: "Jawa Barat",
    category: "Non-Subsidi",
    recommendedFor: "Armada Diesel Berpendingin"
  }
];
var COMMODITIES = [
  "Cabai Merah",
  "Bawang Merah",
  "Jagung",
  "Tomat",
  "Kentang",
  "Beras Organik"
];
var QUALITY_GRADES = ["Grade A", "Grade B", "Grade C"];
var WEST_JAVA_BOUNDS = {
  minLat: -7.85,
  maxLat: -5.85,
  minLng: 106.35,
  maxLng: 108.9
};

// src/domain/finance.ts
function isWithinWestJava(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= WEST_JAVA_BOUNDS.minLat && lat <= WEST_JAVA_BOUNDS.maxLat && lng >= WEST_JAVA_BOUNDS.minLng && lng <= WEST_JAVA_BOUNDS.maxLng;
}
function extractRegionName(label) {
  const clean = label.replace(/\(.*?\)/g, "").trim();
  const parts = clean.split(",").map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : clean || "Jawa Barat";
}
function parseIndonesianAmount(text) {
  const lower = text.toLowerCase();
  const jutaMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:jt|juta)\b/);
  if (jutaMatch) {
    const num = Number(jutaMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1e6);
  }
  const ribuMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/);
  if (ribuMatch) {
    const num = Number(ribuMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1e3);
  }
  const rpMatch = lower.match(/rp\.?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,})/);
  if (rpMatch) {
    const digits = rpMatch[1].replace(/[.,]/g, "");
    const num = Number(digits);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }
  const plainMatch = lower.match(/(?<!\d)(\d{1,3}(?:\.\d{3})+|\d{4,})(?!\s*(?:kg|gr|g|km|l|liter)\b)/);
  if (plainMatch) {
    const digits = plainMatch[1].replace(/\./g, "");
    const num = Number(digits);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }
  return null;
}
function detectCommodityInText(text) {
  const lower = text.toLowerCase();
  if (lower.includes("cabai") || lower.includes("cabe")) return "Cabai Merah";
  if (lower.includes("bawang")) return "Bawang Merah";
  if (lower.includes("jagung")) return "Jagung";
  if (lower.includes("tomat")) return "Tomat";
  if (lower.includes("kentang")) return "Kentang";
  if (lower.includes("beras")) return "Beras Organik";
  return void 0;
}
function extractQuantityKg(text) {
  const match = text.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*kg\b/);
  if (!match) return void 0;
  const val = Number(match[1].replace(",", "."));
  return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : void 0;
}
function parseCashflowFromText(text, ownerRole) {
  const lower = text.toLowerCase().trim();
  const isExpenseKeyword = /\b(beli|bayar|keluar|ongkos|biaya|bbm|solar|pertalite|pupuk|pestisida|benih|bibit|upah|buruh|sewa|karung|packing|kirim|transport)\b/.test(
    lower
  );
  const isIncomeKeyword = /\b(jual|terima|dapat|masuk|pendapatan|omzet|bayaran|laku|panen terjual)\b/.test(lower);
  if (!isExpenseKeyword && !isIncomeKeyword) {
    return null;
  }
  const amountIdr = parseIndonesianAmount(text);
  if (!amountIdr || amountIdr < 500) {
    return null;
  }
  const type = isIncomeKeyword && !isExpenseKeyword ? "income" : isExpenseKeyword && !isIncomeKeyword ? "expense" : ownerRole === "collector" ? "expense" : lower.indexOf("jual") !== -1 && lower.indexOf("jual") < lower.indexOf("beli") ? "income" : "expense";
  let category = type === "income" ? "Penjualan Panen" : "Operasional";
  if (/pupuk|benih|bibit|pestisida|obat|herbisida/.test(lower)) {
    category = "Sarana Produksi";
  } else if (/solar|bbm|bensin|pertalite|dexlite|pertamax|ongkos|transport|kirim|truk|pikap/.test(lower)) {
    category = "BBM & Logistik";
  } else if (/upah|buruh|gaji|tenaga|kuli|panen/.test(lower)) {
    category = "Tenaga Kerja";
  } else if (/karung|keranjang|packing|kemas|plastik|sewa|gudang/.test(lower)) {
    category = "Kemasan & Gudang";
  } else if (type === "expense" && ownerRole === "collector" && detectCommodityInText(lower)) {
    category = "Pembelian Komoditas";
  } else if (type === "income" && ownerRole === "collector") {
    category = "Penjualan Grosir";
  }
  return {
    type,
    amountIdr,
    category,
    description: text.trim().slice(0, 160),
    commodity: detectCommodityInText(lower),
    quantityKg: extractQuantityKg(lower)
  };
}
function computeCommodityMarketSummaries(offers, demands) {
  return COMMODITIES.map((commodity) => {
    const cOffers = offers.filter((o) => o.commodity === commodity && o.status === "ACTIVE" && o.remainingStockKg > 0);
    const cDemands = demands.filter((d) => d.commodity === commodity && d.status === "ACTIVE" && d.remainingNeededKg > 0);
    const prices = cOffers.map((o) => o.expectedPricePerKg);
    const avg = prices.length > 0 ? Math.round(prices.reduce((s, p) => s + p, 0) / prices.length) : 0;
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
      regions
    };
  });
}
function computeAdminAnalytics(offers, demands, transactions) {
  const commoditySummaries = computeCommodityMarketSummaries(offers, demands);
  const completed = transactions.filter(
    (t) => t.status === "DEAL" || t.status === "IN_TRANSIT" || t.status === "DELIVERED" || t.status === "COMPLETED_REVIEWED"
  );
  const regionMap = /* @__PURE__ */ new Map();
  for (const offer of offers) {
    const region = extractRegionName(offer.location.label);
    const key = `${region}__${offer.commodity}`;
    const existing = regionMap.get(key) || {
      region,
      commodity: offer.commodity,
      totalPrice: 0,
      supplyKg: 0,
      count: 0
    };
    existing.totalPrice += offer.expectedPricePerKg;
    existing.supplyKg += offer.remainingStockKg;
    existing.count += 1;
    regionMap.set(key, existing);
  }
  return {
    region: "Jawa Barat",
    totalTransactions: transactions.length,
    completedTransactions: completed.length,
    totalVolumeKg: completed.reduce((s, t) => s + t.volumeKg, 0),
    totalTransactionValueIdr: completed.reduce((s, t) => s + t.volumeKg * t.dealPricePerKg, 0),
    commoditySummaries,
    regionPriceRows: Array.from(regionMap.values()).map((r) => ({
      region: r.region,
      commodity: r.commodity,
      averagePricePerKg: Math.round(r.totalPrice / r.count),
      supplyKg: r.supplyKg,
      listingCount: r.count
    })).sort((a, b) => a.commodity.localeCompare(b.commodity) || a.region.localeCompare(b.region))
  };
}
function summarizeMonthlyCashflow(entries, monthKey) {
  const targetMonth = monthKey || (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  const filtered = entries.filter((e) => e.date.startsWith(targetMonth));
  let totalIncomeIdr = 0;
  let totalExpenseIdr = 0;
  const byCategory = {};
  for (const e of filtered) {
    if (e.type === "income") {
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
    byCategory
  };
}
function buildCollectorPriceComparisons(collectorId, offers, transactions) {
  const myTxs = transactions.filter(
    (t) => t.collectorId === collectorId && t.status !== "REJECTED"
  );
  return COMMODITIES.map((commodity) => {
    const activeOffers = offers.filter(
      (o) => o.commodity === commodity && o.status === "ACTIVE" && o.remainingStockKg > 0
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
        recommendation: "Belum ada riwayat pembelian Anda untuk komoditas ini."
      };
    }
    const histAvg = Math.round(
      pastForCommodity.reduce((s, t) => s + t.dealPricePerKg, 0) / pastForCommodity.length
    );
    const histMin = Math.min(...pastForCommodity.map((t) => t.dealPricePerKg));
    const diffPercent = Math.round((currentLowestPricePerKg - histAvg) / histAvg * 1e3) / 10;
    const isLowestEver = currentLowestPricePerKg < histMin;
    let recommendation = "Harga relatif stabil dibanding riwayat pembelian Anda.";
    if (isLowestEver) {
      recommendation = "Paling murah dibanding seluruh pembelian Anda sebelumnya \u2014 waktu tepat untuk membeli.";
    } else if (diffPercent <= -3) {
      recommendation = `Lebih rendah ${Math.abs(diffPercent)}% dari rata-rata pembelian Anda \u2014 cocok untuk stok.`;
    } else if (diffPercent >= 5) {
      recommendation = `Lebih tinggi ${diffPercent}% dari rata-rata pembelian Anda \u2014 pertimbangkan negosiasi atau tunggu panen baru.`;
    }
    return {
      commodity,
      currentLowestPricePerKg,
      currentAveragePricePerKg,
      historicalAvgPricePerKg: histAvg,
      historicalMinPricePerKg: histMin,
      isLowestEver,
      diffPercentVsHistory: diffPercent,
      recommendation
    };
  }).filter((item) => item !== null);
}

// src/domain/matchmaking.ts
var GRADE_RANK = {
  "Grade A": 3,
  "Grade B": 2,
  "Grade C": 1
};
function isGradeCompatible(offerGrade, minRequiredGrade) {
  return GRADE_RANK[offerGrade] >= GRADE_RANK[minRequiredGrade];
}
function calculateFuelSplit(oneWayDistanceKm, fuelConfig, estimatedDurationMinutes, routeSource = "google_routes_api", encodedPolyline) {
  if (!Number.isFinite(oneWayDistanceKm) || oneWayDistanceKm < 0) {
    throw new Error("Jarak rute satu arah tidak valid.");
  }
  if (fuelConfig.consumptionKmPerLiter <= 0 || fuelConfig.pricePerLiterIdr <= 0) {
    throw new Error("Konfigurasi harga atau konsumsi BBM tidak valid.");
  }
  const roundedOneWay = Math.round(oneWayDistanceKm * 10) / 10;
  const roundTripDistanceKm = Math.round(roundedOneWay * 2 * 10) / 10;
  const fuelLitersNeeded = Math.round(roundTripDistanceKm / fuelConfig.consumptionKmPerLiter * 100) / 100;
  const rawTotalFuelCost = Math.round(roundTripDistanceKm / fuelConfig.consumptionKmPerLiter * fuelConfig.pricePerLiterIdr);
  const totalFuelCostIdr = rawTotalFuelCost % 2 === 0 ? rawTotalFuelCost : rawTotalFuelCost + 1;
  const farmerFuelShareIdr = totalFuelCostIdr / 2;
  const collectorFuelShareIdr = totalFuelCostIdr / 2;
  const duration = estimatedDurationMinutes !== void 0 ? Math.max(1, Math.round(estimatedDurationMinutes)) : Math.max(10, Math.round(roundedOneWay / 48 * 60));
  return {
    oneWayDistanceKm: roundedOneWay,
    roundTripDistanceKm,
    estimatedDurationMinutes: duration,
    fuelLitersNeeded,
    totalFuelCostIdr,
    farmerFuelShareIdr,
    collectorFuelShareIdr,
    encodedPolyline,
    routeSource
  };
}
function estimateRoadDistanceFallbackKm(origin, dest) {
  const toRad = (deg) => deg * Math.PI / 180;
  const R = 6371;
  const dLat = toRad(dest.lat - origin.lat);
  const dLng = toRad(dest.lng - origin.lng);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(origin.lat)) * Math.cos(toRad(dest.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
  return Math.round(straightKm * 1.32 * 10) / 10;
}
function computeNegotiatedDealPricePerKg(farmerExpectedPricePerKg, collectorMaxPricePerKg) {
  if (collectorMaxPricePerKg < farmerExpectedPricePerKg) {
    return null;
  }
  const spread = collectorMaxPricePerKg - farmerExpectedPricePerKg;
  const negotiated = Math.round((farmerExpectedPricePerKg + spread * 0.65) / 100) * 100;
  return Math.min(collectorMaxPricePerKg, Math.max(farmerExpectedPricePerKg, negotiated));
}
function buildDualRateCards(params) {
  const {
    offer,
    demand,
    volumeKg,
    dealPricePerKg,
    routeFuel,
    farmerReviews,
    farmerReasoningSummary,
    collectorReputationSummary
  } = params;
  const grossTotalIdr = Math.round(volumeKg * dealPricePerKg);
  const netTotalReceivedIdr = grossTotalIdr - routeFuel.farmerFuelShareIdr;
  const netPricePerKg = volumeKg > 0 ? Math.round(netTotalReceivedIdr / volumeKg) : 0;
  const landedCostTotalIdr = grossTotalIdr + routeFuel.collectorFuelShareIdr;
  const landedCostPerKg = volumeKg > 0 ? Math.round(landedCostTotalIdr / volumeKg) : 0;
  const reviewCount = farmerReviews.length;
  const averageRating = reviewCount > 0 ? Math.round(farmerReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount * 10) / 10 : null;
  const autoReputationSummary = collectorReputationSummary || (reviewCount > 0 ? `Petani memiliki rata-rata rating ${averageRating}/5 dari ${reviewCount} pengiriman sebelumnya. Catatan terbaru: "${farmerReviews[0].conditionNotes}".` : "Belum ada riwayat ulasan terdahulu; verifikasi fisik kualitas saat serah terima disarankan.");
  const farmerRateCard = {
    volumeKg,
    dealPricePerKg,
    grossTotalIdr,
    fuelDeductionIdr: routeFuel.farmerFuelShareIdr,
    netTotalReceivedIdr,
    netPricePerKg,
    roundTripDistanceKm: routeFuel.roundTripDistanceKm,
    collectorName: demand.collectorName,
    collectorLocationLabel: demand.location.label,
    aiReasoningSummary: farmerReasoningSummary
  };
  const collectorRateCard = {
    volumeKg,
    dealPricePerKg,
    commodityCostIdr: grossTotalIdr,
    fuelAdditionIdr: routeFuel.collectorFuelShareIdr,
    landedCostTotalIdr,
    landedCostPerKg,
    roundTripDistanceKm: routeFuel.roundTripDistanceKm,
    farmerName: offer.farmerName,
    farmerLocationLabel: offer.location.label,
    claimedGrade: offer.grade,
    farmerAverageRating: averageRating,
    farmerReviewCount: reviewCount,
    qualityReputationSummary: autoReputationSummary
  };
  return { farmerRateCard, collectorRateCard };
}
var ALLOWED_TRANSITIONS = {
  ACTIVE: ["MATCHING_IN_PROGRESS"],
  MATCHING_IN_PROGRESS: ["PENDING_APPROVAL"],
  PENDING_APPROVAL: ["DEAL", "REJECTED"],
  REJECTED: [],
  DEAL: ["IN_TRANSIT"],
  IN_TRANSIT: ["DELIVERED"],
  DELIVERED: ["COMPLETED_REVIEWED"],
  COMPLETED_REVIEWED: []
};
function validateStateTransition(current, next) {
  return ALLOWED_TRANSITIONS[current].includes(next);
}
function getUnreviewedDeliveredTransactions(collectorId, transactions) {
  return transactions.filter(
    (tx) => tx.collectorId === collectorId && tx.status === "DELIVERED"
  );
}
function canCollectorCreateDemand(collectorId, transactions) {
  const pending = getUnreviewedDeliveredTransactions(collectorId, transactions);
  return {
    allowed: pending.length === 0,
    pendingReviewTransactions: pending
  };
}
function computeAtomicStockDeduction(offer, demand, requestedVolumeKg) {
  if (requestedVolumeKg <= 0) {
    throw new Error("Volume transaksi harus lebih dari 0 kg.");
  }
  if (offer.remainingStockKg < requestedVolumeKg) {
    throw new Error(
      `Stok petani tidak mencukupi (tersisa ${offer.remainingStockKg} kg, dibutuhkan ${requestedVolumeKg} kg). Transaksi dibatalkan untuk mencegah penjualan ganda.`
    );
  }
  if (demand.remainingNeededKg < requestedVolumeKg) {
    throw new Error(
      `Kuota kebutuhan pengepul tidak mencukupi (tersisa ${demand.remainingNeededKg} kg, transaksi ${requestedVolumeKg} kg).`
    );
  }
  const nextOfferStockKg = offer.remainingStockKg - requestedVolumeKg;
  const nextDemandNeededKg = demand.remainingNeededKg - requestedVolumeKg;
  return {
    nextOfferStockKg,
    nextDemandNeededKg,
    nextOfferStatus: nextOfferStockKg === 0 ? "FULFILLED" : "ACTIVE",
    nextDemandStatus: nextDemandNeededKg === 0 ? "FULFILLED" : "ACTIVE"
  };
}
function computeKpiMetrics(offers, demands, transactions) {
  const decided = transactions.filter(
    (t) => t.status === "DEAL" || t.status === "IN_TRANSIT" || t.status === "DELIVERED" || t.status === "COMPLETED_REVIEWED" || t.status === "REJECTED"
  );
  const accepted = decided.filter((t) => t.status !== "REJECTED");
  const acceptedFirstOrSecond = accepted.filter((t) => t.attemptNumber <= 2);
  const matchAcceptanceRatePercent = decided.length > 0 ? Math.round(acceptedFirstOrSecond.length / decided.length * 100) : 100;
  const dealDurationsMin = accepted.filter((t) => t.dealLockedAt).map((t) => {
    const start = new Date(t.createdAt).getTime();
    const end = new Date(t.dealLockedAt).getTime();
    return Math.max(1, (end - start) / 6e4);
  });
  const averageTimeToDealMinutes = dealDurationsMin.length > 0 ? Math.round(dealDurationsMin.reduce((a, b) => a + b, 0) / dealDurationsMin.length) : 0;
  const deliveredOrReviewed = transactions.filter(
    (t) => t.status === "DELIVERED" || t.status === "COMPLETED_REVIEWED"
  );
  const reviewed = deliveredOrReviewed.filter((t) => t.status === "COMPLETED_REVIEWED");
  const reviewCompletionRatePercent = deliveredOrReviewed.length > 0 ? Math.round(reviewed.length / deliveredOrReviewed.length * 100) : 100;
  return {
    matchAcceptanceRatePercent,
    acceptedFirstOrSecondAttemptCount: acceptedFirstOrSecond.length,
    decidedMatchesCount: decided.length,
    averageTimeToDealMinutes,
    reviewCompletionRatePercent,
    deliveredCount: deliveredOrReviewed.length,
    reviewedCount: reviewed.length,
    activeOffersCount: offers.filter((o) => o.status === "ACTIVE" && o.remainingStockKg > 0).length,
    activeDemandsCount: demands.filter((d) => d.status === "ACTIVE" && d.remainingNeededKg > 0).length,
    pendingApprovalCount: transactions.filter((t) => t.status === "PENDING_APPROVAL").length
  };
}
function validateFarmerOfferInput(input) {
  const errors = {};
  if (!input.farmerName || input.farmerName.trim().length < 2) {
    errors.farmerName = "Nama petani / kelompok tani minimal 2 karakter.";
  }
  if (!input.commodity || !COMMODITIES.includes(input.commodity)) {
    errors.commodity = "Pilih jenis komoditas yang valid.";
  }
  if (!Number.isFinite(input.stockKg) || (input.stockKg ?? 0) < 10) {
    errors.stockKg = "Jumlah stok minimal 10 kg.";
  }
  if (!Number.isFinite(input.expectedPricePerKg) || (input.expectedPricePerKg ?? 0) < 1e3) {
    errors.expectedPricePerKg = "Harga jual harapan minimal Rp 1.000/kg.";
  }
  if (!input.grade || !QUALITY_GRADES.includes(input.grade)) {
    errors.grade = "Pilih grade kualitas panen (A, B, atau C).";
  }
  if (!isWithinWestJava(Number(input.lat), Number(input.lng))) {
    errors.location = "Cakupan MVP khusus Provinsi Jawa Barat. Pilih titik lokasi di wilayah Jawa Barat.";
  }
  if (!input.locationLabel || input.locationLabel.trim().length < 3) {
    errors.locationLabel = "Nama lokasi lahan minimal 3 karakter.";
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
function validateCollectorDemandInput(input) {
  const errors = {};
  if (!input.collectorName || input.collectorName.trim().length < 2) {
    errors.collectorName = "Nama pengepul / usaha dagang minimal 2 karakter.";
  }
  if (!input.commodity || !COMMODITIES.includes(input.commodity)) {
    errors.commodity = "Pilih jenis komoditas yang valid.";
  }
  if (!Number.isFinite(input.neededKg) || (input.neededKg ?? 0) < 10) {
    errors.neededKg = "Jumlah kebutuhan minimal 10 kg.";
  }
  if (!Number.isFinite(input.maxPricePerKg) || (input.maxPricePerKg ?? 0) < 1e3) {
    errors.maxPricePerKg = "Harga beli maksimal minimal Rp 1.000/kg.";
  }
  if (!input.minGrade || !QUALITY_GRADES.includes(input.minGrade)) {
    errors.minGrade = "Pilih syarat kualitas minimal (A, B, atau C).";
  }
  if (!isWithinWestJava(Number(input.lat), Number(input.lng))) {
    errors.location = "Cakupan MVP khusus Provinsi Jawa Barat. Pilih gudang/pasar di wilayah Jawa Barat.";
  }
  if (!input.locationLabel || input.locationLabel.trim().length < 3) {
    errors.locationLabel = "Nama lokasi gudang/pasar minimal 3 karakter.";
  }
  return { valid: Object.keys(errors).length === 0, errors };
}
function validateQualityReviewInput(input) {
  const errors = {};
  if (!Number.isFinite(input.rating) || (input.rating ?? 0) < 1 || (input.rating ?? 0) > 5) {
    errors.rating = "Rating kualitas wajib diisi antara 1 hingga 5.";
  }
  if (!input.freshnessNote || input.freshnessNote.trim().length < 2) {
    errors.freshnessNote = "Isi catatan tingkat kesegaran komoditas.";
  }
  if (!input.gradeComplianceNote || input.gradeComplianceNote.trim().length < 2) {
    errors.gradeComplianceNote = "Isi catatan kesesuaian grade panen.";
  }
  if (!Number.isFinite(input.weightShrinkagePercent) || (input.weightShrinkagePercent ?? -1) < 0 || (input.weightShrinkagePercent ?? 100) > 50) {
    errors.weightShrinkagePercent = "Persentase susut bobot harus antara 0% sampai 50%.";
  }
  if (!input.conditionNotes || input.conditionNotes.trim().length < 8) {
    errors.conditionNotes = "Catatan kondisi barang minimal 8 karakter agar informatif bagi Agen AI.";
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

// server/store.ts
import crypto2 from "crypto";
import fs from "fs";
import path from "path";

// server/auth.ts
import crypto from "crypto";
var SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString("hex");
var TOKEN_TTL_MS = 24 * 60 * 60 * 1e3;
function hashPassword(password, existingSalt) {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}
function verifyPassword(password, storedHash, salt) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(storedHash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    displayName: user.displayName,
    linkedEntityId: user.linkedEntityId,
    linkedLocation: user.linkedLocation
  };
}
function createSessionToken(user) {
  const payload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${sig}`;
}
function verifySessionToken(token) {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(encodedPayload).digest("base64url");
  const sigBuf = Buffer.from(signature, "utf-8");
  const expBuf = Buffer.from(expectedSig, "utf-8");
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf-8"));
    if (!parsed.sub || !parsed.role || !Number.isFinite(parsed.exp)) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
function createAuthMiddleware(getUsers) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu untuk mengakses fitur ini." });
      return;
    }
    const payload = verifySessionToken(match[1].trim());
    if (!payload) {
      res.status(401).json({ error: "Sesi telah berakhir. Silakan masuk kembali." });
      return;
    }
    const user = getUsers().find((u) => u.id === payload.sub);
    if (!user) {
      res.status(401).json({ error: "Akun tidak ditemukan. Silakan masuk kembali." });
      return;
    }
    req.authUser = toPublicUser(user);
    next();
  };
}
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.authUser) {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: req.authUser.role === "admin" ? "Akun Admin Master bersifat Read-Only dan tidak dapat melakukan perubahan data atau transaksi." : "Peran akun Anda tidak memiliki izin untuk tindakan ini."
      });
      return;
    }
    next();
  };
}

// server/store.ts
var DATA_DIR = path.resolve(process.cwd(), "data");
var DB_FILE = path.join(DATA_DIR, "agri_db.json");
var AsyncMutex = class {
  constructor() {
    this.queue = [];
    this.locked = false;
  }
  async runExclusive(task) {
    await new Promise((resolve) => {
      if (!this.locked) {
        this.locked = true;
        resolve();
      } else {
        this.queue.push(resolve);
      }
    });
    try {
      return await task();
    } finally {
      const next = this.queue.shift();
      if (next) {
        next();
      } else {
        this.locked = false;
      }
    }
  }
};
var dbLock = new AsyncMutex();
function createSeedUsers() {
  const farmerCred = hashPassword("demo123");
  const collectorCred = hashPassword("demo123");
  const adminCred = hashPassword("demo123");
  return [
    {
      id: "user-petani-demo",
      email: "petani@tanitera.id",
      role: "farmer",
      displayName: "Pak Hendra Wijaya (Poktan Cikajang)",
      linkedEntityId: "farmer-hendra",
      linkedLocation: "Cikajang, Garut",
      passwordHash: farmerCred.hash,
      passwordSalt: farmerCred.salt
    },
    {
      id: "user-pengepul-demo",
      email: "pengepul@tanitera.id",
      role: "collector",
      displayName: "UD Pasar Induk Caringin",
      linkedEntityId: "collector-caringin",
      linkedLocation: "Pasar Induk Caringin, Bandung",
      passwordHash: collectorCred.hash,
      passwordSalt: collectorCred.salt
    },
    {
      id: "user-admin-demo",
      email: "admin@tanitera.id",
      role: "admin",
      displayName: "Admin Master (Pemprov Jawa Barat)",
      linkedLocation: "Bandung, Jawa Barat",
      passwordHash: adminCred.hash,
      passwordSalt: adminCred.salt
    }
  ];
}
function generateTelegramLinkCode(role) {
  const prefix = role === "farmer" ? "TT-PTN" : "TT-PNG";
  const rand = crypto2.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${rand}`;
}
function createSeedDatabaseState() {
  const minutesAgo = (mins) => new Date(Date.now() - mins * 6e4).toISOString();
  const daysAgoDate = (days) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const currentMonth = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  const dexliteRef = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === "Dexlite");
  const fuelConfig = {
    fuelType: "Dexlite",
    pertaminaProduct: "Dexlite",
    sourceMode: "pertamina_auto",
    region: "Jawa Barat",
    pricePerLiterIdr: dexliteRef.pricePerLiterIdr,
    consumptionKmPerLiter: 8.5,
    vehicleClass: "Truk Ringan / Pikap L300",
    lastSyncedAt: minutesAgo(30),
    syncStatusMessage: "Acuan otomatis BUMN Pertamina wilayah Provinsi Jawa Barat.",
    updatedAt: minutesAgo(30)
  };
  const users = createSeedUsers();
  const offers = [
    {
      id: "offer-cabai-garut",
      farmerId: "farmer-hendra",
      farmerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      commodity: "Cabai Merah",
      initialStockKg: 1200,
      remainingStockKg: 1200,
      expectedPricePerKg: 32e3,
      location: { lat: -7.362, lng: 107.792, label: "Cikajang, Garut" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(25),
      updatedAt: minutesAgo(25)
    },
    {
      id: "offer-cabai-lembang",
      farmerId: "farmer-darmawan",
      farmerName: "Pak Darmawan (Lembang Agri)",
      commodity: "Cabai Merah",
      initialStockKg: 850,
      remainingStockKg: 850,
      expectedPricePerKg: 31500,
      location: { lat: -6.8115, lng: 107.6178, label: "Lembang, Bandung Barat" },
      grade: "Grade B",
      status: "ACTIVE",
      createdAt: minutesAgo(20),
      updatedAt: minutesAgo(20)
    },
    {
      id: "offer-bawang-majalengka",
      farmerId: "farmer-siti",
      farmerName: "Ibu Siti Aminah (Tani Makmur Majalengka)",
      commodity: "Bawang Merah",
      initialStockKg: 2e3,
      remainingStockKg: 2e3,
      expectedPricePerKg: 26e3,
      location: { lat: -6.8962, lng: 108.3168, label: "Argapura, Majalengka" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(32),
      updatedAt: minutesAgo(32)
    },
    {
      id: "offer-jagung-indramayu",
      farmerId: "farmer-sutrisno",
      farmerName: "Pak Sutrisno (Koperasi Tani Indramayu)",
      commodity: "Jagung",
      initialStockKg: 3500,
      remainingStockKg: 2e3,
      expectedPricePerKg: 5400,
      location: { lat: -6.4589, lng: 107.9432, label: "Haurgeulis, Indramayu" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(140),
      updatedAt: minutesAgo(90)
    },
    {
      id: "offer-tomat-ciwidey",
      farmerId: "farmer-hendra",
      farmerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      commodity: "Tomat",
      initialStockKg: 900,
      remainingStockKg: 900,
      expectedPricePerKg: 9500,
      location: { lat: -7.0928, lng: 107.4563, label: "Ciwidey, Kab. Bandung" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(45),
      updatedAt: minutesAgo(45)
    },
    {
      id: "offer-kentang-garut",
      farmerId: "farmer-darmawan",
      farmerName: "Pak Darmawan (Lembang Agri)",
      commodity: "Kentang",
      initialStockKg: 1100,
      remainingStockKg: 1100,
      expectedPricePerKg: 14500,
      location: { lat: -6.8115, lng: 107.6178, label: "Lembang, Bandung Barat" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(60),
      updatedAt: minutesAgo(60)
    },
    {
      id: "offer-beras-karawang",
      farmerId: "farmer-sutrisno",
      farmerName: "Pak Sutrisno (Koperasi Tani Indramayu)",
      commodity: "Beras Organik",
      initialStockKg: 1800,
      remainingStockKg: 1800,
      expectedPricePerKg: 15200,
      location: { lat: -6.1586, lng: 107.2959, label: "Rengasdengklok, Karawang" },
      grade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(80),
      updatedAt: minutesAgo(80)
    }
  ];
  const demands = [
    {
      id: "demand-cabai-caringin",
      collectorId: "collector-caringin",
      collectorName: "UD Pasar Induk Caringin",
      commodity: "Cabai Merah",
      initialNeededKg: 1e3,
      remainingNeededKg: 1e3,
      maxPricePerKg: 35500,
      location: { lat: -6.9428, lng: 107.5812, label: "Pasar Induk Caringin, Bandung" },
      minGrade: "Grade B",
      status: "ACTIVE",
      createdAt: minutesAgo(35),
      updatedAt: minutesAgo(35)
    },
    {
      id: "demand-cabai-cibitung",
      collectorId: "collector-cibitung",
      collectorName: "UD Sumber Hasil Cibitung",
      commodity: "Cabai Merah",
      initialNeededKg: 1e3,
      remainingNeededKg: 1e3,
      maxPricePerKg: 36800,
      location: { lat: -6.2636, lng: 107.0908, label: "Pasar Induk Cibitung, Bekasi" },
      minGrade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(40),
      updatedAt: minutesAgo(40)
    },
    {
      id: "demand-bawang-cirebon",
      collectorId: "collector-cirebon",
      collectorName: "CV Agro Jagasatru Cirebon",
      commodity: "Bawang Merah",
      initialNeededKg: 1500,
      remainingNeededKg: 1500,
      maxPricePerKg: 29e3,
      location: { lat: -6.7277, lng: 108.5621, label: "Pasar Jagasatru, Cirebon" },
      minGrade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(50),
      updatedAt: minutesAgo(50)
    },
    {
      id: "demand-bawang-bogor",
      collectorId: "collector-bogor",
      collectorName: "UD Pasar Kemang Bogor",
      commodity: "Bawang Merah",
      initialNeededKg: 1200,
      remainingNeededKg: 1200,
      maxPricePerKg: 27900,
      location: { lat: -6.5515, lng: 106.7689, label: "Pasar Induk Kemang, Bogor" },
      minGrade: "Grade B",
      status: "ACTIVE",
      createdAt: minutesAgo(55),
      updatedAt: minutesAgo(55)
    },
    {
      id: "demand-jagung-gedebage",
      collectorId: "collector-gedebage",
      collectorName: "Koperasi Pakan Gedebage",
      commodity: "Jagung",
      initialNeededKg: 1500,
      remainingNeededKg: 0,
      maxPricePerKg: 6100,
      location: { lat: -6.9472, lng: 107.6941, label: "Pasar Gedebage, Bandung" },
      minGrade: "Grade A",
      status: "FULFILLED",
      createdAt: minutesAgo(160),
      updatedAt: minutesAgo(90)
    },
    {
      id: "demand-tomat-caringin",
      collectorId: "collector-caringin",
      collectorName: "UD Pasar Induk Caringin",
      commodity: "Tomat",
      initialNeededKg: 600,
      remainingNeededKg: 600,
      maxPricePerKg: 11200,
      location: { lat: -6.9428, lng: 107.5812, label: "Pasar Induk Caringin, Bandung" },
      minGrade: "Grade A",
      status: "ACTIVE",
      createdAt: minutesAgo(42),
      updatedAt: minutesAgo(42)
    }
  ];
  const reviews = [
    {
      id: "rev-hendra-1",
      transactionId: "tx-seed-cabai-caringin-done",
      farmerId: "farmer-hendra",
      farmerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      collectorId: "collector-caringin",
      collectorName: "UD Pasar Induk Caringin",
      commodity: "Cabai Merah",
      claimedGrade: "Grade A",
      rating: 4.9,
      freshnessNote: "Sangat segar, tangkai hijau utuh",
      gradeComplianceNote: "100% sesuai spesifikasi Grade A",
      weightShrinkagePercent: 1.1,
      conditionNotes: "Cabai merah keriting petik pagi dari Garut, kadar air rendah, susut bobot di bawah 1,5%.",
      createdAt: minutesAgo(120)
    },
    {
      id: "rev-hendra-2",
      transactionId: "tx-hist-hendra-2",
      farmerId: "farmer-hendra",
      farmerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      collectorId: "collector-cibitung",
      collectorName: "UD Sumber Hasil Cibitung",
      commodity: "Cabai Merah",
      claimedGrade: "Grade A",
      rating: 4.8,
      freshnessNote: "Segar sampai Bekasi",
      gradeComplianceNote: "Sesuai Grade A",
      weightShrinkagePercent: 1.4,
      conditionNotes: "Keranjang berventilasi rapi, warna merah merata, sangat layak untuk pasar induk Bekasi.",
      createdAt: minutesAgo(240)
    },
    {
      id: "rev-darmawan-1",
      transactionId: "tx-hist-darmawan-1",
      farmerId: "farmer-darmawan",
      farmerName: "Pak Darmawan (Lembang Agri)",
      collectorId: "collector-caringin",
      collectorName: "UD Pasar Induk Caringin",
      commodity: "Cabai Merah",
      claimedGrade: "Grade B",
      rating: 3.6,
      freshnessNote: "Cukup segar, sedikit lembap di lapisan bawah",
      gradeComplianceNote: "Grade B sesuai, ada campuran ukuran kecil ~10%",
      weightShrinkagePercent: 3.1,
      conditionNotes: "Pengiriman tepat waktu, namun perlu sortasi ulang untuk kelas ritel.",
      createdAt: minutesAgo(300)
    },
    {
      id: "rev-siti-1",
      transactionId: "tx-hist-siti-1",
      farmerId: "farmer-siti",
      farmerName: "Ibu Siti Aminah (Tani Makmur Majalengka)",
      collectorId: "collector-cirebon",
      collectorName: "CV Agro Jagasatru Cirebon",
      commodity: "Bawang Merah",
      claimedGrade: "Grade A",
      rating: 4.8,
      freshnessNote: "Umbi kering simpan optimal, kulit mengilap",
      gradeComplianceNote: "Sesuai Grade A diameter > 2,5 cm",
      weightShrinkagePercent: 0.9,
      conditionNotes: "Kadar air rendah, tidak ada umbi busuk, karung jaring tertimbang akurat.",
      createdAt: minutesAgo(180)
    },
    {
      id: "rev-sutrisno-1",
      transactionId: "tx-seed-jagung-done",
      farmerId: "farmer-sutrisno",
      farmerName: "Pak Sutrisno (Koperasi Tani Indramayu)",
      collectorId: "collector-gedebage",
      collectorName: "Koperasi Pakan Gedebage",
      commodity: "Jagung",
      claimedGrade: "Grade A",
      rating: 4.9,
      freshnessNote: "Jagung pipil kering kadar air 14%",
      gradeComplianceNote: "Sesuai Grade A",
      weightShrinkagePercent: 0.6,
      conditionNotes: "Biji bersih, kadar air seragam 14%, tidak berjamur.",
      createdAt: minutesAgo(95)
    }
  ];
  const cabaiPendingRoute = calculateFuelSplit(62.4, fuelConfig, 95, "road_estimate_fallback");
  const cabaiPendingCards = buildDualRateCards({
    offer: offers[0],
    demand: demands[0],
    volumeKg: 800,
    dealPricePerKg: 34200,
    routeFuel: cabaiPendingRoute,
    farmerReviews: [reviews[0], reviews[1]],
    farmerReasoningSummary: "Rute Cikajang, Garut ke Pasar Induk Caringin, Bandung hanya 124,8 km PP sehingga potongan 50% BBM Dexlite sangat ringan (Rp 99.106) dan petani menerima bersih Rp 27.260.894 (Rp 34.076/kg).",
    collectorReputationSummary: "Reputasi Pak Hendra sangat baik: rata-rata 4,9/5 dari 2 pengiriman sebelumnya di Jawa Barat dengan susut bobot di bawah 1,5%."
  });
  const cabaiDoneRoute = calculateFuelSplit(62.4, fuelConfig, 98, "road_estimate_fallback");
  const cabaiDoneCards = buildDualRateCards({
    offer: offers[0],
    demand: demands[0],
    volumeKg: 600,
    dealPricePerKg: 35e3,
    routeFuel: cabaiDoneRoute,
    farmerReviews: [reviews[0]],
    farmerReasoningSummary: "Pembelian historis Cabai Merah Grade A dari Garut ke Caringin pada Rp 35.000/kg menghasilkan margin sehat bagi kedua pihak."
  });
  const bawangRoute = calculateFuelSplit(54.2, fuelConfig, 80, "road_estimate_fallback");
  const bawangCards = buildDualRateCards({
    offer: offers[2],
    demand: demands[2],
    volumeKg: 1e3,
    dealPricePerKg: 28e3,
    routeFuel: bawangRoute,
    farmerReviews: [reviews[3]],
    farmerReasoningSummary: "Rute Argapura, Majalengka ke Pasar Jagasatru, Cirebon sepanjang 108,4 km PP menghemat biaya BBM dibanding tujuan lintas Jawa Barat bagian barat."
  });
  const jagungRoute = calculateFuelSplit(96.5, fuelConfig, 130, "road_estimate_fallback");
  const jagungCards = buildDualRateCards({
    offer: offers[3],
    demand: demands[4],
    volumeKg: 1500,
    dealPricePerKg: 5900,
    routeFuel: jagungRoute,
    farmerReviews: [reviews[4]],
    farmerReasoningSummary: "Rute Haurgeulis, Indramayu ke Pasar Gedebage, Bandung sepanjang 193 km PP dengan harga kesepakatan Rp 5.900/kg."
  });
  const transactions = [
    {
      id: "tx-seed-cabai-pending",
      offerId: offers[0].id,
      demandId: demands[0].id,
      farmerId: offers[0].farmerId,
      farmerName: offers[0].farmerName,
      collectorId: demands[0].collectorId,
      collectorName: demands[0].collectorName,
      commodity: "Cabai Merah",
      grade: "Grade A",
      volumeKg: 800,
      dealPricePerKg: 34200,
      routeFuel: cabaiPendingRoute,
      farmerRateCard: cabaiPendingCards.farmerRateCard,
      collectorRateCard: cabaiPendingCards.collectorRateCard,
      status: "PENDING_APPROVAL",
      farmerApproved: false,
      collectorApproved: false,
      attemptNumber: 1,
      auditLogId: "audit-seed-cabai",
      createdAt: minutesAgo(18),
      updatedAt: minutesAgo(18)
    },
    {
      id: "tx-seed-cabai-caringin-done",
      offerId: offers[0].id,
      demandId: demands[0].id,
      farmerId: offers[0].farmerId,
      farmerName: offers[0].farmerName,
      collectorId: demands[0].collectorId,
      collectorName: demands[0].collectorName,
      commodity: "Cabai Merah",
      grade: "Grade A",
      volumeKg: 600,
      dealPricePerKg: 35e3,
      routeFuel: cabaiDoneRoute,
      farmerRateCard: cabaiDoneCards.farmerRateCard,
      collectorRateCard: cabaiDoneCards.collectorRateCard,
      status: "COMPLETED_REVIEWED",
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: "audit-seed-cabai",
      deliverySchedule: {
        dispatchWindow: "Minggu lalu, 05:00 \u2013 07:30 WIB",
        pickupLocation: "Cikajang, Garut",
        dropoffLocation: "Pasar Induk Caringin, Bandung",
        vehicleRecommendation: "Truk Ringan / Pikap L300",
        instructions: "Kemasan keranjang berventilasi baik, surat jalan digital tersedia.",
        confirmedAt: minutesAgo(170)
      },
      reviewId: "rev-hendra-1",
      createdAt: minutesAgo(200),
      dealLockedAt: minutesAgo(170),
      deliveredAt: minutesAgo(130),
      reviewedAt: minutesAgo(120),
      updatedAt: minutesAgo(120)
    },
    {
      id: "tx-seed-bawang-done",
      offerId: offers[2].id,
      demandId: demands[2].id,
      farmerId: offers[2].farmerId,
      farmerName: offers[2].farmerName,
      collectorId: demands[2].collectorId,
      collectorName: demands[2].collectorName,
      commodity: "Bawang Merah",
      grade: "Grade A",
      volumeKg: 1e3,
      dealPricePerKg: 28e3,
      routeFuel: bawangRoute,
      farmerRateCard: bawangCards.farmerRateCard,
      collectorRateCard: bawangCards.collectorRateCard,
      status: "COMPLETED_REVIEWED",
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: "audit-seed-bawang",
      deliverySchedule: {
        dispatchWindow: "3 hari lalu, 06:00 \u2013 08:30 WIB",
        pickupLocation: "Argapura, Majalengka",
        dropoffLocation: "Pasar Jagasatru, Cirebon",
        vehicleRecommendation: "Truk Ringan / Pikap L300",
        instructions: "Gunakan karung jaring 25 kg kering simpan.",
        confirmedAt: minutesAgo(260)
      },
      reviewId: "rev-siti-1",
      createdAt: minutesAgo(300),
      dealLockedAt: minutesAgo(260),
      deliveredAt: minutesAgo(195),
      reviewedAt: minutesAgo(180),
      updatedAt: minutesAgo(180)
    },
    {
      id: "tx-seed-jagung-done",
      offerId: offers[3].id,
      demandId: demands[4].id,
      farmerId: offers[3].farmerId,
      farmerName: offers[3].farmerName,
      collectorId: demands[4].collectorId,
      collectorName: demands[4].collectorName,
      commodity: "Jagung",
      grade: "Grade A",
      volumeKg: 1500,
      dealPricePerKg: 5900,
      routeFuel: jagungRoute,
      farmerRateCard: jagungCards.farmerRateCard,
      collectorRateCard: jagungCards.collectorRateCard,
      status: "COMPLETED_REVIEWED",
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: "audit-seed-jagung",
      deliverySchedule: {
        dispatchWindow: "5 hari lalu, 04:30 \u2013 07:30 WIB",
        pickupLocation: "Haurgeulis, Indramayu",
        dropoffLocation: "Pasar Gedebage, Bandung",
        vehicleRecommendation: "Truk Engkel / Pikap Bak Terbuka",
        instructions: "Gunakan terpal kedap air saat perjalanan menuju Bandung.",
        confirmedAt: minutesAgo(130)
      },
      reviewId: "rev-sutrisno-1",
      createdAt: minutesAgo(155),
      dealLockedAt: minutesAgo(130),
      deliveredAt: minutesAgo(105),
      reviewedAt: minutesAgo(95),
      updatedAt: minutesAgo(95)
    }
  ];
  const auditLogs = [
    {
      id: "audit-seed-cabai",
      commodity: "Cabai Merah",
      triggerType: "manual",
      modelUsed: "gemini-3.5-flash-lite",
      elapsedMs: 2450,
      fuelConfigSnapshot: fuelConfig,
      toolCalls: [
        {
          step: 1,
          toolName: "get_active_offers",
          arguments: { commodity_type: "Cabai Merah" },
          resultSummary: "Ditemukan 2 stok aktif Jawa Barat (Garut Grade A & Bandung Barat Grade B).",
          durationMs: 12
        },
        {
          step: 2,
          toolName: "get_active_demands",
          arguments: { commodity_type: "Cabai Merah" },
          resultSummary: "Ditemukan 2 permintaan aktif (Bandung & Bekasi).",
          durationMs: 10
        },
        {
          step: 3,
          toolName: "calculate_route_and_fuel",
          arguments: {
            origin_label: "Cikajang, Garut",
            dest_label: "Pasar Induk Caringin, Bandung"
          },
          resultSummary: "Rute Jawa Barat 62,4 km (124,8 km PP), BBM Dexlite 50:50 = Rp 99.106 per pihak.",
          durationMs: 320
        },
        {
          step: 4,
          toolName: "get_farmer_quality_history",
          arguments: { farmer_id: "farmer-hendra" },
          resultSummary: "Rating rata-rata 4,9/5 dari 2 pengiriman sebelumnya.",
          durationMs: 8
        },
        {
          step: 5,
          toolName: "generate_rate_cards",
          arguments: {
            offer_id: "offer-cabai-garut",
            demand_id: "demand-cabai-caringin",
            volume_kg: 800,
            deal_price_per_kg: 34200
          },
          resultSummary: "Dual Rate Card diterbitkan. Menunggu persetujuan kedua pihak.",
          durationMs: 16
        }
      ],
      reasoningTrace: "Pasangan Cikajang, Garut ke Pasar Induk Caringin, Bandung terpilih karena kualitas Grade A (rating 4,9/5), jarak PP pendek 124,8 km, serta potongan BBM Dexlite 50:50 ringan sehingga harga bersih petani mencapai Rp 34.076/kg dan biaya tiba pengepul Rp 34.324/kg.",
      selectedMatch: {
        offerId: offers[0].id,
        demandId: demands[0].id,
        transactionId: "tx-seed-cabai-pending",
        farmerNetTotalIdr: cabaiPendingCards.farmerRateCard.netTotalReceivedIdr,
        collectorLandedCostIdr: cabaiPendingCards.collectorRateCard.landedCostTotalIdr
      },
      outcome: "matched",
      createdAt: minutesAgo(18)
    }
  ];
  const cashflowEntries = [
    {
      id: "cf-f-1",
      ownerId: "farmer-hendra",
      ownerRole: "farmer",
      ownerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      type: "income",
      amountIdr: 21e6,
      category: "Penjualan Panen",
      description: "Penjualan Cabai Merah 600 kg ke UD Pasar Induk Caringin",
      commodity: "Cabai Merah",
      quantityKg: 600,
      source: "transaction",
      date: daysAgoDate(6),
      createdAt: minutesAgo(120)
    },
    {
      id: "cf-f-2",
      ownerId: "farmer-hendra",
      ownerRole: "farmer",
      ownerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      type: "expense",
      amountIdr: 85e4,
      category: "Sarana Produksi",
      description: "Beli pupuk NPK dan obat jamur lahan Cikajang",
      source: "telegram",
      date: daysAgoDate(4),
      createdAt: minutesAgo(90)
    },
    {
      id: "cf-f-3",
      ownerId: "farmer-hendra",
      ownerRole: "farmer",
      ownerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      type: "expense",
      amountIdr: 6e5,
      category: "Tenaga Kerja",
      description: "Upah petik pagi 4 pekerja harian",
      source: "web_chat",
      date: daysAgoDate(2),
      createdAt: minutesAgo(60)
    },
    {
      id: "cf-c-1",
      ownerId: "collector-caringin",
      ownerRole: "collector",
      ownerName: "UD Pasar Induk Caringin",
      type: "expense",
      amountIdr: 21099106,
      category: "Pembelian Komoditas",
      description: "Beli Cabai Merah 600 kg dari Pak Hendra (termasuk BBM 50%)",
      commodity: "Cabai Merah",
      quantityKg: 600,
      source: "transaction",
      date: daysAgoDate(6),
      createdAt: minutesAgo(120)
    },
    {
      id: "cf-c-2",
      ownerId: "collector-caringin",
      ownerRole: "collector",
      ownerName: "UD Pasar Induk Caringin",
      type: "expense",
      amountIdr: 32e4,
      category: "Kemasan & Gudang",
      description: "Beli keranjang plastik berventilasi dan es balok",
      source: "telegram",
      date: daysAgoDate(3),
      createdAt: minutesAgo(75)
    },
    {
      id: "cf-c-3",
      ownerId: "collector-caringin",
      ownerRole: "collector",
      ownerName: "UD Pasar Induk Caringin",
      type: "expense",
      amountIdr: 45e4,
      category: "BBM & Logistik",
      description: "Isi Dexlite armada pengantaran pasar Bandung",
      source: "web_chat",
      date: daysAgoDate(1),
      createdAt: minutesAgo(40)
    }
  ];
  const chatMessages = [
    {
      id: "chat-f-welcome",
      ownerId: "farmer-hendra",
      ownerRole: "farmer",
      role: "assistant",
      content: 'Halo Pak Hendra! Saya siap membantu analisis harga jual wajar di Jawa Barat (berdasarkan modal tanam, waktu panen, dan harga pasar) serta mencatat pemasukan/pengeluaran. Contoh: "Modal cabai saya 24rb/kg, cocok jual berapa?" atau "Beli pupuk 150rb".',
      source: "web",
      createdAt: minutesAgo(10)
    },
    {
      id: "chat-c-welcome",
      ownerId: "collector-caringin",
      ownerRole: "collector",
      role: "assistant",
      content: 'Halo tim UD Pasar Induk Caringin! Saya siap membandingkan harga komoditas Jawa Barat dengan riwayat pembelian Anda, memberi rekomendasi waktu beli per 1 kg, dan merekap pengeluaran bulanan (${currentMonth}). Contoh: "Bandingkan harga cabai sekarang" atau "Bayar solar 200rb".'.replace(
        "${currentMonth}",
        currentMonth
      ),
      source: "web",
      createdAt: minutesAgo(10)
    }
  ];
  const telegramLinks = [
    {
      ownerId: "farmer-hendra",
      ownerRole: "farmer",
      ownerName: "Pak Hendra Wijaya (Poktan Cikajang)",
      linkCode: generateTelegramLinkCode("farmer"),
      linked: false
    },
    {
      ownerId: "collector-caringin",
      ownerRole: "collector",
      ownerName: "UD Pasar Induk Caringin",
      linkCode: generateTelegramLinkCode("collector"),
      linked: false
    }
  ];
  return {
    fuelConfig,
    users,
    offers,
    demands,
    transactions,
    reviews,
    auditLogs,
    rejectedPairs: [],
    cashflowEntries,
    chatMessages,
    telegramLinks
  };
}
function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}
function loadDatabase() {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedDatabaseState();
    saveDatabase(seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed.users || parsed.users.length === 0 || !parsed.fuelConfig?.sourceMode || !parsed.cashflowEntries || !parsed.chatMessages || !parsed.telegramLinks) {
      const seed = createSeedDatabaseState();
      saveDatabase(seed);
      return seed;
    }
    return parsed;
  } catch {
    const seed = createSeedDatabaseState();
    saveDatabase(seed);
    return seed;
  }
}
function saveDatabase(state) {
  ensureDataDir();
  const tempFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), "utf-8");
  fs.renameSync(tempFile, DB_FILE);
}

// server/aiAgent.ts
import crypto3 from "crypto";
import { GoogleGenAI } from "@google/genai";

// server/routesService.ts
var routeCache = {};
function makeRouteKey(origin, dest) {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}`;
}
async function computeRoadRouteAndFuel(origin, dest, fuelConfig) {
  const cacheKey = makeRouteKey(origin, dest);
  const cached = routeCache[cacheKey];
  if (cached) {
    return {
      result: calculateFuelSplit(
        cached.oneWayDistanceKm,
        fuelConfig,
        cached.estimatedDurationMinutes,
        cached.routeSource,
        cached.encodedPolyline
      ),
      quotaExceeded: false
    };
  }
  const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (apiKey && apiKey !== "MY_GOOGLE_MAPS_API_KEY") {
    try {
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
          "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio"
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: origin.lat,
                longitude: origin.lng
              }
            }
          },
          destination: {
            location: {
              latLng: {
                latitude: dest.lat,
                longitude: dest.lng
              }
            }
          },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
          computeAlternativeRoutes: false,
          routeModifiers: {
            avoidTolls: false,
            avoidHighways: false,
            avoidFerries: true
          },
          languageCode: "id-ID",
          units: "METRIC"
        })
      });
      if (response.status === 429) {
        const fallbackKm2 = estimateRoadDistanceFallbackKm(origin, dest);
        return {
          result: calculateFuelSplit(fallbackKm2, fuelConfig, void 0, "road_estimate_fallback"),
          quotaExceeded: true
        };
      }
      if (response.ok) {
        const payload = await response.json();
        if (payload.error?.status === "RESOURCE_EXHAUSTED") {
          const fallbackKm2 = estimateRoadDistanceFallbackKm(origin, dest);
          return {
            result: calculateFuelSplit(fallbackKm2, fuelConfig, void 0, "road_estimate_fallback"),
            quotaExceeded: true
          };
        }
        const primaryRoute = payload.routes?.[0];
        if (primaryRoute && typeof primaryRoute.distanceMeters === "number" && primaryRoute.distanceMeters > 0) {
          const oneWayDistanceKm = Math.round(primaryRoute.distanceMeters / 1e3 * 10) / 10;
          const seconds = primaryRoute.duration ? parseInt(primaryRoute.duration.replace("s", ""), 10) : Math.round(oneWayDistanceKm / 48 * 3600);
          const estimatedDurationMinutes = Math.max(5, Math.round(seconds / 60));
          const encodedPolyline = primaryRoute.polyline?.encodedPolyline;
          routeCache[cacheKey] = {
            oneWayDistanceKm,
            estimatedDurationMinutes,
            encodedPolyline,
            routeSource: "google_routes_api"
          };
          return {
            result: calculateFuelSplit(
              oneWayDistanceKm,
              fuelConfig,
              estimatedDurationMinutes,
              "google_routes_api",
              encodedPolyline
            ),
            quotaExceeded: false
          };
        }
      }
    } catch (err) {
      console.warn("Routes API request failed, falling back to calibrated road estimate:", err);
    }
  }
  const fallbackKm = estimateRoadDistanceFallbackKm(origin, dest);
  routeCache[cacheKey] = {
    oneWayDistanceKm: fallbackKm,
    estimatedDurationMinutes: Math.max(10, Math.round(fallbackKm / 48 * 60)),
    routeSource: "road_estimate_fallback"
  };
  return {
    result: calculateFuelSplit(fallbackKm, fuelConfig, void 0, "road_estimate_fallback"),
    quotaExceeded: false
  };
}

// server/aiAgent.ts
var PRIMARY_MODEL = "gemini-3.5-flash-lite";
var FALLBACK_MODEL = "gemini-4-hydrogen";
function isTransientGeminiError(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|500|429|UNAVAILABLE|high demand|overloaded|temporarily|rate limit|ECONNRESET|ETIMEDOUT|TIMEOUT/i.test(
    msg
  );
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY belum tersedia di server. Silakan periksa panel Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
async function createInteractionWithRetry(ai, params, maxAttempts = 2, timeoutMs = 12e3) {
  let lastError2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const apiPromise = params.model === "gemini-4-hydrogen" ? ai.interactions.create({
        model: params.model,
        input: params.input,
        ...params.previous_interaction_id ? { previous_interaction_id: params.previous_interaction_id } : {},
        system_instruction: params.system_instruction,
        tools: params.tools,
        generation_config: { thinking_level: "low" }
      }) : ai.interactions.create({
        model: params.model,
        input: params.input,
        ...params.previous_interaction_id ? { previous_interaction_id: params.previous_interaction_id } : {},
        system_instruction: params.system_instruction,
        tools: params.tools
      });
      return await Promise.race([
        apiPromise,
        new Promise(
          (_, reject) => setTimeout(() => reject(new Error(`TIMEOUT ${timeoutMs}ms on ${params.model}`)), timeoutMs)
        )
      ]);
    } catch (err) {
      lastError2 = err;
      if (!isTransientGeminiError(err) || attempt === maxAttempts) {
        throw err;
      }
      await sleep(600 * attempt);
    }
  }
  throw lastError2;
}
var AGENT_TOOLS = [
  {
    type: "function",
    name: "get_active_offers",
    description: "Mengambil daftar penawaran stok petani yang berstatus ACTIVE untuk jenis komoditas tertentu.",
    parameters: {
      type: "object",
      properties: {
        commodity_type: {
          type: "string",
          description: "Jenis komoditas, misal: Cabai Merah, Bawang Merah, Jagung."
        }
      },
      required: ["commodity_type"]
    }
  },
  {
    type: "function",
    name: "get_active_demands",
    description: "Mengambil daftar permintaan pengepul yang berstatus ACTIVE untuk jenis komoditas tertentu.",
    parameters: {
      type: "object",
      properties: {
        commodity_type: {
          type: "string",
          description: "Jenis komoditas yang dicari pengepul."
        }
      },
      required: ["commodity_type"]
    }
  },
  {
    type: "function",
    name: "calculate_route_and_fuel",
    description: "Menghitung jarak rute jalan raya truk/pikap pulang-pergi (d_PP) dari lokasi lahan petani ke gudang pengepul, biaya BBM total (C_BBM), serta pembagian biaya BBM 50:50 (C_Petani dan C_Pengepul) dalam Rupiah.",
    parameters: {
      type: "object",
      properties: {
        origin_lat: { type: "number", description: "Latitude lokasi lahan petani" },
        origin_lng: { type: "number", description: "Longitude lokasi lahan petani" },
        origin_label: { type: "string", description: "Label nama lokasi lahan petani" },
        dest_lat: { type: "number", description: "Latitude lokasi gudang pengepul" },
        dest_lng: { type: "number", description: "Longitude lokasi gudang pengepul" },
        dest_label: { type: "string", description: "Label nama lokasi gudang pengepul" }
      },
      required: ["origin_lat", "origin_lng", "origin_label", "dest_lat", "dest_lng", "dest_label"]
    }
  },
  {
    type: "function",
    name: "get_farmer_quality_history",
    description: "Mengambil daftar rating historis dan catatan ulasan kualitas hasil panen petani dari transaksi-transaksi terdahulu.",
    parameters: {
      type: "object",
      properties: {
        farmer_id: { type: "string", description: "ID unik petani" }
      },
      required: ["farmer_id"]
    }
  },
  {
    type: "function",
    name: "generate_rate_cards",
    description: "Menyusun dan menerbitkan Dual Rate Card terpisah untuk Petani dan Pengepul lalu menyimpan kandidat pasangan optimal dengan status PENDING_APPROVAL.",
    parameters: {
      type: "object",
      properties: {
        offer_id: { type: "string", description: "ID penawaran petani terpilih" },
        demand_id: { type: "string", description: "ID permintaan pengepul terpilih" },
        volume_kg: {
          type: "number",
          description: "Volume transaksi dalam kg (tidak melebihi sisa stok petani maupun kebutuhan pengepul)"
        },
        deal_price_per_kg: {
          type: "number",
          description: "Harga deal per kg dalam IDR (antara harga jual harapan petani dan harga beli maksimal pengepul)"
        },
        farmer_reasoning_summary: {
          type: "string",
          description: "Penjelasan singkat & jelas dalam Bahasa Indonesia kepada petani mengapa pengepul ini dipilih, lengkap dengan angka komparasi pendapatan bersih & jarak BBM."
        },
        collector_reputation_summary: {
          type: "string",
          description: "Ringkasan klaim grade saat ini beserta rangkuman riwayat ulasan kualitas petani dalam Bahasa Indonesia untuk pengepul."
        }
      },
      required: [
        "offer_id",
        "demand_id",
        "volume_kg",
        "deal_price_per_kg",
        "farmer_reasoning_summary",
        "collector_reputation_summary"
      ]
    }
  }
];
var SYSTEM_INSTRUCTION = `Anda adalah Agen AI Broker Agrikultur Otonom pada platform TaniTera khusus wilayah Provinsi Jawa Barat.
Tugas Anda adalah mencocokkan penawaran petani dan permintaan pengepul di Jawa Barat secara objektif dan optimal sesuai aturan berikut:
1. Pada langkah pertama, panggil get_active_offers dan get_active_demands secara bersamaan (paralel) untuk komoditas yang diminta.
2. Periksa setiap pasangan kandidat yang belum ditolak (tidak masuk daftar rejected_pairs), belum berstatus PENDING_APPROVAL, dan memenuhi kecocokan grade (Grade A >= Grade B >= Grade C) serta harga beli maksimal pengepul >= harga jual harapan petani.
3. Pada langkah kedua, panggil calculate_route_and_fuel dan get_farmer_quality_history secara bersamaan (paralel) untuk pasangan-pasangan yang kompatibel.
4. Lakukan penalaran multi-variabel (Multi-Variable Reasoning):
   - Prioritaskan Harga Bersih Diterima Petani tertinggi = (volume * deal_price_per_kg) - C_Petani.
   - Pastikan Total Biaya Mendarat (Landed Cost) per kg Pengepul tetap wajar dan transparan.
   - Anda DIWAJIBKAN memilih pasangan dengan jarak lebih jauh JIKA secara matematis menghasilkan Harga Bersih Petani lebih tinggi dan memenuhi standar kualitas minimal pengepul.
   - Pertimbangkan rekam jejak ulasan kualitas petani untuk kecocokan syarat kualitas pengepul.
5. Setelah menentukan SATU pasangan terbaik, panggil generate_rate_cards tepat satu kali dengan volume optimal = min(remainingStockKg, remainingNeededKg) dan harga deal yang optimal di antara harga harapan petani dan harga beli maksimal pengepul.
6. Jika TIDAK ADA pasangan yang kompatibel (karena stok habis, semua pasangan sudah ditolak, harga tidak bertemu, atau grade tidak memenuhi), jangan panggil generate_rate_cards dan jelaskan alasannya secara ringkas dalam Bahasa Indonesia.
7. Setelah memanggil generate_rate_cards, berikan ringkasan penalaran final dalam 2-4 kalimat Bahasa Indonesia yang jernih dan memuat angka nyata.`;
async function runAiMatchmakingAgent(commodity, triggerType = "manual", triggeredByTransactionId) {
  const startedAt = Date.now();
  const auditId = `audit-${crypto3.randomUUID().slice(0, 8)}`;
  const toolCalls = [];
  const matchBox = { transaction: null };
  let routeQuotaExceeded = false;
  const computedRoutesByPair = {};
  const dbSnapshot = loadDatabase();
  const fuelConfig = dbSnapshot.fuelConfig;
  const ai = getGeminiClient();
  const rejectedSummary = dbSnapshot.rejectedPairs.length > 0 ? `Pasangan yang SUDAH DITOLAK dan TIDAK BOLEH dipilih lagi: ${JSON.stringify(
    dbSnapshot.rejectedPairs.map((p) => ({ offer_id: p.offerId, demand_id: p.demandId }))
  )}.` : "Belum ada pasangan yang ditolak.";
  const pendingPairs = dbSnapshot.transactions.filter((t) => t.status === "PENDING_APPROVAL").map((t) => ({ offer_id: t.offerId, demand_id: t.demandId }));
  const pendingSummary = pendingPairs.length > 0 ? `Pasangan yang SEDANG MENUNGGU PERSETUJUAN (jangan diduplikasi): ${JSON.stringify(pendingPairs)}.` : "";
  const userPrompt = triggerType === "auto_fallback_rematch" ? `Jalankan Auto-Fallback Re-matching untuk komoditas "${commodity}" karena kandidat sebelumnya ditolak. Cari kandidat alternatif terbaik berikutnya. ${rejectedSummary} ${pendingSummary}` : `Jalankan matchmaking optimal untuk komoditas "${commodity}". ${rejectedSummary} ${pendingSummary}`;
  let stepCounter = 0;
  let finalReasoningText = "";
  let activeModel = PRIMARY_MODEL;
  let interaction;
  try {
    interaction = await createInteractionWithRetry(
      ai,
      {
        model: PRIMARY_MODEL,
        input: userPrompt,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: AGENT_TOOLS
      },
      2
    );
  } catch (err) {
    if (!isTransientGeminiError(err)) {
      throw err;
    }
    activeModel = FALLBACK_MODEL;
    interaction = await createInteractionWithRetry(
      ai,
      {
        model: FALLBACK_MODEL,
        input: userPrompt,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: AGENT_TOOLS
      },
      2
    );
  }
  for (let turn = 0; turn < 8; turn++) {
    const functionCalls = (interaction.steps ?? []).filter(
      (step) => step.type === "function_call"
    );
    if (functionCalls.length === 0) {
      finalReasoningText = interaction.output_text?.trim() || "";
      break;
    }
    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const t0 = Date.now();
        const args = call.arguments ?? {};
        let output;
        let resultSummary = "";
        try {
          const currentDb = loadDatabase();
          if (call.name === "get_active_offers") {
            const targetCommodity = String(args.commodity_type || commodity);
            const activeOffers = currentDb.offers.filter(
              (o) => o.commodity.toLowerCase() === targetCommodity.toLowerCase() && o.status === "ACTIVE" && o.remainingStockKg > 0
            );
            output = activeOffers.map((o) => ({
              offer_id: o.id,
              farmer_id: o.farmerId,
              farmer_name: o.farmerName,
              commodity: o.commodity,
              remaining_stock_kg: o.remainingStockKg,
              expected_price_per_kg: o.expectedPricePerKg,
              grade: o.grade,
              location: o.location
            }));
            resultSummary = `Ditemukan ${activeOffers.length} penawaran aktif untuk ${targetCommodity}.`;
          } else if (call.name === "get_active_demands") {
            const targetCommodity = String(args.commodity_type || commodity);
            const activeDemands = currentDb.demands.filter(
              (d) => d.commodity.toLowerCase() === targetCommodity.toLowerCase() && d.status === "ACTIVE" && d.remainingNeededKg > 0
            );
            output = activeDemands.map((d) => ({
              demand_id: d.id,
              collector_id: d.collectorId,
              collector_name: d.collectorName,
              commodity: d.commodity,
              remaining_needed_kg: d.remainingNeededKg,
              max_price_per_kg: d.maxPricePerKg,
              min_grade: d.minGrade,
              location: d.location
            }));
            resultSummary = `Ditemukan ${activeDemands.length} permintaan aktif untuk ${targetCommodity}.`;
          } else if (call.name === "calculate_route_and_fuel") {
            const origin = {
              lat: Number(args.origin_lat),
              lng: Number(args.origin_lng),
              label: String(args.origin_label || "Lahan Petani")
            };
            const dest = {
              lat: Number(args.dest_lat),
              lng: Number(args.dest_lng),
              label: String(args.dest_label || "Gudang Pengepul")
            };
            const routeRes = await computeRoadRouteAndFuel(origin, dest, currentDb.fuelConfig);
            if (routeRes.quotaExceeded) {
              routeQuotaExceeded = true;
            }
            const pairKey = `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}->${dest.lat.toFixed(3)},${dest.lng.toFixed(3)}`;
            computedRoutesByPair[pairKey] = routeRes.result;
            output = {
              one_way_distance_km: routeRes.result.oneWayDistanceKm,
              round_trip_distance_km: routeRes.result.roundTripDistanceKm,
              estimated_duration_minutes: routeRes.result.estimatedDurationMinutes,
              fuel_liters_needed: routeRes.result.fuelLitersNeeded,
              total_fuel_cost_idr: routeRes.result.totalFuelCostIdr,
              farmer_fuel_share_50pct_idr: routeRes.result.farmerFuelShareIdr,
              collector_fuel_share_50pct_idr: routeRes.result.collectorFuelShareIdr,
              route_source: routeRes.result.routeSource
            };
            resultSummary = `Rute ${origin.label} \u2192 ${dest.label}: ${routeRes.result.oneWayDistanceKm} km (${routeRes.result.roundTripDistanceKm} km PP), BBM total Rp ${routeRes.result.totalFuelCostIdr.toLocaleString("id-ID")} (50:50 = Rp ${routeRes.result.farmerFuelShareIdr.toLocaleString("id-ID")}/pihak).`;
          } else if (call.name === "get_farmer_quality_history") {
            const farmerId = String(args.farmer_id || "");
            const farmerReviews = currentDb.reviews.filter((r) => r.farmerId === farmerId);
            const avgRating = farmerReviews.length > 0 ? Math.round(
              farmerReviews.reduce((s, r) => s + r.rating, 0) / farmerReviews.length * 10
            ) / 10 : null;
            output = {
              farmer_id: farmerId,
              review_count: farmerReviews.length,
              average_rating: avgRating,
              reviews: farmerReviews.map((r) => ({
                rating: r.rating,
                claimed_grade: r.claimedGrade,
                freshness_note: r.freshnessNote,
                grade_compliance_note: r.gradeComplianceNote,
                weight_shrinkage_percent: r.weightShrinkagePercent,
                condition_notes: r.conditionNotes,
                created_at: r.createdAt
              }))
            };
            resultSummary = farmerReviews.length > 0 ? `Petani ${farmerId}: rata-rata rating ${avgRating}/5 dari ${farmerReviews.length} ulasan historis.` : `Petani ${farmerId}: belum memiliki ulasan kualitas historis.`;
          } else if (call.name === "generate_rate_cards") {
            const offerId = String(args.offer_id || "");
            const demandId = String(args.demand_id || "");
            const farmerReasoningSummary = String(args.farmer_reasoning_summary || "");
            const collectorReputationSummary = String(args.collector_reputation_summary || "");
            const txResult = await dbLock.runExclusive(async () => {
              const db = loadDatabase();
              const offer = db.offers.find((o) => o.id === offerId && o.status === "ACTIVE");
              const demand = db.demands.find((d) => d.id === demandId && d.status === "ACTIVE");
              if (!offer || !demand) {
                return { error: "Penawaran atau permintaan sudah tidak aktif." };
              }
              if (offer.commodity !== demand.commodity) {
                return { error: "Komoditas penawaran dan permintaan tidak cocok." };
              }
              if (!isGradeCompatible(offer.grade, demand.minGrade)) {
                return { error: `Grade ${offer.grade} tidak memenuhi syarat minimal ${demand.minGrade}.` };
              }
              const isRejected = db.rejectedPairs.some(
                (p) => p.offerId === offer.id && p.demandId === demand.id
              );
              if (isRejected) {
                return { error: "Pasangan ini sudah pernah ditolak sebelumnya." };
              }
              const isDuplicatePending = db.transactions.some(
                (t) => t.offerId === offer.id && t.demandId === demand.id && t.status === "PENDING_APPROVAL"
              );
              if (isDuplicatePending) {
                return { error: "Pasangan ini sudah memiliki Rate Card berstatus PENDING_APPROVAL." };
              }
              const maxAllowedVol = Math.min(offer.remainingStockKg, demand.remainingNeededKg);
              const requestedVol = Number(args.volume_kg) || maxAllowedVol;
              const volumeKg = Math.max(1, Math.min(maxAllowedVol, Math.round(requestedVol)));
              const recommendedPrice = computeNegotiatedDealPricePerKg(
                offer.expectedPricePerKg,
                demand.maxPricePerKg
              );
              if (recommendedPrice === null) {
                return { error: "Harga beli maksimal pengepul di bawah harga harapan petani." };
              }
              const rawPrice = Number(args.deal_price_per_kg) || recommendedPrice;
              const dealPricePerKg = Math.min(
                demand.maxPricePerKg,
                Math.max(offer.expectedPricePerKg, Math.round(rawPrice))
              );
              const pairKey = `${offer.location.lat.toFixed(3)},${offer.location.lng.toFixed(3)}->${demand.location.lat.toFixed(3)},${demand.location.lng.toFixed(3)}`;
              let routeFuel = computedRoutesByPair[pairKey];
              if (!routeFuel) {
                const routeRes = await computeRoadRouteAndFuel(
                  offer.location,
                  demand.location,
                  db.fuelConfig
                );
                if (routeRes.quotaExceeded) routeQuotaExceeded = true;
                routeFuel = routeRes.result;
              }
              const farmerReviews = db.reviews.filter((r) => r.farmerId === offer.farmerId);
              const { farmerRateCard, collectorRateCard } = buildDualRateCards({
                offer,
                demand,
                volumeKg,
                dealPricePerKg,
                routeFuel,
                farmerReviews,
                farmerReasoningSummary: farmerReasoningSummary || `Pengepul ${demand.collectorName} terpilih karena menghasilkan harga bersih tertinggi sebesar Rp ${(volumeKg * dealPricePerKg - routeFuel.farmerFuelShareIdr).toLocaleString("id-ID")}.`,
                collectorReputationSummary
              });
              const priorAttemptsForCommodity = db.transactions.filter(
                (t) => t.commodity === offer.commodity && (t.offerId === offer.id || t.demandId === demand.id) && t.status === "REJECTED"
              ).length;
              const now = (/* @__PURE__ */ new Date()).toISOString();
              const newTx = {
                id: `tx-${crypto3.randomUUID().slice(0, 8)}`,
                offerId: offer.id,
                demandId: demand.id,
                farmerId: offer.farmerId,
                farmerName: offer.farmerName,
                collectorId: demand.collectorId,
                collectorName: demand.collectorName,
                commodity: offer.commodity,
                grade: offer.grade,
                volumeKg,
                dealPricePerKg,
                routeFuel,
                farmerRateCard,
                collectorRateCard,
                status: "PENDING_APPROVAL",
                farmerApproved: false,
                collectorApproved: false,
                attemptNumber: priorAttemptsForCommodity + 1,
                auditLogId: auditId,
                createdAt: now,
                updatedAt: now
              };
              db.transactions.unshift(newTx);
              saveDatabase(db);
              return { transaction: newTx };
            });
            if ("error" in txResult) {
              output = { status: "error", message: txResult.error };
              resultSummary = `Gagal menerbitkan Rate Card: ${txResult.error}`;
            } else {
              matchBox.transaction = txResult.transaction;
              output = {
                status: "PENDING_APPROVAL",
                transaction_id: txResult.transaction.id,
                farmer_rate_card: txResult.transaction.farmerRateCard,
                collector_rate_card: txResult.transaction.collectorRateCard
              };
              resultSummary = `Dual Rate Card ${txResult.transaction.id} diterbitkan (${txResult.transaction.farmerName} \u2194 ${txResult.transaction.collectorName}, ${txResult.transaction.volumeKg} kg @ Rp ${txResult.transaction.dealPricePerKg.toLocaleString("id-ID")}/kg).`;
            }
          } else {
            output = { error: `Unknown tool: ${call.name}` };
            resultSummary = `Tool tidak dikenal: ${call.name}`;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          output = { error: msg };
          resultSummary = `Error eksekusi tool ${call.name}: ${msg}`;
        }
        stepCounter += 1;
        toolCalls.push({
          step: stepCounter,
          toolName: call.name,
          arguments: args,
          resultSummary,
          durationMs: Date.now() - t0
        });
        return {
          type: "function_result",
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output)
        };
      })
    );
    try {
      interaction = await createInteractionWithRetry(
        ai,
        {
          model: activeModel,
          previous_interaction_id: interaction.id,
          input: resultSteps,
          system_instruction: SYSTEM_INSTRUCTION,
          tools: AGENT_TOOLS
        },
        3
      );
    } catch (err) {
      if (activeModel === PRIMARY_MODEL && isTransientGeminiError(err)) {
        activeModel = FALLBACK_MODEL;
        const collectedSummary = toolCalls.map((t) => `${t.toolName}: ${t.resultSummary}`).join("\n");
        interaction = await createInteractionWithRetry(
          ai,
          {
            model: FALLBACK_MODEL,
            input: `${userPrompt}

Ringkasan hasil tool sejauh ini:
${collectedSummary}

Lanjutkan proses dengan memanggil tool yang tersisa (termasuk generate_rate_cards jika belum dipanggil) lalu berikan kesimpulan singkat.`,
            system_instruction: SYSTEM_INSTRUCTION,
            tools: AGENT_TOOLS
          },
          2
        );
      } else {
        throw err;
      }
    }
  }
  const createdTransaction = matchBox.transaction;
  const rawReasoning = finalReasoningText || interaction.output_text?.trim() || (createdTransaction ? createdTransaction.farmerRateCard.aiReasoningSummary : `Tidak ditemukan pasangan kandidat baru yang memenuhi kriteria harga, stok, dan grade untuk ${commodity}.`);
  finalReasoningText = rawReasoning.replace(/\*\*/g, "").replace(/`/g, "");
  const auditLog = {
    id: auditId,
    commodity,
    triggerType,
    triggeredByTransactionId,
    modelUsed: activeModel,
    elapsedMs: Date.now() - startedAt,
    fuelConfigSnapshot: fuelConfig,
    toolCalls,
    reasoningTrace: finalReasoningText,
    selectedMatch: createdTransaction ? {
      offerId: createdTransaction.offerId,
      demandId: createdTransaction.demandId,
      transactionId: createdTransaction.id,
      farmerNetTotalIdr: createdTransaction.farmerRateCard.netTotalReceivedIdr,
      collectorLandedCostIdr: createdTransaction.collectorRateCard.landedCostTotalIdr
    } : void 0,
    outcome: createdTransaction ? "matched" : "no_viable_match",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await dbLock.runExclusive(() => {
    const db = loadDatabase();
    db.auditLogs.unshift(auditLog);
    saveDatabase(db);
  });
  return {
    auditLog,
    transaction: createdTransaction,
    quotaExceeded: routeQuotaExceeded
  };
}

// server/chatAssistant.ts
import crypto4 from "crypto";
import { GoogleGenAI as GoogleGenAI2 } from "@google/genai";
var PRIMARY_MODEL2 = "gemini-3.5-flash-lite";
var FALLBACK_MODEL2 = "gemini-4-hydrogen";
function getGeminiClient2() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") return null;
  return new GoogleGenAI2({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function cleanReplyText(text) {
  return text.replace(/\*\*/g, "").replace(/`/g, "").trim();
}
var CASHFLOW_TOOL = {
  type: "function",
  name: "record_cashflow_entry",
  description: "Mencatat transaksi pemasukan atau pengeluaran pengguna (petani atau pengepul) ke buku kas bulanan di database TaniTera.",
  parameters: {
    type: "object",
    properties: {
      type: {
        type: "string",
        enum: ["income", "expense"],
        description: "income untuk pemasukan/penjualan, expense untuk pengeluaran/pembelian."
      },
      amount_idr: {
        type: "number",
        description: "Nominal uang dalam Rupiah penuh (misal 150rb = 150000, 1.5jt = 1500000)."
      },
      category: {
        type: "string",
        description: "Kategori ringkas: Sarana Produksi, Tenaga Kerja, BBM & Logistik, Kemasan & Gudang, Pembelian Komoditas, Penjualan Panen, atau Operasional."
      },
      description: {
        type: "string",
        description: "Deskripsi singkat transaksi."
      },
      commodity: {
        type: "string",
        description: "Nama komoditas jika ada (Cabai Merah, Bawang Merah, Jagung, Tomat, Kentang, Beras Organik)."
      },
      quantity_kg: {
        type: "number",
        description: "Jumlah kilogram jika disebutkan."
      },
      date: {
        type: "string",
        description: "Tanggal transaksi dalam format YYYY-MM-DD (default hari ini)."
      }
    },
    required: ["type", "amount_idr", "category", "description"]
  }
};
async function processAssistantMessage(params) {
  const { user, source } = params;
  const trimmedText = params.text.trim();
  if (!trimmedText) {
    throw new Error("Pesan tidak boleh kosong.");
  }
  if (user.role === "admin") {
    throw new Error("Akun Admin Master bersifat Read-Only dan tidak memiliki akses Chat AI.");
  }
  const ownerRole = user.role;
  const ownerId = user.linkedEntityId || user.id;
  const todayIso = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const currentMonth = todayIso.slice(0, 7);
  const userMessage = {
    id: `msg-${crypto4.randomUUID().slice(0, 8)}`,
    ownerId,
    ownerRole,
    role: "user",
    content: trimmedText,
    source,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  let recordedEntry = null;
  let assistantReply = "";
  const dbSnapshot = loadDatabase();
  const marketSummaries = computeCommodityMarketSummaries(dbSnapshot.offers, dbSnapshot.demands).filter(
    (m) => m.offerCount > 0 || m.demandCount > 0
  );
  const myCashflows = dbSnapshot.cashflowEntries.filter((c) => c.ownerId === ownerId);
  const monthlySummary = summarizeMonthlyCashflow(myCashflows, currentMonth);
  const myTransactions = dbSnapshot.transactions.filter(
    (t) => ownerRole === "farmer" ? t.farmerId === ownerId : t.collectorId === ownerId
  );
  const collectorComparisons = ownerRole === "collector" ? buildCollectorPriceComparisons(ownerId, dbSnapshot.offers, dbSnapshot.transactions) : [];
  const contextSummary = {
    role: ownerRole === "farmer" ? "Petani" : "Pengepul",
    userName: user.displayName,
    region: "Provinsi Jawa Barat",
    today: todayIso,
    currentMonth,
    fuelConfig: {
      product: dbSnapshot.fuelConfig.pertaminaProduct,
      pricePerLiterIdr: dbSnapshot.fuelConfig.pricePerLiterIdr,
      sourceMode: dbSnapshot.fuelConfig.sourceMode
    },
    marketAveragesWestJavaPerKg: marketSummaries,
    monthlyCashflow: monthlySummary,
    recentCashflowEntries: myCashflows.slice(0, 8),
    recentTransactions: myTransactions.slice(0, 6).map((t) => ({
      commodity: t.commodity,
      grade: t.grade,
      volumeKg: t.volumeKg,
      dealPricePerKg: t.dealPricePerKg,
      status: t.status,
      counterparty: ownerRole === "farmer" ? t.collectorName : t.farmerName
    })),
    ...ownerRole === "collector" ? { historicalPriceComparisons: collectorComparisons } : {}
  };
  const systemInstruction = ownerRole === "farmer" ? `Anda adalah Asisten Keuangan & Harga TaniTera khusus PETANI di Provinsi Jawa Barat.
Jawab ringkas, ramah, dan langsung pada angka nyata dalam Bahasa Indonesia tanpa format markdown (** atau \`).
Kemampuan utama Anda:
1. Rekomendasi Harga Jual (Fair Pricing): bantu petani menilai apakah harga jual sudah pas berdasarkan (a) modal tanam/operasional yang disebutkan petani, (b) waktu panen, dan (c) rata-rata harga pasar Jawa Barat per 1 kg dari konteks database. Jelaskan dengan jelas apakah terlalu murah, pas/kompetitif, atau terlalu mahal.
2. Pencatatan Pemasukan & Pengeluaran: jika pesan pengguna menyatakan pembelian, pengeluaran, penjualan, atau pemasukan (misal "Beli pupuk 150rb" atau "Jual cabai 50kg total 1.5jt"), WAJIB panggil tool record_cashflow_entry dengan nominal Rupiah penuh lalu konfirmasikan catatan yang tersimpan beserta total kas bulan ${currentMonth}.
3. Jika pesan hanya pertanyaan harga/analisis/rekap bulanan, jangan panggil tool pencatatan.` : `Anda adalah Asisten Keuangan & Harga TaniTera khusus PENGEPUL di Provinsi Jawa Barat.
Jawab ringkas, tajam, dan berbasis angka nyata dalam Bahasa Indonesia tanpa format markdown (** atau \`).
Kemampuan utama Anda:
1. Komparasi Harga Historis: bandingkan harga komoditas saat ini di Jawa Barat terhadap riwayat transaksi sebelumnya milik pengepul ini (tandai jika harga sekarang paling murah dibanding pembelian sebelumnya).
2. Analisis Waktu Pembelian (Buying Timing): rekomendasikan kapan waktu pas membeli berdasarkan rata-rata harga pasar petani Jawa Barat per 1 kg.
3. Pencatatan Pengeluaran Bulanan: jika pesan pengguna menyatakan pembelian, biaya operasional, ongkos BBM, atau pengeluaran lain (misal "Bayar solar 200rb"), WAJIB panggil tool record_cashflow_entry dengan nominal Rupiah penuh lalu konfirmasikan catatan serta total pengeluaran bulan ${currentMonth}.
4. Jika pesan hanya pertanyaan harga/timing/rekap, jangan panggil tool pencatatan.`;
  const ai = getGeminiClient2();
  if (ai) {
    try {
      const promptInput = `Sumber pesan: ${source === "telegram" ? "Bot Telegram" : "Chat Web"}
Konteks data pengguna & pasar Jawa Barat:
${JSON.stringify(contextSummary)}

Pesan pengguna:
"${trimmedText}"`;
      let interaction = await ai.interactions.create({
        model: PRIMARY_MODEL2,
        input: promptInput,
        system_instruction: systemInstruction,
        tools: [CASHFLOW_TOOL],
        store: false
      });
      const functionCalls = (interaction.steps ?? []).filter(
        (step) => step.type === "function_call" && step.name === "record_cashflow_entry"
      );
      if (functionCalls.length > 0) {
        const call = functionCalls[0];
        const args = call.arguments ?? {};
        const amountIdr = Math.round(Number(args.amount_idr));
        const type = args.type === "income" ? "income" : "expense";
        const commodityRaw = typeof args.commodity === "string" ? args.commodity : void 0;
        const matchedCommodity = COMMODITIES.find(
          (c) => c.toLowerCase() === (commodityRaw || "").toLowerCase()
        );
        if (Number.isFinite(amountIdr) && amountIdr >= 500) {
          const entryDate = typeof args.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : todayIso;
          recordedEntry = await dbLock.runExclusive(() => {
            const db = loadDatabase();
            const entry = {
              id: `cf-${crypto4.randomUUID().slice(0, 8)}`,
              ownerId,
              ownerRole,
              ownerName: user.displayName,
              type,
              amountIdr,
              category: String(args.category || (type === "income" ? "Penjualan Panen" : "Operasional")),
              description: String(args.description || trimmedText).slice(0, 180),
              commodity: matchedCommodity,
              quantityKg: Number.isFinite(Number(args.quantity_kg)) && Number(args.quantity_kg) > 0 ? Math.round(Number(args.quantity_kg) * 10) / 10 : void 0,
              source: source === "telegram" ? "telegram" : "web_chat",
              date: entryDate,
              createdAt: (/* @__PURE__ */ new Date()).toISOString()
            };
            db.cashflowEntries.unshift(entry);
            saveDatabase(db);
            return entry;
          });
          const updatedCashflows = loadDatabase().cashflowEntries.filter((c) => c.ownerId === ownerId);
          const updatedMonthly = summarizeMonthlyCashflow(updatedCashflows, currentMonth);
          try {
            const followup = await ai.interactions.create({
              model: PRIMARY_MODEL2,
              input: [
                { type: "user_input", content: [{ type: "text", text: promptInput }] },
                ...interaction.steps ?? [],
                {
                  type: "function_result",
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    saved: true,
                    entry: recordedEntry,
                    updatedMonthlySummary: updatedMonthly
                  })
                }
              ],
              system_instruction: systemInstruction,
              tools: [CASHFLOW_TOOL],
              store: false
            });
            assistantReply = cleanReplyText(followup.output_text || "");
          } catch {
            assistantReply = `Tercatat via ${source === "telegram" ? "Telegram" : "Chat Web"}: ${recordedEntry.type === "income" ? "Pemasukan" : "Pengeluaran"} Rp ${recordedEntry.amountIdr.toLocaleString("id-ID")} (${recordedEntry.category}) \u2014 ${recordedEntry.description}. Total pengeluaran bulan ini: Rp ${updatedMonthly.totalExpenseIdr.toLocaleString("id-ID")}.`;
          }
        }
      } else {
        assistantReply = cleanReplyText(interaction.output_text || "");
      }
    } catch {
      try {
        const fb = await ai.interactions.create({
          model: FALLBACK_MODEL2,
          input: `Konteks:
${JSON.stringify(contextSummary)}

Pesan pengguna:
"${trimmedText}"`,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: "low" },
          store: false
        });
        assistantReply = cleanReplyText(fb.output_text || "");
      } catch {
        assistantReply = "";
      }
    }
  }
  if (!recordedEntry) {
    const parsedIntent = parseCashflowFromText(trimmedText, ownerRole);
    if (parsedIntent) {
      recordedEntry = await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const entry = {
          id: `cf-${crypto4.randomUUID().slice(0, 8)}`,
          ownerId,
          ownerRole,
          ownerName: user.displayName,
          type: parsedIntent.type,
          amountIdr: parsedIntent.amountIdr,
          category: parsedIntent.category,
          description: parsedIntent.description,
          commodity: parsedIntent.commodity,
          quantityKg: parsedIntent.quantityKg,
          source: source === "telegram" ? "telegram" : "web_chat",
          date: todayIso,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.cashflowEntries.unshift(entry);
        saveDatabase(db);
        return entry;
      });
    }
  }
  if (!assistantReply) {
    const refreshed = loadDatabase().cashflowEntries.filter((c) => c.ownerId === ownerId);
    const updatedMonthly = summarizeMonthlyCashflow(refreshed, currentMonth);
    if (recordedEntry) {
      assistantReply = `Tercatat via ${source === "telegram" ? "Telegram" : "Chat Web"}: ${recordedEntry.type === "income" ? "Pemasukan" : "Pengeluaran"} Rp ${recordedEntry.amountIdr.toLocaleString("id-ID")} (${recordedEntry.category}) \u2014 ${recordedEntry.description}. Rekap bulan ${currentMonth}: Pemasukan Rp ${updatedMonthly.totalIncomeIdr.toLocaleString(
        "id-ID"
      )}, Pengeluaran Rp ${updatedMonthly.totalExpenseIdr.toLocaleString("id-ID")}.`;
    } else if (ownerRole === "collector" && collectorComparisons.length > 0) {
      const top = collectorComparisons[0];
      assistantReply = `Rata-rata harga ${top.commodity} di Jawa Barat saat ini Rp ${top.currentAveragePricePerKg.toLocaleString(
        "id-ID"
      )}/kg (terendah Rp ${top.currentLowestPricePerKg.toLocaleString("id-ID")}/kg). ${top.recommendation}`;
    } else if (marketSummaries.length > 0) {
      const m = marketSummaries[0];
      assistantReply = `Rata-rata harga ${m.commodity} di Jawa Barat saat ini Rp ${m.averageFarmerPricePerKg.toLocaleString(
        "id-ID"
      )}/kg (rentang Rp ${m.minFarmerPricePerKg.toLocaleString("id-ID")} \u2013 Rp ${m.maxFarmerPricePerKg.toLocaleString(
        "id-ID"
      )}/kg). Kirimkan modal tanam per kg untuk mendapat rekomendasi harga jual ideal.`;
    } else {
      assistantReply = 'Pesan diterima. Silakan tanyakan harga pasar Jawa Barat atau kirim catatan seperti "Beli pupuk 150rb".';
    }
  }
  const assistantMessage = {
    id: `msg-${crypto4.randomUUID().slice(0, 8)}`,
    ownerId,
    ownerRole,
    role: "assistant",
    content: assistantReply,
    source,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await dbLock.runExclusive(() => {
    const db = loadDatabase();
    db.chatMessages.push(userMessage, assistantMessage);
    const others = db.chatMessages.filter((m) => m.ownerId !== ownerId);
    const mine = db.chatMessages.filter((m) => m.ownerId === ownerId).slice(-80);
    db.chatMessages = [...others, ...mine];
    saveDatabase(db);
  });
  return { userMessage, assistantMessage, recordedEntry };
}

// server/telegramBot.ts
var POLL_TIMEOUT_SECONDS = 25;
var RETRY_BACKOFF_MS = 5e3;
var mode = "simulation";
var pollingActive = false;
var pollingAbortController = null;
var webhookUrl = null;
var lastPollAt = null;
var lastError = null;
var updateOffset = 0;
var processedUpdates = 0;
var pollingLoopPromise = null;
function getBotToken() {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
}
function getWebhookSecret() {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
}
function isPrivateOrLocalHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower === "127.0.0.1" || lower === "0.0.0.0" || lower === "::1" || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
function resolveWebhookUrl(inputUrl) {
  const raw = (inputUrl ?? process.env.APP_URL ?? "").trim();
  if (!raw || raw === "MY_APP_URL") {
    return {
      url: null,
      error: "APP_URL belum dikonfigurasi. Isi URL HTTPS publik aplikasi terlebih dahulu."
    };
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { url: null, error: "Format URL webhook tidak valid." };
  }
  if (parsed.protocol !== "https:") {
    return {
      url: null,
      error: "Telegram mewajibkan URL webhook menggunakan HTTPS."
    };
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    return {
      url: null,
      error: "URL lokal/privat tidak dapat menerima webhook Telegram. Gunakan mode Long Polling untuk lokal/preview."
    };
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  const finalPath = normalizedPath.endsWith("/api/telegram/webhook") ? normalizedPath : `${normalizedPath}/api/telegram/webhook`;
  return { url: `${parsed.origin}${finalPath}` };
}
function sanitizeTelegramError(err, fallback) {
  const token = getBotToken();
  const msg = err instanceof Error ? err.message : fallback;
  return token ? msg.replaceAll(token, "[REDACTED]") : msg;
}
async function callTelegramApi(method, payload, signal) {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: "TELEGRAM_BOT_TOKEN belum dikonfigurasi." };
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: payload ? "POST" : "GET",
    headers: payload ? { "Content-Type": "application/json" } : void 0,
    body: payload ? JSON.stringify(payload) : void 0,
    signal
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(data.ok),
    result: data.result,
    description: data.description,
    error_code: data.error_code ?? (res.ok ? void 0 : res.status)
  };
}
async function sendTelegramReply(chatId, text) {
  if (!getBotToken()) return;
  try {
    await callTelegramApi("sendMessage", { chat_id: chatId, text });
  } catch {
  }
}
async function handleTelegramUpdate(update) {
  const message = update?.message;
  const text = typeof message?.text === "string" ? message.text.trim() : "";
  const chatId = message?.chat?.id !== void 0 ? String(message.chat.id) : "";
  const username = typeof message?.from?.username === "string" ? message.from.username : void 0;
  if (!chatId || !text) {
    return { ok: true, ignored: true };
  }
  const startMatch = text.match(/^\/start\s+([A-Z0-9-]+)$/i);
  if (startMatch) {
    const code = startMatch[1].toUpperCase();
    const linkedResult = await dbLock.runExclusive(() => {
      const db2 = loadDatabase();
      const link2 = db2.telegramLinks.find((l) => l.linkCode.toUpperCase() === code);
      if (!link2) return null;
      link2.linked = true;
      link2.telegramChatId = chatId;
      link2.telegramUsername = username || `chat_${chatId.slice(-4)}`;
      link2.linkedAt = (/* @__PURE__ */ new Date()).toISOString();
      saveDatabase(db2);
      return { ...link2 };
    });
    if (!linkedResult) {
      await sendTelegramReply(
        chatId,
        "Kode tautan tidak ditemukan. Silakan salin kode terbaru dari menu Chat AI di aplikasi TaniTera."
      );
      return { ok: true, linked: false };
    }
    await sendTelegramReply(
      chatId,
      `Akun TaniTera "${linkedResult.ownerName}" berhasil ditautkan! Kirim pesan seperti "Beli pupuk 150rb" atau "Jual cabai 50kg total 1.5jt" untuk mencatat otomatis.`
    );
    return { ok: true, linked: true, ownerId: linkedResult.ownerId };
  }
  const db = loadDatabase();
  const link = db.telegramLinks.find((l) => l.linked && l.telegramChatId === chatId);
  if (!link) {
    await sendTelegramReply(
      chatId,
      "Akun Anda belum ditautkan. Kirim perintah: /start KODE_TAUTAN dari menu Chat AI TaniTera."
    );
    return { ok: true, linked: false };
  }
  const userRecord = db.users.find((u) => (u.linkedEntityId || u.id) === link.ownerId);
  if (!userRecord) {
    return { ok: true, error: "Akun terkait tidak ditemukan." };
  }
  const turn = await processAssistantMessage({
    user: toPublicUser(userRecord),
    text,
    source: "telegram"
  });
  await sendTelegramReply(chatId, turn.assistantMessage.content);
  processedUpdates += 1;
  return { ok: true, recorded: Boolean(turn.recordedEntry) };
}
function delay(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}
async function runPollingLoop(controller) {
  while (!controller.signal.aborted) {
    try {
      const res = await callTelegramApi(
        "getUpdates",
        {
          offset: updateOffset,
          timeout: POLL_TIMEOUT_SECONDS,
          allowed_updates: ["message"]
        },
        controller.signal
      );
      if (controller.signal.aborted) break;
      if (!res.ok) {
        if (res.error_code === 409) {
          lastError = "Konflik 409: Webhook masih aktif di Telegram. Hapus webhook atau gunakan mode Webhook.";
          console.warn(`[Telegram] ${lastError}`);
          pollingActive = false;
          mode = "webhook";
          break;
        }
        lastError = res.description || `getUpdates gagal (kode ${res.error_code ?? "unknown"})`;
        await delay(RETRY_BACKOFF_MS, controller.signal);
        continue;
      }
      lastPollAt = (/* @__PURE__ */ new Date()).toISOString();
      lastError = null;
      const updates = Array.isArray(res.result) ? res.result : [];
      for (const update of updates) {
        if (typeof update.update_id === "number") {
          updateOffset = Math.max(updateOffset, update.update_id + 1);
        }
        try {
          await handleTelegramUpdate(update);
        } catch (err) {
          lastError = sanitizeTelegramError(err, "Gagal memproses pesan dari getUpdates.");
        }
      }
    } catch (err) {
      if (controller.signal.aborted) break;
      lastError = sanitizeTelegramError(err, "Koneksi Long Polling Telegram terputus sementara.");
      await delay(RETRY_BACKOFF_MS, controller.signal);
    }
  }
  pollingActive = false;
}
function stopTelegramPolling() {
  if (pollingAbortController) {
    pollingAbortController.abort();
    pollingAbortController = null;
  }
  pollingActive = false;
}
async function startTelegramPolling(options) {
  if (!getBotToken()) {
    mode = "simulation";
    pollingActive = false;
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: "TELEGRAM_BOT_TOKEN belum dikonfigurasi di environment server."
    };
  }
  if (options?.deleteExistingWebhook) {
    try {
      const del = await callTelegramApi("deleteWebhook", { drop_pending_updates: false });
      if (!del.ok) {
        return {
          ok: false,
          status: getTelegramTransportStatus(),
          error: del.description || "Gagal menghapus webhook lama sebelum mengaktifkan Long Polling."
        };
      }
      webhookUrl = null;
    } catch (err) {
      return {
        ok: false,
        status: getTelegramTransportStatus(),
        error: sanitizeTelegramError(err, "Gagal menghubungi Telegram API untuk deleteWebhook.")
      };
    }
  }
  if (pollingActive) {
    mode = "polling";
    return { ok: true, status: getTelegramTransportStatus() };
  }
  stopTelegramPolling();
  const controller = new AbortController();
  pollingAbortController = controller;
  pollingActive = true;
  mode = "polling";
  lastError = null;
  pollingLoopPromise = runPollingLoop(controller).finally(() => {
    if (pollingAbortController === controller) {
      pollingAbortController = null;
      pollingLoopPromise = null;
    }
  });
  console.log("[Telegram] Long Polling (getUpdates) fallback aktif.");
  return { ok: true, status: getTelegramTransportStatus() };
}
async function setupTelegramWebhook(customUrl) {
  if (!getBotToken()) {
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: "TELEGRAM_BOT_TOKEN belum dikonfigurasi di environment server."
    };
  }
  const resolved = resolveWebhookUrl(customUrl);
  if (!resolved.url) {
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: resolved.error
    };
  }
  const secret = getWebhookSecret();
  const payload = {
    url: resolved.url,
    allowed_updates: ["message"]
  };
  if (secret) {
    payload.secret_token = secret;
  }
  try {
    const res = await callTelegramApi("setWebhook", payload);
    if (!res.ok) {
      lastError = res.description || "Telegram menolak pendaftaran webhook.";
      return {
        ok: false,
        status: getTelegramTransportStatus(),
        error: lastError
      };
    }
    stopTelegramPolling();
    webhookUrl = resolved.url;
    mode = "webhook";
    lastError = null;
    console.log(`[Telegram] Webhook berhasil didaftarkan ke ${resolved.url}`);
    return {
      ok: true,
      description: res.description || "Webhook Telegram berhasil didaftarkan.",
      status: getTelegramTransportStatus()
    };
  } catch (err) {
    const msg = sanitizeTelegramError(err, "Gagal menghubungi Telegram API saat mendaftarkan webhook.");
    lastError = msg;
    return {
      ok: false,
      status: getTelegramTransportStatus(),
      error: msg
    };
  }
}
function getTelegramTransportStatus() {
  const suggested = resolveWebhookUrl();
  return {
    configured: Boolean(getBotToken()),
    mode: getBotToken() ? mode : "simulation",
    pollingActive: Boolean(getBotToken()) && pollingActive,
    webhookUrl,
    suggestedWebhookUrl: suggested.url,
    lastPollAt,
    lastError,
    processedUpdates
  };
}
async function initializeTelegramTransport() {
  if (!getBotToken()) {
    mode = "simulation";
    return;
  }
  const configuredMode = (process.env.TELEGRAM_MODE || "auto").trim().toLowerCase();
  if (configuredMode === "polling") {
    await startTelegramPolling({ deleteExistingWebhook: true });
    return;
  }
  if (configuredMode === "webhook") {
    mode = "webhook";
    webhookUrl = resolveWebhookUrl().url;
    return;
  }
  try {
    const info = await callTelegramApi("getWebhookInfo");
    const existingUrl = info.ok && typeof info.result?.url === "string" ? info.result.url.trim() : "";
    if (existingUrl) {
      webhookUrl = existingUrl;
      mode = "webhook";
      console.log(`[Telegram] Webhook aktif terdeteksi (${existingUrl}); mode Webhook digunakan.`);
      return;
    }
  } catch (err) {
    lastError = sanitizeTelegramError(err, "Gagal memeriksa getWebhookInfo saat startup.");
  }
  await startTelegramPolling({ deleteExistingWebhook: false });
}

// server.ts
var PORT = Number(process.env.PORT) || 3e3;
function slugifyId(prefix, name) {
  const clean = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 28);
  return `${prefix}-${clean || crypto5.randomUUID().slice(0, 6)}`;
}
function buildScopedState(db, user) {
  const marketSummaries = computeCommodityMarketSummaries(db.offers, db.demands);
  if (user.role === "admin") {
    return {
      fuelConfig: db.fuelConfig,
      offers: db.offers,
      demands: db.demands,
      transactions: db.transactions,
      reviews: db.reviews,
      auditLogs: db.auditLogs,
      rejectedPairs: db.rejectedPairs,
      marketSummaries,
      adminAnalytics: computeAdminAnalytics(db.offers, db.demands, db.transactions)
    };
  }
  const entityId = user.linkedEntityId || user.id;
  const scopedTransactions = db.transactions.filter(
    (tx) => user.role === "farmer" ? tx.farmerId === entityId : tx.collectorId === entityId
  );
  return {
    fuelConfig: db.fuelConfig,
    offers: db.offers,
    demands: db.demands,
    transactions: scopedTransactions,
    reviews: db.reviews,
    auditLogs: db.auditLogs.slice(0, 15),
    rejectedPairs: db.rejectedPairs,
    marketSummaries
  };
}
function getScopedKpis(scoped) {
  return computeKpiMetrics(scoped.offers, scoped.demands, scoped.transactions);
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  const requireAuth = createAuthMiddleware(() => loadDatabase().users);
  app.post("/api/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) {
      res.status(400).json({ error: "Email dan kata sandi wajib diisi." });
      return;
    }
    const db = loadDatabase();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: "Email atau kata sandi tidak cocok." });
      return;
    }
    const publicUser = toPublicUser(user);
    const token = createSessionToken(publicUser);
    const scopedState = buildScopedState(db, publicUser);
    res.json({
      token,
      user: publicUser,
      state: scopedState,
      kpis: getScopedKpis(scopedState)
    });
  });
  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = req.authUser;
    const db = loadDatabase();
    const scopedState = buildScopedState(db, user);
    res.json({
      user,
      state: scopedState,
      kpis: getScopedKpis(scopedState)
    });
  });
  app.post("/api/auth/logout", (_req, res) => {
    res.json({ ok: true });
  });
  app.post("/api/telegram/webhook", async (req, res) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = String(req.headers["x-telegram-bot-api-secret-token"] || "");
      const a = Buffer.from(provided, "utf-8");
      const b = Buffer.from(expectedSecret, "utf-8");
      if (a.length !== b.length || !crypto5.timingSafeEqual(a, b)) {
        res.status(401).json({ error: "Secret webhook Telegram tidak valid." });
        return;
      }
    }
    try {
      const result = await handleTelegramUpdate(req.body ?? {});
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Gagal memproses pesan Telegram." });
    }
  });
  app.get("/api/state", requireAuth, (req, res) => {
    const db = loadDatabase();
    const scopedState = buildScopedState(db, req.authUser);
    res.json({ state: scopedState, kpis: getScopedKpis(scopedState) });
  });
  app.post("/api/offers", requireAuth, requireRole("farmer"), async (req, res) => {
    const body = req.body ?? {};
    const user = req.authUser;
    const farmerName = typeof body.farmerName === "string" && body.farmerName.trim() ? body.farmerName.trim() : user.displayName;
    const validation = validateFarmerOfferInput({
      farmerName,
      commodity: body.commodity,
      stockKg: Number(body.stockKg),
      expectedPricePerKg: Number(body.expectedPricePerKg),
      grade: body.grade,
      lat: Number(body.lat),
      lng: Number(body.lng),
      locationLabel: body.locationLabel
    });
    if (!validation.valid) {
      res.status(400).json({ error: "Validasi input penawaran petani gagal.", details: validation.errors });
      return;
    }
    const offer = await dbLock.runExclusive(() => {
      const db2 = loadDatabase();
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const farmerId = user.linkedEntityId || user.id;
      const newOffer = {
        id: `offer-${crypto5.randomUUID().slice(0, 8)}`,
        farmerId,
        farmerName,
        commodity: body.commodity,
        initialStockKg: Math.round(Number(body.stockKg)),
        remainingStockKg: Math.round(Number(body.stockKg)),
        expectedPricePerKg: Math.round(Number(body.expectedPricePerKg)),
        location: {
          lat: Number(body.lat),
          lng: Number(body.lng),
          label: String(body.locationLabel).trim()
        },
        grade: body.grade,
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now
      };
      db2.offers.unshift(newOffer);
      saveDatabase(db2);
      return newOffer;
    });
    const db = loadDatabase();
    const scopedState = buildScopedState(db, user);
    res.status(201).json({
      offer,
      state: scopedState,
      kpis: getScopedKpis(scopedState)
    });
  });
  app.post(
    "/api/demands",
    requireAuth,
    requireRole("collector"),
    async (req, res) => {
      const body = req.body ?? {};
      const user = req.authUser;
      const collectorName = typeof body.collectorName === "string" && body.collectorName.trim() ? body.collectorName.trim() : user.displayName;
      const validation = validateCollectorDemandInput({
        collectorName,
        commodity: body.commodity,
        neededKg: Number(body.neededKg),
        maxPricePerKg: Number(body.maxPricePerKg),
        minGrade: body.minGrade,
        lat: Number(body.lat),
        lng: Number(body.lng),
        locationLabel: body.locationLabel
      });
      if (!validation.valid) {
        res.status(400).json({ error: "Validasi input permintaan pengepul gagal.", details: validation.errors });
        return;
      }
      const result = await dbLock.runExclusive(() => {
        const db2 = loadDatabase();
        const collectorId = user.linkedEntityId || slugifyId("collector", collectorName);
        const gate = canCollectorCreateDemand(collectorId, db2.transactions);
        if (!gate.allowed) {
          return {
            blocked: true,
            pendingReviewTransactions: gate.pendingReviewTransactions
          };
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const newDemand = {
          id: `demand-${crypto5.randomUUID().slice(0, 8)}`,
          collectorId,
          collectorName,
          commodity: body.commodity,
          initialNeededKg: Math.round(Number(body.neededKg)),
          remainingNeededKg: Math.round(Number(body.neededKg)),
          maxPricePerKg: Math.round(Number(body.maxPricePerKg)),
          location: {
            lat: Number(body.lat),
            lng: Number(body.lng),
            label: String(body.locationLabel).trim()
          },
          minGrade: body.minGrade,
          status: "ACTIVE",
          createdAt: now,
          updatedAt: now
        };
        db2.demands.unshift(newDemand);
        saveDatabase(db2);
        return { blocked: false, demand: newDemand };
      });
      if (result.blocked) {
        res.status(409).json({
          error: "Permintaan baru diblokir: Selesaikan ulasan kualitas pasca-pengiriman terlebih dahulu.",
          pendingReviewTransactionIds: result.pendingReviewTransactions.map((t) => t.id)
        });
        return;
      }
      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.status(201).json({
        demand: result.demand,
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.post(
    "/api/agent/match",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const commodity = req.body?.commodity;
      if (!commodity || !COMMODITIES.includes(commodity)) {
        res.status(400).json({ error: "Komoditas tidak valid untuk pencocokan Agen AI." });
        return;
      }
      try {
        const matchRes = await runAiMatchmakingAgent(commodity, "manual");
        const db = loadDatabase();
        const scopedState = buildScopedState(db, req.authUser);
        res.json({
          ...matchRes,
          state: scopedState,
          kpis: getScopedKpis(scopedState)
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal menjalankan Agen AI.";
        res.status(502).json({ error: message });
      }
    }
  );
  app.post(
    "/api/transactions/:id/decision",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const txId = req.params.id;
      const user = req.authUser;
      const { actor, decision, reason } = req.body ?? {};
      if (actor !== "farmer" && actor !== "collector") {
        res.status(400).json({ error: "Aktor harus berupa farmer atau collector." });
        return;
      }
      if (actor !== user.role) {
        res.status(403).json({
          error: `Akun ${user.role === "farmer" ? "Petani" : "Pengepul"} hanya dapat mengambil keputusan atas perannya sendiri.`
        });
        return;
      }
      if (decision !== "approve" && decision !== "reject") {
        res.status(400).json({ error: "Keputusan harus berupa approve atau reject." });
        return;
      }
      let triggerRematchCommodity = null;
      const entityId = user.linkedEntityId || user.id;
      try {
        await dbLock.runExclusive(() => {
          const db2 = loadDatabase();
          const tx = db2.transactions.find((t) => t.id === txId);
          if (!tx) {
            throw Object.assign(new Error("Transaksi tidak ditemukan."), { statusCode: 404 });
          }
          if (user.role === "farmer" && tx.farmerId !== entityId || user.role === "collector" && tx.collectorId !== entityId) {
            throw Object.assign(new Error("Anda tidak memiliki akses ke transaksi ini."), {
              statusCode: 403
            });
          }
          if (tx.status !== "PENDING_APPROVAL") {
            throw Object.assign(
              new Error(`Transaksi sudah berstatus ${tx.status} dan tidak dapat diubah lagi.`),
              { statusCode: 409 }
            );
          }
          const now = (/* @__PURE__ */ new Date()).toISOString();
          if (decision === "reject") {
            if (!validateStateTransition(tx.status, "REJECTED")) {
              throw Object.assign(new Error("Transisi status ke REJECTED tidak valid."), {
                statusCode: 409
              });
            }
            tx.status = "REJECTED";
            tx.rejectedBy = actor;
            tx.rejectionReason = typeof reason === "string" && reason.trim() ? reason.trim() : actor === "farmer" ? "Ditolak oleh Petani pada gerbang persetujuan Rate Card." : "Ditolak oleh Pengepul pada gerbang persetujuan Rate Card.";
            tx.updatedAt = now;
            const alreadyRecorded = db2.rejectedPairs.some(
              (p) => p.offerId === tx.offerId && p.demandId === tx.demandId
            );
            if (!alreadyRecorded) {
              db2.rejectedPairs.push({
                offerId: tx.offerId,
                demandId: tx.demandId,
                rejectedAt: now
              });
            }
            triggerRematchCommodity = tx.commodity;
            saveDatabase(db2);
            return;
          }
          if (actor === "farmer") tx.farmerApproved = true;
          if (actor === "collector") tx.collectorApproved = true;
          tx.updatedAt = now;
          if (tx.farmerApproved && tx.collectorApproved) {
            if (!validateStateTransition(tx.status, "DEAL")) {
              throw Object.assign(new Error("Transisi status ke DEAL tidak valid."), {
                statusCode: 409
              });
            }
            const offer = db2.offers.find((o) => o.id === tx.offerId);
            const demand = db2.demands.find((d) => d.id === tx.demandId);
            if (!offer || !demand) {
              throw Object.assign(
                new Error("Data penawaran atau permintaan terkait tidak ditemukan."),
                { statusCode: 404 }
              );
            }
            const deduction = computeAtomicStockDeduction(offer, demand, tx.volumeKg);
            offer.remainingStockKg = deduction.nextOfferStockKg;
            offer.status = deduction.nextOfferStatus;
            offer.updatedAt = now;
            demand.remainingNeededKg = deduction.nextDemandNeededKg;
            demand.status = deduction.nextDemandStatus;
            demand.updatedAt = now;
            const schedule = {
              dispatchWindow: "Besok, 05:00 \u2013 08:00 WIB (Petik Pagi / Muat Gudang)",
              pickupLocation: offer.location.label,
              dropoffLocation: demand.location.label,
              vehicleRecommendation: `${db2.fuelConfig.vehicleClass} (muatan ${tx.volumeKg.toLocaleString("id-ID")} kg)`,
              instructions: `Pastikan kemasan ${tx.commodity} (${tx.grade}) berventilasi baik. Biaya BBM 50:50 (${tx.routeFuel.roundTripDistanceKm} km PP) telah terkunci pada Rate Card.`,
              confirmedAt: now
            };
            tx.status = "DEAL";
            tx.dealLockedAt = now;
            tx.deliverySchedule = schedule;
            const today = now.slice(0, 10);
            db2.cashflowEntries.unshift(
              {
                id: `cf-${crypto5.randomUUID().slice(0, 8)}`,
                ownerId: tx.farmerId,
                ownerRole: "farmer",
                ownerName: tx.farmerName,
                type: "income",
                amountIdr: tx.farmerRateCard.netTotalReceivedIdr,
                category: "Penjualan Panen",
                description: `Deal ${tx.commodity} ${tx.volumeKg} kg ke ${tx.collectorName} (bersih setelah BBM 50%)`,
                commodity: tx.commodity,
                quantityKg: tx.volumeKg,
                source: "transaction",
                date: today,
                createdAt: now
              },
              {
                id: `cf-${crypto5.randomUUID().slice(0, 8)}`,
                ownerId: tx.collectorId,
                ownerRole: "collector",
                ownerName: tx.collectorName,
                type: "expense",
                amountIdr: tx.collectorRateCard.landedCostTotalIdr,
                category: "Pembelian Komoditas",
                description: `Deal ${tx.commodity} ${tx.volumeKg} kg dari ${tx.farmerName} (termasuk BBM 50%)`,
                commodity: tx.commodity,
                quantityKg: tx.volumeKg,
                source: "transaction",
                date: today,
                createdAt: now
              }
            );
          }
          saveDatabase(db2);
        });
      } catch (err) {
        const status = err.statusCode || 400;
        const message = err instanceof Error ? err.message : "Gagal memproses keputusan.";
        res.status(status).json({ error: message });
        return;
      }
      let autoRematch = { attempted: false };
      if (triggerRematchCommodity) {
        try {
          const rematchRes = await runAiMatchmakingAgent(
            triggerRematchCommodity,
            "auto_fallback_rematch",
            txId
          );
          autoRematch = {
            attempted: true,
            newTransactionId: rematchRes.transaction?.id,
            quotaExceeded: rematchRes.quotaExceeded,
            message: rematchRes.transaction ? `Auto-Fallback aktif: Agen AI menawarkan kandidat alternatif ${rematchRes.transaction.farmerName} \u2194 ${rematchRes.transaction.collectorName}.` : "Auto-Fallback selesai: Tidak ada kandidat alternatif lain di Jawa Barat saat ini."
          };
        } catch (err) {
          autoRematch = {
            attempted: true,
            message: `Auto-Fallback gagal dijalankan: ${err instanceof Error ? err.message : String(err)}`
          };
        }
      }
      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.json({
        transaction: scopedState.transactions.find((t) => t.id === txId),
        autoRematch,
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.post(
    "/api/transactions/:id/status",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const txId = req.params.id;
      const user = req.authUser;
      const entityId = user.linkedEntityId || user.id;
      const nextStatus = req.body?.status;
      if (nextStatus !== "IN_TRANSIT" && nextStatus !== "DELIVERED") {
        res.status(400).json({ error: "Status pengiriman harus IN_TRANSIT atau DELIVERED." });
        return;
      }
      try {
        await dbLock.runExclusive(() => {
          const db2 = loadDatabase();
          const tx = db2.transactions.find((t) => t.id === txId);
          if (!tx) {
            throw Object.assign(new Error("Transaksi tidak ditemukan."), { statusCode: 404 });
          }
          if (tx.farmerId !== entityId && tx.collectorId !== entityId) {
            throw Object.assign(new Error("Anda tidak memiliki akses ke transaksi ini."), {
              statusCode: 403
            });
          }
          if (!validateStateTransition(tx.status, nextStatus)) {
            throw Object.assign(
              new Error(`Transisi status tidak diizinkan dari ${tx.status} ke ${nextStatus}.`),
              { statusCode: 409 }
            );
          }
          const now = (/* @__PURE__ */ new Date()).toISOString();
          tx.status = nextStatus;
          if (nextStatus === "DELIVERED") {
            tx.deliveredAt = now;
          }
          tx.updatedAt = now;
          saveDatabase(db2);
        });
      } catch (err) {
        const status = err.statusCode || 400;
        res.status(status).json({ error: err instanceof Error ? err.message : "Gagal memperbarui status." });
        return;
      }
      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.json({
        transaction: scopedState.transactions.find((t) => t.id === txId),
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.post(
    "/api/transactions/:id/review",
    requireAuth,
    requireRole("collector"),
    async (req, res) => {
      const txId = req.params.id;
      const user = req.authUser;
      const entityId = user.linkedEntityId || user.id;
      const body = req.body ?? {};
      const validation = validateQualityReviewInput({
        rating: Number(body.rating),
        freshnessNote: body.freshnessNote,
        gradeComplianceNote: body.gradeComplianceNote,
        weightShrinkagePercent: Number(body.weightShrinkagePercent),
        conditionNotes: body.conditionNotes
      });
      if (!validation.valid) {
        res.status(400).json({ error: "Validasi ulasan kualitas gagal.", details: validation.errors });
        return;
      }
      try {
        await dbLock.runExclusive(() => {
          const db2 = loadDatabase();
          const tx = db2.transactions.find((t) => t.id === txId);
          if (!tx) {
            throw Object.assign(new Error("Transaksi tidak ditemukan."), { statusCode: 404 });
          }
          if (tx.collectorId !== entityId) {
            throw Object.assign(new Error("Anda hanya dapat mengulas transaksi Anda sendiri."), {
              statusCode: 403
            });
          }
          if (!validateStateTransition(tx.status, "COMPLETED_REVIEWED")) {
            throw Object.assign(
              new Error(`Ulasan hanya dapat dikirim untuk transaksi berstatus DELIVERED (saat ini: ${tx.status}).`),
              { statusCode: 409 }
            );
          }
          const now = (/* @__PURE__ */ new Date()).toISOString();
          const review = {
            id: `rev-${crypto5.randomUUID().slice(0, 8)}`,
            transactionId: tx.id,
            farmerId: tx.farmerId,
            farmerName: tx.farmerName,
            collectorId: tx.collectorId,
            collectorName: tx.collectorName,
            commodity: tx.commodity,
            claimedGrade: tx.grade,
            rating: Math.round(Number(body.rating) * 10) / 10,
            freshnessNote: String(body.freshnessNote).trim(),
            gradeComplianceNote: String(body.gradeComplianceNote).trim(),
            weightShrinkagePercent: Math.round(Number(body.weightShrinkagePercent) * 10) / 10,
            conditionNotes: String(body.conditionNotes).trim(),
            createdAt: now
          };
          db2.reviews.unshift(review);
          tx.status = "COMPLETED_REVIEWED";
          tx.reviewId = review.id;
          tx.reviewedAt = now;
          tx.updatedAt = now;
          saveDatabase(db2);
        });
      } catch (err) {
        const status = err.statusCode || 400;
        res.status(status).json({ error: err instanceof Error ? err.message : "Gagal menyimpan ulasan." });
        return;
      }
      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.status(201).json({
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.get("/api/fuel/pertamina", requireAuth, (_req, res) => {
    const db = loadDatabase();
    res.json({
      region: "Jawa Barat",
      catalog: PERTAMINA_WEST_JAVA_PRICES,
      current: db.fuelConfig,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post(
    "/api/fuel/sync-pertamina",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const requestedProduct = req.body?.product || "Dexlite";
      const entry = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === requestedProduct);
      if (!entry) {
        res.status(400).json({ error: "Produk BBM Pertamina tidak dikenal." });
        return;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await dbLock.runExclusive(() => {
        const db2 = loadDatabase();
        db2.fuelConfig = {
          ...db2.fuelConfig,
          fuelType: entry.product,
          pertaminaProduct: entry.product,
          sourceMode: "pertamina_auto",
          region: "Jawa Barat",
          pricePerLiterIdr: entry.pricePerLiterIdr,
          lastSyncedAt: now,
          syncStatusMessage: `Acuan otomatis BUMN Pertamina Jawa Barat (${entry.product}: Rp ${entry.pricePerLiterIdr.toLocaleString("id-ID")}/L).`,
          updatedAt: now
        };
        saveDatabase(db2);
      });
      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser);
      res.json({
        fuelConfig: db.fuelConfig,
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.put(
    "/api/admin/fuel-config",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const {
        fuelType,
        pertaminaProduct,
        sourceMode,
        pricePerLiterIdr,
        consumptionKmPerLiter,
        vehicleClass
      } = req.body ?? {};
      const mode2 = sourceMode === "manual_fallback" ? "manual_fallback" : "pertamina_auto";
      const product = PERTAMINA_WEST_JAVA_PRICES.some(
        (p) => p.product === pertaminaProduct
      ) ? pertaminaProduct : "Dexlite";
      const refEntry = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === product);
      const resolvedPrice = mode2 === "pertamina_auto" ? refEntry.pricePerLiterIdr : Number(pricePerLiterIdr);
      const consumption = Number(consumptionKmPerLiter);
      if (!Number.isFinite(resolvedPrice) || resolvedPrice < 3e3 || resolvedPrice > 5e4) {
        res.status(400).json({ error: "Harga BBM per liter harus antara Rp 3.000 \u2013 Rp 50.000." });
        return;
      }
      if (!Number.isFinite(consumption) || consumption < 2 || consumption > 30) {
        res.status(400).json({ error: "Konsumsi BBM kendaraan harus antara 2 \u2013 30 km/liter." });
        return;
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      await dbLock.runExclusive(() => {
        const db2 = loadDatabase();
        db2.fuelConfig = {
          fuelType: typeof fuelType === "string" && fuelType.trim() ? fuelType.trim() : refEntry.product,
          pertaminaProduct: product,
          sourceMode: mode2,
          region: "Jawa Barat",
          pricePerLiterIdr: Math.round(resolvedPrice),
          consumptionKmPerLiter: Math.round(consumption * 10) / 10,
          vehicleClass: typeof vehicleClass === "string" && vehicleClass.trim() ? vehicleClass.trim() : db2.fuelConfig.vehicleClass,
          lastSyncedAt: mode2 === "pertamina_auto" ? now : db2.fuelConfig.lastSyncedAt,
          syncStatusMessage: mode2 === "pertamina_auto" ? `Acuan otomatis BUMN Pertamina Jawa Barat (${product}: Rp ${refEntry.pricePerLiterIdr.toLocaleString("id-ID")}/L).` : `Mode fallback manual aktif (Rp ${Math.round(resolvedPrice).toLocaleString("id-ID")}/L).`,
          updatedAt: now
        };
        saveDatabase(db2);
      });
      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser);
      res.json({
        fuelConfig: db.fuelConfig,
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  app.get(
    "/api/chat/state",
    requireAuth,
    requireRole("farmer", "collector"),
    (req, res) => {
      const user = req.authUser;
      const ownerId = user.linkedEntityId || user.id;
      const db = loadDatabase();
      const currentMonth = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
      const messages = db.chatMessages.filter((m) => m.ownerId === ownerId);
      const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
      const monthlySummary = summarizeMonthlyCashflow(cashflowEntries, currentMonth);
      const marketSummaries = computeCommodityMarketSummaries(db.offers, db.demands).filter(
        (m) => m.offerCount > 0 || m.demandCount > 0
      );
      const priceComparisons = user.role === "collector" ? buildCollectorPriceComparisons(ownerId, db.offers, db.transactions) : [];
      let telegramLink = db.telegramLinks.find((l) => l.ownerId === ownerId);
      if (!telegramLink) {
        const chatRole = user.role;
        telegramLink = {
          ownerId,
          ownerRole: chatRole,
          ownerName: user.displayName,
          linkCode: generateTelegramLinkCode(chatRole),
          linked: false
        };
      }
      const telegramStatus = getTelegramTransportStatus();
      res.json({
        messages,
        cashflowEntries,
        monthlySummary,
        marketSummaries,
        priceComparisons,
        telegramLink,
        telegramBotConfigured: telegramStatus.configured,
        telegramStatus
      });
    }
  );
  app.post(
    "/api/chat/message",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const text = String(req.body?.text || "").trim();
      if (!text) {
        res.status(400).json({ error: "Pesan tidak boleh kosong." });
        return;
      }
      try {
        const turn = await processAssistantMessage({
          user: req.authUser,
          text,
          source: "web"
        });
        const ownerId = req.authUser.linkedEntityId || req.authUser.id;
        const db = loadDatabase();
        const currentMonth = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
        const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
        res.json({
          ...turn,
          messages: db.chatMessages.filter((m) => m.ownerId === ownerId),
          cashflowEntries,
          monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth)
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : "Gagal memproses pesan AI." });
      }
    }
  );
  app.delete(
    "/api/chat/cashflow/:id",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const entryId = req.params.id;
      const ownerId = req.authUser.linkedEntityId || req.authUser.id;
      await dbLock.runExclusive(() => {
        const db2 = loadDatabase();
        const idx = db2.cashflowEntries.findIndex((c) => c.id === entryId && c.ownerId === ownerId);
        if (idx !== -1) {
          db2.cashflowEntries.splice(idx, 1);
          saveDatabase(db2);
        }
      });
      const db = loadDatabase();
      const currentMonth = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
      const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
      res.json({
        cashflowEntries,
        monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth)
      });
    }
  );
  app.post(
    "/api/telegram/regenerate-code",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const user = req.authUser;
      const ownerId = user.linkedEntityId || user.id;
      const updatedLink = await dbLock.runExclusive(() => {
        const db = loadDatabase();
        let link = db.telegramLinks.find((l) => l.ownerId === ownerId);
        if (!link) {
          link = {
            ownerId,
            ownerRole: user.role,
            ownerName: user.displayName,
            linkCode: generateTelegramLinkCode(user.role),
            linked: false
          };
          db.telegramLinks.push(link);
        } else {
          link.linkCode = generateTelegramLinkCode(user.role);
          link.linked = false;
          link.telegramChatId = void 0;
          link.telegramUsername = void 0;
          link.linkedAt = void 0;
        }
        saveDatabase(db);
        return { ...link };
      });
      res.json({ telegramLink: updatedLink });
    }
  );
  app.post(
    "/api/telegram/simulate",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const user = req.authUser;
      const ownerId = user.linkedEntityId || user.id;
      const text = String(req.body?.text || "").trim();
      if (!text) {
        res.status(400).json({ error: "Isi pesan Telegram tidak boleh kosong." });
        return;
      }
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        let link = db.telegramLinks.find((l) => l.ownerId === ownerId);
        if (!link) {
          link = {
            ownerId,
            ownerRole: user.role,
            ownerName: user.displayName,
            linkCode: generateTelegramLinkCode(user.role),
            linked: true,
            telegramChatId: `sim-${ownerId}`,
            telegramUsername: user.role === "farmer" ? "petani_jabar_demo" : "pengepul_bdg_demo",
            linkedAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          db.telegramLinks.push(link);
          saveDatabase(db);
        } else if (!link.linked) {
          link.linked = true;
          link.telegramChatId = `sim-${ownerId}`;
          link.telegramUsername = user.role === "farmer" ? "petani_jabar_demo" : "pengepul_bdg_demo";
          link.linkedAt = (/* @__PURE__ */ new Date()).toISOString();
          saveDatabase(db);
        }
      });
      try {
        const turn = await processAssistantMessage({
          user,
          text,
          source: "telegram"
        });
        const db = loadDatabase();
        const currentMonth = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
        const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
        const telegramLink = db.telegramLinks.find((l) => l.ownerId === ownerId);
        res.json({
          ...turn,
          telegramLink,
          messages: db.chatMessages.filter((m) => m.ownerId === ownerId),
          cashflowEntries,
          monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth)
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : "Gagal memproses simulasi Telegram." });
      }
    }
  );
  app.get("/api/telegram/status", requireAuth, (_req, res) => {
    res.json(getTelegramTransportStatus());
  });
  app.post(
    "/api/telegram/setup-webhook",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const customUrl = typeof req.body?.webhookUrl === "string" ? req.body.webhookUrl.trim() : void 0;
      const result = await setupTelegramWebhook(customUrl || void 0);
      if (!result.ok) {
        res.status(400).json({
          ok: false,
          error: result.error || "Gagal mendaftarkan webhook Telegram.",
          telegramStatus: result.status
        });
        return;
      }
      res.json({
        ok: true,
        description: result.description,
        telegramStatus: result.status
      });
    }
  );
  app.post(
    "/api/telegram/start-polling",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      const deleteExistingWebhook = Boolean(req.body?.deleteExistingWebhook);
      const result = await startTelegramPolling({ deleteExistingWebhook });
      if (!result.ok) {
        res.status(400).json({
          ok: false,
          error: result.error || "Gagal mengaktifkan Long Polling Telegram.",
          telegramStatus: result.status
        });
        return;
      }
      res.json({
        ok: true,
        telegramStatus: result.status
      });
    }
  );
  app.post("/api/routes/preview", requireAuth, async (req, res) => {
    const { origin, destination } = req.body ?? {};
    if (!origin || !destination || !Number.isFinite(Number(origin.lat)) || !Number.isFinite(Number(origin.lng)) || !Number.isFinite(Number(destination.lat)) || !Number.isFinite(Number(destination.lng))) {
      res.status(400).json({ error: "Koordinat asal dan tujuan tidak valid." });
      return;
    }
    const db = loadDatabase();
    const routeRes = await computeRoadRouteAndFuel(
      { lat: Number(origin.lat), lng: Number(origin.lng), label: String(origin.label || "Asal") },
      {
        lat: Number(destination.lat),
        lng: Number(destination.lng),
        label: String(destination.label || "Tujuan")
      },
      db.fuelConfig
    );
    res.json(routeRes);
  });
  app.post(
    "/api/admin/reset-demo",
    requireAuth,
    requireRole("farmer", "collector"),
    async (req, res) => {
      await dbLock.runExclusive(() => {
        const seed = createSeedDatabaseState();
        saveDatabase(seed);
      });
      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser);
      res.json({
        state: scopedState,
        kpis: getScopedKpis(scopedState)
      });
    }
  );
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path2.join(distPath, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`TaniTera server listening on http://localhost:${PORT}`);
    void initializeTelegramTransport();
  });
}
startServer().catch((err) => {
  console.error("Failed to start TaniTera server:", err);
  process.exit(1);
});
