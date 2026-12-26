import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDualRateCards,
  calculateFuelSplit,
  canCollectorCreateDemand,
  computeAtomicStockDeduction,
  computeKpiMetrics,
  computeNegotiatedDealPricePerKg,
  isGradeCompatible,
  validateCollectorDemandInput,
  validateFarmerOfferInput,
  validateQualityReviewInput,
  validateStateTransition,
} from './matchmaking';
import { CollectorDemand, FarmerOffer, FuelConfig, QualityReview, Transaction } from './types';

const sampleFuelConfig: FuelConfig = {
  fuelType: 'Dexlite',
  pertaminaProduct: 'Dexlite',
  sourceMode: 'pertamina_auto',
  region: 'Jawa Barat',
  pricePerLiterIdr: 13500,
  consumptionKmPerLiter: 8.5,
  vehicleClass: 'Truk Ringan / Pikap Bak Terbuka',
  lastSyncedAt: '2026-12-26T00:00:00.000Z',
  syncStatusMessage: 'Tersinkron ke referensi resmi Pertamina Jawa Barat.',
  updatedAt: '2026-12-26T00:00:00.000Z',
};

const sampleOffer: FarmerOffer = {
  id: 'offer-1',
  farmerId: 'farmer-hendra',
  farmerName: 'Pak Hendra Wijaya',
  commodity: 'Cabai Merah',
  initialStockKg: 1200,
  remainingStockKg: 1200,
  expectedPricePerKg: 32000,
  location: { lat: -7.362, lng: 107.792, label: 'Cikajang, Garut' },
  grade: 'Grade A',
  status: 'ACTIVE',
  createdAt: '2026-12-16T01:00:00.000Z',
  updatedAt: '2026-12-16T01:00:00.000Z',
};

const sampleDemand: CollectorDemand = {
  id: 'demand-1',
  collectorId: 'collector-cibitung',
  collectorName: 'UD Sumber Hasil Cibitung',
  commodity: 'Cabai Merah',
  initialNeededKg: 1000,
  remainingNeededKg: 1000,
  maxPricePerKg: 36500,
  location: { lat: -6.2636, lng: 107.0908, label: 'Pasar Induk Cibitung, Bekasi' },
  minGrade: 'Grade A',
  status: 'ACTIVE',
  createdAt: '2026-12-16T01:05:00.000Z',
  updatedAt: '2026-12-16T01:05:00.000Z',
};

test('calculateFuelSplit computes round-trip distance and exact 50:50 fuel split', () => {
  const result = calculateFuelSplit(85, sampleFuelConfig, 110, 'google_routes_api');
  assert.equal(result.oneWayDistanceKm, 85);
  assert.equal(result.roundTripDistanceKm, 170);
  assert.equal(result.fuelLitersNeeded, 20);
  assert.equal(result.totalFuelCostIdr, 270000);
  assert.equal(result.farmerFuelShareIdr, 135000);
  assert.equal(result.collectorFuelShareIdr, 135000);
  assert.equal(result.farmerFuelShareIdr + result.collectorFuelShareIdr, result.totalFuelCostIdr);
});

test('isGradeCompatible enforces Grade A >= Grade B >= Grade C hierarchy', () => {
  assert.equal(isGradeCompatible('Grade A', 'Grade A'), true);
  assert.equal(isGradeCompatible('Grade A', 'Grade B'), true);
  assert.equal(isGradeCompatible('Grade B', 'Grade A'), false);
  assert.equal(isGradeCompatible('Grade C', 'Grade B'), false);
  assert.equal(isGradeCompatible('Grade B', 'Grade C'), true);
});

