import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCollectorPriceComparisons,
  computeAdminAnalytics,
  evaluateFarmerFairPrice,
  isWithinWestJava,
  parseCashflowFromText,
  parseIndonesianAmount,
  summarizeMonthlyCashflow,
} from './finance';
import { CashflowEntry, FarmerOffer, Transaction } from './types';
import { calculateFuelSplit, buildDualRateCards } from './matchmaking';

test('isWithinWestJava accepts West Java cities and rejects outside provinces', () => {
  // Cikajang, Garut & Pasar Induk Caringin, Bandung & Pasar Induk Cibitung, Bekasi & Cirebon
  assert.equal(isWithinWestJava(-7.362, 107.792), true);
  assert.equal(isWithinWestJava(-6.9428, 107.5812), true);
  assert.equal(isWithinWestJava(-6.2636, 107.0908), true);
  assert.equal(isWithinWestJava(-6.7277, 108.5621), true);
  // Semarang, Yogyakarta, Malang must be rejected
  assert.equal(isWithinWestJava(-6.9708, 110.4256), false);
  assert.equal(isWithinWestJava(-7.8342, 110.3886), false);
  assert.equal(isWithinWestJava(-7.8711, 112.5269), false);
});

test('parseIndonesianAmount parses rb, jt, juta, ribu, and Rp formats accurately', () => {
  assert.equal(parseIndonesianAmount('Beli pupuk 150rb'), 150_000);
  assert.equal(parseIndonesianAmount('Jual cabai 50kg total 1.5jt'), 1_500_000);
  assert.equal(parseIndonesianAmount('Beli bibit 2,5 juta'), 2_500_000);
  assert.equal(parseIndonesianAmount('Bayar ongkir Rp 320.000'), 320_000);
  assert.equal(parseIndonesianAmount('Upah buruh 75 ribu'), 75_000);
  assert.equal(parseIndonesianAmount('Harga cabai sekarang berapa?'), null);
});

test('parseCashflowFromText extracts income/expense intent, commodity, and quantity', () => {
  const exp = parseCashflowFromText('Beli pupuk 150rb', 'farmer');
  assert.ok(exp);
  assert.equal(exp.type, 'expense');
  assert.equal(exp.amountIdr, 150_000);
  assert.equal(exp.category, 'Sarana Produksi');

  const inc = parseCashflowFromText('Jual cabai 50kg total 1.5jt', 'farmer');
  assert.ok(inc);
  assert.equal(inc.type, 'income');
  assert.equal(inc.amountIdr, 1_500_000);
  assert.equal(inc.commodity, 'Cabai Merah');
  assert.equal(inc.quantityKg, 50);

  const q = parseCashflowFromText('Kapan waktu yang pas beli cabai?', 'collector');
  assert.equal(q, null);
});

test('summarizeMonthlyCashflow aggregates income, expense, and net by month', () => {
  const entries: CashflowEntry[] = [
    {
      id: '1',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra',
      type: 'income',
      amountIdr: 1_500_000,
      category: 'Penjualan Panen',
      description: 'Jual cabai',
      source: 'telegram',
      date: '2026-12-10',
      createdAt: '2026-12-10T01:00:00Z',
    },
    {
      id: '2',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra',
      type: 'expense',
      amountIdr: 350_000,
      category: 'Sarana Produksi',
      description: 'Beli pupuk',
      source: 'web_chat',
      date: '2026-12-12',
      createdAt: '2026-12-12T01:00:00Z',
    },
    {
      id: '3',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra',
      type: 'expense',
      amountIdr: 100_000,
      category: 'Operasional',
      description: 'Bulan lalu',
      source: 'web_chat',
      date: '2026-11-28',
      createdAt: '2026-11-28T01:00:00Z',
    },
  ];
  const sum = summarizeMonthlyCashflow(entries, '2026-12');
  assert.equal(sum.totalIncomeIdr, 1_500_000);
  assert.equal(sum.totalExpenseIdr, 350_000);
  assert.equal(sum.netCashflowIdr, 1_150_000);
  assert.equal(sum.entryCount, 2);
});

