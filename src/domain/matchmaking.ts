import {
  CollectorDemand,
  CollectorRateCard,
  CommodityType,
  COMMODITIES,
  Coordinates,
  FarmerOffer,
  FarmerRateCard,
  FuelConfig,
  KpiMetrics,
  QUALITY_GRADES,
  QualityGrade,
  QualityReview,
  RouteFuelResult,
  Transaction,
  TransactionStatus,
} from './types';

export const GRADE_RANK: Record<QualityGrade, number> = {
  'Grade A': 3,
  'Grade B': 2,
  'Grade C': 1,
};

export function isGradeCompatible(offerGrade: QualityGrade, minRequiredGrade: QualityGrade): boolean {
  return GRADE_RANK[offerGrade] >= GRADE_RANK[minRequiredGrade];
}

/**
 * Computes round-trip distance, fuel consumption, total BBM cost, and exact 50:50 split
 * per PRD FR-2.2:
 *   d_PP = 2 * d_oneway
 *   C_Petani = 0.5 * C_BBM
 *   C_Pengepul = 0.5 * C_BBM
 */
export function calculateFuelSplit(
  oneWayDistanceKm: number,
  fuelConfig: FuelConfig,
  estimatedDurationMinutes?: number,
  routeSource: 'google_routes_api' | 'road_estimate_fallback' = 'google_routes_api',
  encodedPolyline?: string
): RouteFuelResult {
  if (!Number.isFinite(oneWayDistanceKm) || oneWayDistanceKm < 0) {
    throw new Error('Jarak rute satu arah tidak valid.');
  }
  if (fuelConfig.consumptionKmPerLiter <= 0 || fuelConfig.pricePerLiterIdr <= 0) {
    throw new Error('Konfigurasi harga atau konsumsi BBM tidak valid.');
  }

  const roundedOneWay = Math.round(oneWayDistanceKm * 10) / 10;
  const roundTripDistanceKm = Math.round(roundedOneWay * 2 * 10) / 10;
  const fuelLitersNeeded = Math.round((roundTripDistanceKm / fuelConfig.consumptionKmPerLiter) * 100) / 100;
  const rawTotalFuelCost = Math.round((roundTripDistanceKm / fuelConfig.consumptionKmPerLiter) * fuelConfig.pricePerLiterIdr);
  // Make total an even rupiah amount so the 50:50 split sums cleanly to exact total
  const totalFuelCostIdr = rawTotalFuelCost % 2 === 0 ? rawTotalFuelCost : rawTotalFuelCost + 1;
  const farmerFuelShareIdr = totalFuelCostIdr / 2;
  const collectorFuelShareIdr = totalFuelCostIdr / 2;

  const duration =
    estimatedDurationMinutes !== undefined
      ? Math.max(1, Math.round(estimatedDurationMinutes))
      : Math.max(10, Math.round((roundedOneWay / 48) * 60));

  return {
    oneWayDistanceKm: roundedOneWay,
    roundTripDistanceKm,
    estimatedDurationMinutes: duration,
    fuelLitersNeeded,
    totalFuelCostIdr,
    farmerFuelShareIdr,
    collectorFuelShareIdr,
    encodedPolyline,
    routeSource,
  };
}

/**
 * Calibrated intercity Java road-factor fallback when Google Routes API is unavailable.
 * Applies a 1.32x road tortuosity multiplier over great-circle distance.
 */