test('buildDualRateCards produces exact Farmer Net Income and Collector Landed Cost', () => {
  const routeFuel = calculateFuelSplit(212.5, sampleFuelConfig, 240, 'google_routes_api');
  const reviews: QualityReview[] = [
    {
      id: 'rev-1',
      transactionId: 'tx-prev',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya',
      collectorId: 'collector-other',
      collectorName: 'UD Nusantara',
      commodity: 'Cabai Merah',
      claimedGrade: 'Grade A',
      rating: 4.9,
      freshnessNote: 'Sangat segar',
      gradeComplianceNote: 'Sesuai Grade A',
      weightShrinkagePercent: 1.2,
      conditionNotes: 'Cabai merah keriting petik pagi, susut minim.',
      createdAt: '2026-12-10T08:00:00.000Z',
    },
  ];
  const { farmerRateCard, collectorRateCard } = buildDualRateCards({
    offer: sampleOffer,
    demand: sampleDemand,
    volumeKg: 1000,
    dealPricePerKg: 35000,
    routeFuel,
    farmerReviews: reviews,
    farmerReasoningSummary: 'Harga bersih lebih tinggi meskipun jarak lebih jauh.',
  });

  assert.equal(farmerRateCard.grossTotalIdr, 35000000);
  assert.equal(farmerRateCard.fuelDeductionIdr, routeFuel.farmerFuelShareIdr);
  assert.equal(
    farmerRateCard.netTotalReceivedIdr,
    35000000 - routeFuel.farmerFuelShareIdr
  );

  assert.equal(collectorRateCard.commodityCostIdr, 35000000);
  assert.equal(collectorRateCard.fuelAdditionIdr, routeFuel.collectorFuelShareIdr);
  assert.equal(
    collectorRateCard.landedCostTotalIdr,
    35000000 + routeFuel.collectorFuelShareIdr
  );
  assert.equal(collectorRateCard.farmerAverageRating, 4.9);
  assert.equal(collectorRateCard.farmerReviewCount, 1);
});

test('validateStateTransition strictly enforces PRD 5.2 state machine', () => {
  assert.equal(validateStateTransition('PENDING_APPROVAL', 'DEAL'), true);
  assert.equal(validateStateTransition('PENDING_APPROVAL', 'REJECTED'), true);
  assert.equal(validateStateTransition('DEAL', 'IN_TRANSIT'), true);
  assert.equal(validateStateTransition('IN_TRANSIT', 'DELIVERED'), true);
  assert.equal(validateStateTransition('DELIVERED', 'COMPLETED_REVIEWED'), true);
  // Invalid jumps must be blocked
  assert.equal(validateStateTransition('PENDING_APPROVAL', 'DELIVERED'), false);
  assert.equal(validateStateTransition('REJECTED', 'DEAL'), false);
  assert.equal(validateStateTransition('COMPLETED_REVIEWED', 'DELIVERED'), false);
});

test('canCollectorCreateDemand blocks new demand when collector has unreviewed DELIVERED transaction', () => {
  const routeFuel = calculateFuelSplit(50, sampleFuelConfig);
  const { farmerRateCard, collectorRateCard } = buildDualRateCards({
    offer: sampleOffer,
    demand: sampleDemand,
    volumeKg: 500,
    dealPricePerKg: 34000,
    routeFuel,
    farmerReviews: [],
    farmerReasoningSummary: 'Ringkasan test',
  });

  const deliveredTx: Transaction = {
    id: 'tx-1',
    offerId: sampleOffer.id,
    demandId: sampleDemand.id,
    farmerId: sampleOffer.farmerId,
    farmerName: sampleOffer.farmerName,
    collectorId: sampleDemand.collectorId,
    collectorName: sampleDemand.collectorName,
    commodity: 'Cabai Merah',
    grade: 'Grade A',
    volumeKg: 500,
    dealPricePerKg: 34000,
    routeFuel,
    farmerRateCard,
    collectorRateCard,
    status: 'DELIVERED',
    farmerApproved: true,
    collectorApproved: true,
    attemptNumber: 1,
    auditLogId: 'audit-1',
    createdAt: '2026-12-16T01:00:00.000Z',
    updatedAt: '2026-12-16T02:00:00.000Z',
  };

  const blocked = canCollectorCreateDemand(sampleDemand.collectorId, [deliveredTx]);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.pendingReviewTransactions.length, 1);

  const allowed = canCollectorCreateDemand(sampleDemand.collectorId, [
    { ...deliveredTx, status: 'COMPLETED_REVIEWED' },
  ]);
  assert.equal(allowed.allowed, true);
});