test('evaluateFarmerFairPrice classifies too cheap, ideal, and too expensive', () => {
  const cheap = evaluateFarmerFairPrice({
    modalPerKg: 24000,
    targetPricePerKg: 25000,
    marketAvgPerKg: 32000,
  });
  assert.equal(cheap.verdict, 'terlalu_murah');

  const ideal = evaluateFarmerFairPrice({
    modalPerKg: 24000,
    targetPricePerKg: 32000,
    marketAvgPerKg: 32000,
  });
  assert.equal(ideal.verdict, 'ideal');

  const high = evaluateFarmerFairPrice({
    modalPerKg: 24000,
    targetPricePerKg: 40000,
    marketAvgPerKg: 32000,
  });
  assert.equal(high.verdict, 'terlalu_mahal');
});

test('buildCollectorPriceComparisons flags lowest price ever vs collector history', () => {
  const fuelConfig = {
    fuelType: 'Dexlite',
    pertaminaProduct: 'Dexlite' as const,
    sourceMode: 'pertamina_auto' as const,
    region: 'Jawa Barat' as const,
    pricePerLiterIdr: 13500,
    consumptionKmPerLiter: 8.5,
    vehicleClass: 'Pikap L300',
    lastSyncedAt: '2026-12-26T00:00:00Z',
    syncStatusMessage: 'OK',
    updatedAt: '2026-12-26T00:00:00Z',
  };
  const offers: FarmerOffer[] = [
    {
      id: 'o1',
      farmerId: 'f1',
      farmerName: 'Pak Hendra',
      commodity: 'Cabai Merah',
      initialStockKg: 1000,
      remainingStockKg: 1000,
      expectedPricePerKg: 31500,
      location: { lat: -7.362, lng: 107.792, label: 'Cikajang, Garut' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z',
    },
  ];
  const demand = {
    id: 'd1',
    collectorId: 'c1',
    collectorName: 'UD Caringin',
    commodity: 'Cabai Merah' as const,
    initialNeededKg: 500,
    remainingNeededKg: 500,
    maxPricePerKg: 36000,
    location: { lat: -6.9428, lng: 107.5812, label: 'Pasar Induk Caringin, Bandung' },
    minGrade: 'Grade A' as const,
    status: 'ACTIVE' as const,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const route = calculateFuelSplit(60, fuelConfig, 90);
  const cards = buildDualRateCards({
    offer: offers[0],
    demand,
    volumeKg: 500,
    dealPricePerKg: 34000,
    routeFuel: route,
    farmerReviews: [],
    farmerReasoningSummary: 'ok',
  });
  const txs: Transaction[] = [
    {
      id: 't1',
      offerId: 'o1',
      demandId: 'd1',
      farmerId: 'f1',
      farmerName: 'Pak Hendra',
      collectorId: 'c1',
      collectorName: 'UD Caringin',
      commodity: 'Cabai Merah',
      grade: 'Grade A',
      volumeKg: 500,
      dealPricePerKg: 34000,
      routeFuel: route,
      farmerRateCard: cards.farmerRateCard,
      collectorRateCard: cards.collectorRateCard,
      status: 'COMPLETED_REVIEWED',
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: 'a1',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const comps = buildCollectorPriceComparisons('c1', offers, txs);
  assert.equal(comps.length, 1);
  assert.equal(comps[0].isLowestEver, true);
  assert.equal(comps[0].historicalAvgPricePerKg, 34000);

  const analytics = computeAdminAnalytics(offers, [demand], txs);
  assert.equal(analytics.region, 'Jawa Barat');
  assert.equal(analytics.completedTransactions, 1);
  assert.equal(analytics.regionPriceRows[0].region, 'Garut');
});