export function estimateRoadDistanceFallbackKm(origin: Coordinates, dest: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(dest.lat - origin.lat);
  const dLng = toRad(dest.lng - origin.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(origin.lat)) *
      Math.cos(toRad(dest.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const straightKm = R * c;
  return Math.round(straightKm * 1.32 * 10) / 10;
}

/**
 * Calculates a fair negotiated deal price per kg within [farmerExpected, collectorMax].
 * Per PRD 2.1, prioritizes farmer net price optimization while staying within collector ceiling.
 */
export function computeNegotiatedDealPricePerKg(
  farmerExpectedPricePerKg: number,
  collectorMaxPricePerKg: number
): number | null {
  if (collectorMaxPricePerKg < farmerExpectedPricePerKg) {
    return null;
  }
  const spread = collectorMaxPricePerKg - farmerExpectedPricePerKg;
  // Broker assigns 65% of price spread toward farmer while giving collector 35% savings under ceiling
  const negotiated = Math.round((farmerExpectedPricePerKg + spread * 0.65) / 100) * 100;
  return Math.min(collectorMaxPricePerKg, Math.max(farmerExpectedPricePerKg, negotiated));
}

export interface BuildRateCardsParams {
  offer: FarmerOffer;
  demand: CollectorDemand;
  volumeKg: number;
  dealPricePerKg: number;
  routeFuel: RouteFuelResult;
  farmerReviews: QualityReview[];
  farmerReasoningSummary: string;
  collectorReputationSummary?: string;
}

/**
 * Generates separate, transparent Dual Rate Cards for Petani (FR-3.1) and Pengepul (FR-3.2).
 */
export function buildDualRateCards(params: BuildRateCardsParams): {
  farmerRateCard: FarmerRateCard;
  collectorRateCard: CollectorRateCard;
} {
  const {
    offer,
    demand,
    volumeKg,
    dealPricePerKg,
    routeFuel,
    farmerReviews,
    farmerReasoningSummary,
    collectorReputationSummary,
  } = params;

  const grossTotalIdr = Math.round(volumeKg * dealPricePerKg);
  const netTotalReceivedIdr = grossTotalIdr - routeFuel.farmerFuelShareIdr;
  const netPricePerKg = volumeKg > 0 ? Math.round(netTotalReceivedIdr / volumeKg) : 0;

  const landedCostTotalIdr = grossTotalIdr + routeFuel.collectorFuelShareIdr;
  const landedCostPerKg = volumeKg > 0 ? Math.round(landedCostTotalIdr / volumeKg) : 0;

  const reviewCount = farmerReviews.length;
  const averageRating =
    reviewCount > 0
      ? Math.round((farmerReviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 10) / 10
      : null;

  const autoReputationSummary =
    collectorReputationSummary ||
    (reviewCount > 0
      ? `Petani memiliki rata-rata rating ${averageRating}/5 dari ${reviewCount} pengiriman sebelumnya. Catatan terbaru: "${farmerReviews[0].conditionNotes}".`
      : 'Belum ada riwayat ulasan terdahulu; verifikasi fisik kualitas saat serah terima disarankan.');

  const farmerRateCard: FarmerRateCard = {
    volumeKg,
    dealPricePerKg,
    grossTotalIdr,
    fuelDeductionIdr: routeFuel.farmerFuelShareIdr,
    netTotalReceivedIdr,
    netPricePerKg,
    roundTripDistanceKm: routeFuel.roundTripDistanceKm,
    collectorName: demand.collectorName,
    collectorLocationLabel: demand.location.label,
    aiReasoningSummary: farmerReasoningSummary,
  };

  const collectorRateCard: CollectorRateCard = {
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
    qualityReputationSummary: autoReputationSummary,
  };

  return { farmerRateCard, collectorRateCard };
}

/**
 * Strict State Machine Validator per PRD Section 5.2:
 * ACTIVE -> MATCHING_IN_PROGRESS -> PENDING_APPROVAL -> (REJECTED | DEAL)
 * DEAL -> IN_TRANSIT -> DELIVERED -> COMPLETED_REVIEWED
 */
const ALLOWED_TRANSITIONS: Record<TransactionStatus, TransactionStatus[]> = {
  ACTIVE: ['MATCHING_IN_PROGRESS'],
  MATCHING_IN_PROGRESS: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['DEAL', 'REJECTED'],
  REJECTED: [],
  DEAL: ['IN_TRANSIT'],
  IN_TRANSIT: ['DELIVERED'],
  DELIVERED: ['COMPLETED_REVIEWED'],
  COMPLETED_REVIEWED: [],
};

export function validateStateTransition(
  current: TransactionStatus,
  next: TransactionStatus
): boolean {
  return ALLOWED_TRANSITIONS[current].includes(next);
}

/**
 * Mandatory Post-Delivery Quality Review Gate per PRD FR-5.3 & KPI 2.2:
 * A collector cannot create a new demand while they have any DELIVERED transaction
 * that has not yet been reviewed (COMPLETED_REVIEWED).
 */
export function getUnreviewedDeliveredTransactions(
  collectorId: string,
  transactions: Transaction[]
): Transaction[] {
  return transactions.filter(
    (tx) => tx.collectorId === collectorId && tx.status === 'DELIVERED'
  );
}

export function canCollectorCreateDemand(
  collectorId: string,
  transactions: Transaction[]
): { allowed: boolean; pendingReviewTransactions: Transaction[] } {
  const pending = getUnreviewedDeliveredTransactions(collectorId, transactions);
  return {
    allowed: pending.length === 0,
    pendingReviewTransactions: pending,
  };
}

/**
 * Pure atomic stock deduction validator used inside the server transaction lock (PRD Section 6).
 */
export function computeAtomicStockDeduction(
  offer: FarmerOffer,
  demand: CollectorDemand,
  requestedVolumeKg: number
): {
  nextOfferStockKg: number;
  nextDemandNeededKg: number;
  nextOfferStatus: FarmerOffer['status'];
  nextDemandStatus: CollectorDemand['status'];
} {
  if (requestedVolumeKg <= 0) {
    throw new Error('Volume transaksi harus lebih dari 0 kg.');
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
    nextOfferStatus: nextOfferStockKg === 0 ? 'FULFILLED' : 'ACTIVE',
    nextDemandStatus: nextDemandNeededKg === 0 ? 'FULFILLED' : 'ACTIVE',
  };
}

export function computeKpiMetrics(
  offers: FarmerOffer[],
  demands: CollectorDemand[],
  transactions: Transaction[]
): KpiMetrics {
  const decided = transactions.filter(
    (t) =>
      t.status === 'DEAL' ||
      t.status === 'IN_TRANSIT' ||
      t.status === 'DELIVERED' ||
      t.status === 'COMPLETED_REVIEWED' ||
      t.status === 'REJECTED'
  );

  const accepted = decided.filter((t) => t.status !== 'REJECTED');
  const acceptedFirstOrSecond = accepted.filter((t) => t.attemptNumber <= 2);

  const matchAcceptanceRatePercent =
    decided.length > 0
      ? Math.round((acceptedFirstOrSecond.length / decided.length) * 100)
      : 100;

  const dealDurationsMin = accepted
    .filter((t) => t.dealLockedAt)
    .map((t) => {
      const start = new Date(t.createdAt).getTime();
      const end = new Date(t.dealLockedAt!).getTime();
      return Math.max(1, (end - start) / 60000);
    });

  const averageTimeToDealMinutes =
    dealDurationsMin.length > 0
      ? Math.round(dealDurationsMin.reduce((a, b) => a + b, 0) / dealDurationsMin.length)
      : 0;

  const deliveredOrReviewed = transactions.filter(
    (t) => t.status === 'DELIVERED' || t.status === 'COMPLETED_REVIEWED'
  );
  const reviewed = deliveredOrReviewed.filter((t) => t.status === 'COMPLETED_REVIEWED');
  const reviewCompletionRatePercent =
    deliveredOrReviewed.length > 0
      ? Math.round((reviewed.length / deliveredOrReviewed.length) * 100)
      : 100;

  return {
    matchAcceptanceRatePercent,
    acceptedFirstOrSecondAttemptCount: acceptedFirstOrSecond.length,
    decidedMatchesCount: decided.length,
    averageTimeToDealMinutes,
    reviewCompletionRatePercent,
    deliveredCount: deliveredOrReviewed.length,
    reviewedCount: reviewed.length,
    activeOffersCount: offers.filter((o) => o.status === 'ACTIVE' && o.remainingStockKg > 0).length,
    activeDemandsCount: demands.filter((d) => d.status === 'ACTIVE' && d.remainingNeededKg > 0).length,
    pendingApprovalCount: transactions.filter((t) => t.status === 'PENDING_APPROVAL').length,
  };
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateFarmerOfferInput(input: {
  farmerName?: string;
  commodity?: string;
  stockKg?: number;
  expectedPricePerKg?: number;
  grade?: string;
  lat?: number;
  lng?: number;
  locationLabel?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.farmerName || input.farmerName.trim().length < 2) {
    errors.farmerName = 'Nama petani / kelompok tani minimal 2 karakter.';
  }
  if (!input.commodity || !COMMODITIES.includes(input.commodity as CommodityType)) {
    errors.commodity = 'Pilih jenis komoditas yang valid.';
  }
  if (!Number.isFinite(input.stockKg) || (input.stockKg ?? 0) < 10) {
    errors.stockKg = 'Jumlah stok minimal 10 kg.';
  }
  if (!Number.isFinite(input.expectedPricePerKg) || (input.expectedPricePerKg ?? 0) < 1000) {
    errors.expectedPricePerKg = 'Harga jual harapan minimal Rp 1.000/kg.';
  }
  if (!input.grade || !QUALITY_GRADES.includes(input.grade as QualityGrade)) {
    errors.grade = 'Pilih grade kualitas panen (A, B, atau C).';
  }
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lng) ||
    (input.lat as number) < -11 ||
    (input.lat as number) > 6 ||
    (input.lng as number) < 95 ||
    (input.lng as number) > 141
  ) {
    errors.location = 'Koordinat lokasi lahan harus berada dalam wilayah Indonesia.';
  }
  if (!input.locationLabel || input.locationLabel.trim().length < 3) {
    errors.locationLabel = 'Nama lokasi lahan minimal 3 karakter.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateCollectorDemandInput(input: {
  collectorName?: string;
  commodity?: string;
  neededKg?: number;
  maxPricePerKg?: number;
  minGrade?: string;
  lat?: number;
  lng?: number;
  locationLabel?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!input.collectorName || input.collectorName.trim().length < 2) {
    errors.collectorName = 'Nama pengepul / usaha dagang minimal 2 karakter.';
  }
  if (!input.commodity || !COMMODITIES.includes(input.commodity as CommodityType)) {
    errors.commodity = 'Pilih jenis komoditas yang valid.';
  }
  if (!Number.isFinite(input.neededKg) || (input.neededKg ?? 0) < 10) {
    errors.neededKg = 'Jumlah kebutuhan minimal 10 kg.';
  }
  if (!Number.isFinite(input.maxPricePerKg) || (input.maxPricePerKg ?? 0) < 1000) {
    errors.maxPricePerKg = 'Harga beli maksimal minimal Rp 1.000/kg.';
  }
  if (!input.minGrade || !QUALITY_GRADES.includes(input.minGrade as QualityGrade)) {
    errors.minGrade = 'Pilih syarat kualitas minimal (A, B, atau C).';
  }
  if (
    !Number.isFinite(input.lat) ||
    !Number.isFinite(input.lng) ||
    (input.lat as number) < -11 ||
    (input.lat as number) > 6 ||
    (input.lng as number) < 95 ||
    (input.lng as number) > 141
  ) {
    errors.location = 'Koordinat lokasi gudang/pasar harus berada dalam wilayah Indonesia.';
  }
  if (!input.locationLabel || input.locationLabel.trim().length < 3) {
    errors.locationLabel = 'Nama lokasi gudang/pasar minimal 3 karakter.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateQualityReviewInput(input: {
  rating?: number;
  freshnessNote?: string;
  gradeComplianceNote?: string;
  weightShrinkagePercent?: number;
  conditionNotes?: string;
}): ValidationResult {
  const errors: Record<string, string> = {};
  if (!Number.isFinite(input.rating) || (input.rating ?? 0) < 1 || (input.rating ?? 0) > 5) {
    errors.rating = 'Rating kualitas wajib diisi antara 1 hingga 5.';
  }
  if (!input.freshnessNote || input.freshnessNote.trim().length < 2) {
    errors.freshnessNote = 'Isi catatan tingkat kesegaran komoditas.';
  }
  if (!input.gradeComplianceNote || input.gradeComplianceNote.trim().length < 2) {
    errors.gradeComplianceNote = 'Isi catatan kesesuaian grade panen.';
  }
  if (
    !Number.isFinite(input.weightShrinkagePercent) ||
    (input.weightShrinkagePercent ?? -1) < 0 ||
    (input.weightShrinkagePercent ?? 100) > 50
  ) {
    errors.weightShrinkagePercent = 'Persentase susut bobot harus antara 0% sampai 50%.';
  }
  if (!input.conditionNotes || input.conditionNotes.trim().length < 8) {
    errors.conditionNotes = 'Catatan kondisi barang minimal 8 karakter agar informatif bagi Agen AI.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatNumber(value: number, maxFractionDigits = 1): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}