test('computeAtomicStockDeduction deducts stock and throws on double-sell attempt', () => {
  const first = computeAtomicStockDeduction(sampleOffer, sampleDemand, 1000);
  assert.equal(first.nextOfferStockKg, 200);
  assert.equal(first.nextDemandNeededKg, 0);
  assert.equal(first.nextOfferStatus, 'ACTIVE');
  assert.equal(first.nextDemandStatus, 'FULFILLED');

  const updatedOffer = { ...sampleOffer, remainingStockKg: first.nextOfferStockKg };
  assert.throws(
    () => computeAtomicStockDeduction(updatedOffer, sampleDemand, 500),
    /mencegah penjualan ganda/i
  );
});

test('computeNegotiatedDealPricePerKg returns null when collector ceiling is below farmer expectation', () => {
  assert.equal(computeNegotiatedDealPricePerKg(35000, 32000), null);
  const price = computeNegotiatedDealPricePerKg(32000, 36500);
  assert.ok(price !== null && price >= 32000 && price <= 36500);
});

test('input validators reject invalid payloads and accept valid payloads', () => {
  assert.equal(validateFarmerOfferInput({ farmerName: '', stockKg: 0 }).valid, false);
  assert.equal(
    validateFarmerOfferInput({
      farmerName: 'Pak Budi',
      commodity: 'Cabai Merah',
      stockKg: 500,
      expectedPricePerKg: 30000,
      grade: 'Grade A',
      lat: -7.2,
      lng: 107.8,
      locationLabel: 'Garut Selatan',
    }).valid,
    true
  );

  assert.equal(validateCollectorDemandInput({ collectorName: 'A', maxPricePerKg: 100 }).valid, false);
  assert.equal(validateQualityReviewInput({ rating: 6, conditionNotes: 'ok' }).valid, false);
  assert.equal(
    validateQualityReviewInput({
      rating: 5,
      freshnessNote: 'Sangat segar',
      gradeComplianceNote: 'Grade A tepat',
      weightShrinkagePercent: 1.5,
      conditionNotes: 'Kondisi panen sangat baik, tidak ada buah busuk.',
    }).valid,
    true
  );
});

test('computeKpiMetrics accurately computes acceptance rate, time-to-deal, and review completion', () => {
  const routeFuel = calculateFuelSplit(60, sampleFuelConfig);
  const cards = buildDualRateCards({
    offer: sampleOffer,
    demand: sampleDemand,
    volumeKg: 500,
    dealPricePerKg: 34000,
    routeFuel,
    farmerReviews: [],
    farmerReasoningSummary: 'Test',
  });
  const baseTx: Transaction = {
    id: 'tx-a',
    offerId: 'o1',
    demandId: 'd1',
    farmerId: 'f1',
    farmerName: 'Petani A',
    collectorId: 'c1',
    collectorName: 'Pengepul A',
    commodity: 'Cabai Merah',
    grade: 'Grade A',
    volumeKg: 500,
    dealPricePerKg: 34000,
    routeFuel,
    ...cards,
    status: 'COMPLETED_REVIEWED',
    farmerApproved: true,
    collectorApproved: true,
    attemptNumber: 1,
    auditLogId: 'a1',
    createdAt: '2026-12-16T01:00:00.000Z',
    dealLockedAt: '2026-12-16T01:30:00.000Z',
    updatedAt: '2026-12-16T02:00:00.000Z',
  };
  const kpi = computeKpiMetrics([sampleOffer], [sampleDemand], [baseTx]);
  assert.equal(kpi.matchAcceptanceRatePercent, 100);
  assert.equal(kpi.averageTimeToDealMinutes, 30);
  assert.equal(kpi.reviewCompletionRatePercent, 100);
});
