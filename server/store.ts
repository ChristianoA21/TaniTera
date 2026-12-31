import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PERTAMINA_WEST_JAVA_PRICES } from '../src/domain/types.ts';
import type {
  AppDatabaseState,
  FuelConfig,
  StoredUser,
} from '../src/domain/types.ts';
import { buildDualRateCards, calculateFuelSplit } from '../src/domain/matchmaking.ts';
import { hashPassword } from './auth.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'agri_db.json');

/**
 * Simple FIFO async mutex to enforce database transaction locking
 * during stock deduction at DEAL confirmation.
 */
class AsyncMutex {
  private queue: Array<() => void> = [];
  private locked = false;

  async runExclusive<T>(task: () => Promise<T> | T): Promise<T> {
    await new Promise<void>((resolve) => {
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
}

export const dbLock = new AsyncMutex();

export function createSeedUsers(): StoredUser[] {
  const farmerCred = hashPassword('demo123');
  const collectorCred = hashPassword('demo123');
  const adminCred = hashPassword('demo123');

  return [
    {
      id: 'user-petani-demo',
      email: 'petani@tanitera.id',
      role: 'farmer',
      displayName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      linkedEntityId: 'farmer-hendra',
      linkedLocation: 'Cikajang, Garut',
      passwordHash: farmerCred.hash,
      passwordSalt: farmerCred.salt,
    },
    {
      id: 'user-pengepul-demo',
      email: 'pengepul@tanitera.id',
      role: 'collector',
      displayName: 'UD Pasar Induk Caringin',
      linkedEntityId: 'collector-caringin',
      linkedLocation: 'Pasar Induk Caringin, Bandung',
      passwordHash: collectorCred.hash,
      passwordSalt: collectorCred.salt,
    },
    {
      id: 'user-admin-demo',
      email: 'admin@tanitera.id',
      role: 'admin',
      displayName: 'Admin Master (Pemprov Jawa Barat)',
      linkedLocation: 'Bandung, Jawa Barat',
      passwordHash: adminCred.hash,
      passwordSalt: adminCred.salt,
    },
  ];
}

export function generateTelegramLinkCode(role: 'farmer' | 'collector'): string {
  const prefix = role === 'farmer' ? 'TT-PTN' : 'TT-PNG';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

export function createSeedDatabaseState(): AppDatabaseState {
  const minutesAgo = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();
  const daysAgoDate = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const currentMonth = new Date().toISOString().slice(0, 7);

  const dexliteRef = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === 'Dexlite')!;

  const fuelConfig: FuelConfig = {
    fuelType: 'Dexlite',
    pertaminaProduct: 'Dexlite',
    sourceMode: 'pertamina_auto',
    region: 'Jawa Barat',
    pricePerLiterIdr: dexliteRef.pricePerLiterIdr,
    consumptionKmPerLiter: 8.5,
    vehicleClass: 'Truk Ringan / Pikap L300',
    lastSyncedAt: minutesAgo(30),
    syncStatusMessage: 'Acuan otomatis BUMN Pertamina wilayah Provinsi Jawa Barat.',
    updatedAt: minutesAgo(30),
  };

  const users = createSeedUsers();

  // Strictly Provinsi Jawa Barat locations (PRD Section 1)
  const offers: AppDatabaseState['offers'] = [
    {
      id: 'offer-cabai-garut',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      commodity: 'Cabai Merah',
      initialStockKg: 1200,
      remainingStockKg: 1200,
      expectedPricePerKg: 32000,
      location: { lat: -7.362, lng: 107.792, label: 'Cikajang, Garut' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(25),
      updatedAt: minutesAgo(25),
    },
    {
      id: 'offer-cabai-lembang',
      farmerId: 'farmer-darmawan',
      farmerName: 'Pak Darmawan (Lembang Agri)',
      commodity: 'Cabai Merah',
      initialStockKg: 850,
      remainingStockKg: 850,
      expectedPricePerKg: 31500,
      location: { lat: -6.8115, lng: 107.6178, label: 'Lembang, Bandung Barat' },
      grade: 'Grade B',
      status: 'ACTIVE',
      createdAt: minutesAgo(20),
      updatedAt: minutesAgo(20),
    },
    {
      id: 'offer-bawang-majalengka',
      farmerId: 'farmer-siti',
      farmerName: 'Ibu Siti Aminah (Tani Makmur Majalengka)',
      commodity: 'Bawang Merah',
      initialStockKg: 2000,
      remainingStockKg: 2000,
      expectedPricePerKg: 26000,
      location: { lat: -6.8962, lng: 108.3168, label: 'Argapura, Majalengka' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(32),
      updatedAt: minutesAgo(32),
    },
    {
      id: 'offer-jagung-indramayu',
      farmerId: 'farmer-sutrisno',
      farmerName: 'Pak Sutrisno (Koperasi Tani Indramayu)',
      commodity: 'Jagung',
      initialStockKg: 3500,
      remainingStockKg: 2000,
      expectedPricePerKg: 5400,
      location: { lat: -6.4589, lng: 107.9432, label: 'Haurgeulis, Indramayu' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(140),
      updatedAt: minutesAgo(90),
    },
    {
      id: 'offer-tomat-ciwidey',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      commodity: 'Tomat',
      initialStockKg: 900,
      remainingStockKg: 900,
      expectedPricePerKg: 9500,
      location: { lat: -7.0928, lng: 107.4563, label: 'Ciwidey, Kab. Bandung' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(45),
      updatedAt: minutesAgo(45),
    },
    {
      id: 'offer-kentang-garut',
      farmerId: 'farmer-darmawan',
      farmerName: 'Pak Darmawan (Lembang Agri)',
      commodity: 'Kentang',
      initialStockKg: 1100,
      remainingStockKg: 1100,
      expectedPricePerKg: 14500,
      location: { lat: -6.8115, lng: 107.6178, label: 'Lembang, Bandung Barat' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(60),
      updatedAt: minutesAgo(60),
    },
    {
      id: 'offer-beras-karawang',
      farmerId: 'farmer-sutrisno',
      farmerName: 'Pak Sutrisno (Koperasi Tani Indramayu)',
      commodity: 'Beras Organik',
      initialStockKg: 1800,
      remainingStockKg: 1800,
      expectedPricePerKg: 15200,
      location: { lat: -6.1586, lng: 107.2959, label: 'Rengasdengklok, Karawang' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(80),
      updatedAt: minutesAgo(80),
    },
  ];

  const demands: AppDatabaseState['demands'] = [
    {
      id: 'demand-cabai-caringin',
      collectorId: 'collector-caringin',
      collectorName: 'UD Pasar Induk Caringin',
      commodity: 'Cabai Merah',
      initialNeededKg: 1000,
      remainingNeededKg: 1000,
      maxPricePerKg: 35500,
      location: { lat: -6.9428, lng: 107.5812, label: 'Pasar Induk Caringin, Bandung' },
      minGrade: 'Grade B',
      status: 'ACTIVE',
      createdAt: minutesAgo(35),
      updatedAt: minutesAgo(35),
    },
    {
      id: 'demand-cabai-cibitung',
      collectorId: 'collector-cibitung',
      collectorName: 'UD Sumber Hasil Cibitung',
      commodity: 'Cabai Merah',
      initialNeededKg: 1000,
      remainingNeededKg: 1000,
      maxPricePerKg: 36800,
      location: { lat: -6.2636, lng: 107.0908, label: 'Pasar Induk Cibitung, Bekasi' },
      minGrade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(40),
      updatedAt: minutesAgo(40),
    },
    {
      id: 'demand-bawang-cirebon',
      collectorId: 'collector-cirebon',
      collectorName: 'CV Agro Jagasatru Cirebon',
      commodity: 'Bawang Merah',
      initialNeededKg: 1500,
      remainingNeededKg: 1500,
      maxPricePerKg: 29000,
      location: { lat: -6.7277, lng: 108.5621, label: 'Pasar Jagasatru, Cirebon' },
      minGrade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(50),
      updatedAt: minutesAgo(50),
    },
    {
      id: 'demand-bawang-bogor',
      collectorId: 'collector-bogor',
      collectorName: 'UD Pasar Kemang Bogor',
      commodity: 'Bawang Merah',
      initialNeededKg: 1200,
      remainingNeededKg: 1200,
      maxPricePerKg: 27900,
      location: { lat: -6.5515, lng: 106.7689, label: 'Pasar Induk Kemang, Bogor' },
      minGrade: 'Grade B',
      status: 'ACTIVE',
      createdAt: minutesAgo(55),
      updatedAt: minutesAgo(55),
    },
    {
      id: 'demand-jagung-gedebage',
      collectorId: 'collector-gedebage',
      collectorName: 'Koperasi Pakan Gedebage',
      commodity: 'Jagung',
      initialNeededKg: 1500,
      remainingNeededKg: 0,
      maxPricePerKg: 6100,
      location: { lat: -6.9472, lng: 107.6941, label: 'Pasar Gedebage, Bandung' },
      minGrade: 'Grade A',
      status: 'FULFILLED',
      createdAt: minutesAgo(160),
      updatedAt: minutesAgo(90),
    },
    {
      id: 'demand-tomat-caringin',
      collectorId: 'collector-caringin',
      collectorName: 'UD Pasar Induk Caringin',
      commodity: 'Tomat',
      initialNeededKg: 600,
      remainingNeededKg: 600,
      maxPricePerKg: 11200,
      location: { lat: -6.9428, lng: 107.5812, label: 'Pasar Induk Caringin, Bandung' },
      minGrade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(42),
      updatedAt: minutesAgo(42),
    },
  ];

  const reviews: AppDatabaseState['reviews'] = [
    {
      id: 'rev-hendra-1',
      transactionId: 'tx-seed-cabai-caringin-done',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      collectorId: 'collector-caringin',
      collectorName: 'UD Pasar Induk Caringin',
      commodity: 'Cabai Merah',
      claimedGrade: 'Grade A',
      rating: 4.9,
      freshnessNote: 'Sangat segar, tangkai hijau utuh',
      gradeComplianceNote: '100% sesuai spesifikasi Grade A',
      weightShrinkagePercent: 1.1,
      conditionNotes:
        'Cabai merah keriting petik pagi dari Garut, kadar air rendah, susut bobot di bawah 1,5%.',
      createdAt: minutesAgo(120),
    },
    {
      id: 'rev-hendra-2',
      transactionId: 'tx-hist-hendra-2',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      collectorId: 'collector-cibitung',
      collectorName: 'UD Sumber Hasil Cibitung',
      commodity: 'Cabai Merah',
      claimedGrade: 'Grade A',
      rating: 4.8,
      freshnessNote: 'Segar sampai Bekasi',
      gradeComplianceNote: 'Sesuai Grade A',
      weightShrinkagePercent: 1.4,
      conditionNotes:
        'Keranjang berventilasi rapi, warna merah merata, sangat layak untuk pasar induk Bekasi.',
      createdAt: minutesAgo(240),
    },
    {
      id: 'rev-darmawan-1',
      transactionId: 'tx-hist-darmawan-1',
      farmerId: 'farmer-darmawan',
      farmerName: 'Pak Darmawan (Lembang Agri)',
      collectorId: 'collector-caringin',
      collectorName: 'UD Pasar Induk Caringin',
      commodity: 'Cabai Merah',
      claimedGrade: 'Grade B',
      rating: 3.6,
      freshnessNote: 'Cukup segar, sedikit lembap di lapisan bawah',
      gradeComplianceNote: 'Grade B sesuai, ada campuran ukuran kecil ~10%',
      weightShrinkagePercent: 3.1,
      conditionNotes: 'Pengiriman tepat waktu, namun perlu sortasi ulang untuk kelas ritel.',
      createdAt: minutesAgo(300),
    },
    {
      id: 'rev-siti-1',
      transactionId: 'tx-hist-siti-1',
      farmerId: 'farmer-siti',
      farmerName: 'Ibu Siti Aminah (Tani Makmur Majalengka)',
      collectorId: 'collector-cirebon',
      collectorName: 'CV Agro Jagasatru Cirebon',
      commodity: 'Bawang Merah',
      claimedGrade: 'Grade A',
      rating: 4.8,
      freshnessNote: 'Umbi kering simpan optimal, kulit mengilap',
      gradeComplianceNote: 'Sesuai Grade A diameter > 2,5 cm',
      weightShrinkagePercent: 0.9,
      conditionNotes: 'Kadar air rendah, tidak ada umbi busuk, karung jaring tertimbang akurat.',
      createdAt: minutesAgo(180),
    },
    {
      id: 'rev-sutrisno-1',
      transactionId: 'tx-seed-jagung-done',
      farmerId: 'farmer-sutrisno',
      farmerName: 'Pak Sutrisno (Koperasi Tani Indramayu)',
      collectorId: 'collector-gedebage',
      collectorName: 'Koperasi Pakan Gedebage',
      commodity: 'Jagung',
      claimedGrade: 'Grade A',
      rating: 4.9,
      freshnessNote: 'Jagung pipil kering kadar air 14%',
      gradeComplianceNote: 'Sesuai Grade A',
      weightShrinkagePercent: 0.6,
      conditionNotes: 'Biji bersih, kadar air seragam 14%, tidak berjamur.',
      createdAt: minutesAgo(95),
    },
  ];

  // Seed 1 PENDING_APPROVAL transaction involving Demo Petani (farmer-hendra) & Demo Pengepul (collector-caringin)
  const cabaiPendingRoute = calculateFuelSplit(62.4, fuelConfig, 95, 'road_estimate_fallback');
  const cabaiPendingCards = buildDualRateCards({
    offer: offers[0],
    demand: demands[0],
    volumeKg: 800,
    dealPricePerKg: 34200,
    routeFuel: cabaiPendingRoute,
    farmerReviews: [reviews[0], reviews[1]],
    farmerReasoningSummary:
      'Rute Cikajang, Garut ke Pasar Induk Caringin, Bandung hanya 124,8 km PP sehingga potongan 50% BBM Dexlite sangat ringan (Rp 99.106) dan petani menerima bersih Rp 27.260.894 (Rp 34.076/kg).',
    collectorReputationSummary:
      'Reputasi Pak Hendra sangat baik: rata-rata 4,9/5 dari 2 pengiriman sebelumnya di Jawa Barat dengan susut bobot di bawah 1,5%.',
  });

  // Seed 1 COMPLETED_REVIEWED transaction involving Demo Petani & Demo Pengepul (historical baseline for comparison!)
  const cabaiDoneRoute = calculateFuelSplit(62.4, fuelConfig, 98, 'road_estimate_fallback');
  const cabaiDoneCards = buildDualRateCards({
    offer: offers[0],
    demand: demands[0],
    volumeKg: 600,
    dealPricePerKg: 35000,
    routeFuel: cabaiDoneRoute,
    farmerReviews: [reviews[0]],
    farmerReasoningSummary:
      'Pembelian historis Cabai Merah Grade A dari Garut ke Caringin pada Rp 35.000/kg menghasilkan margin sehat bagi kedua pihak.',
  });

  // Seed 1 COMPLETED_REVIEWED Bawang Merah transaction (for Admin Master Jawa Barat aggregate)
  const bawangRoute = calculateFuelSplit(54.2, fuelConfig, 80, 'road_estimate_fallback');
  const bawangCards = buildDualRateCards({
    offer: offers[2],
    demand: demands[2],
    volumeKg: 1000,
    dealPricePerKg: 28000,
    routeFuel: bawangRoute,
    farmerReviews: [reviews[3]],
    farmerReasoningSummary:
      'Rute Argapura, Majalengka ke Pasar Jagasatru, Cirebon sepanjang 108,4 km PP menghemat biaya BBM dibanding tujuan lintas Jawa Barat bagian barat.',
  });

  // Seed 1 COMPLETED_REVIEWED Jagung transaction (for Admin Master Jawa Barat aggregate)
  const jagungRoute = calculateFuelSplit(96.5, fuelConfig, 130, 'road_estimate_fallback');
  const jagungCards = buildDualRateCards({
    offer: offers[3],
    demand: demands[4],
    volumeKg: 1500,
    dealPricePerKg: 5900,
    routeFuel: jagungRoute,
    farmerReviews: [reviews[4]],
    farmerReasoningSummary:
      'Rute Haurgeulis, Indramayu ke Pasar Gedebage, Bandung sepanjang 193 km PP dengan harga kesepakatan Rp 5.900/kg.',
  });

  const transactions: AppDatabaseState['transactions'] = [
    {
      id: 'tx-seed-cabai-pending',
      offerId: offers[0].id,
      demandId: demands[0].id,
      farmerId: offers[0].farmerId,
      farmerName: offers[0].farmerName,
      collectorId: demands[0].collectorId,
      collectorName: demands[0].collectorName,
      commodity: 'Cabai Merah',
      grade: 'Grade A',
      volumeKg: 800,
      dealPricePerKg: 34200,
      routeFuel: cabaiPendingRoute,
      farmerRateCard: cabaiPendingCards.farmerRateCard,
      collectorRateCard: cabaiPendingCards.collectorRateCard,
      status: 'PENDING_APPROVAL',
      farmerApproved: false,
      collectorApproved: false,
      attemptNumber: 1,
      auditLogId: 'audit-seed-cabai',
      createdAt: minutesAgo(18),
      updatedAt: minutesAgo(18),
    },
    {
      id: 'tx-seed-cabai-caringin-done',
      offerId: offers[0].id,
      demandId: demands[0].id,
      farmerId: offers[0].farmerId,
      farmerName: offers[0].farmerName,
      collectorId: demands[0].collectorId,
      collectorName: demands[0].collectorName,
      commodity: 'Cabai Merah',
      grade: 'Grade A',
      volumeKg: 600,
      dealPricePerKg: 35000,
      routeFuel: cabaiDoneRoute,
      farmerRateCard: cabaiDoneCards.farmerRateCard,
      collectorRateCard: cabaiDoneCards.collectorRateCard,
      status: 'COMPLETED_REVIEWED',
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: 'audit-seed-cabai',
      deliverySchedule: {
        dispatchWindow: 'Minggu lalu, 05:00 – 07:30 WIB',
        pickupLocation: 'Cikajang, Garut',
        dropoffLocation: 'Pasar Induk Caringin, Bandung',
        vehicleRecommendation: 'Truk Ringan / Pikap L300',
        instructions: 'Kemasan keranjang berventilasi baik, surat jalan digital tersedia.',
        confirmedAt: minutesAgo(170),
      },
      reviewId: 'rev-hendra-1',
      createdAt: minutesAgo(200),
      dealLockedAt: minutesAgo(170),
      deliveredAt: minutesAgo(130),
      reviewedAt: minutesAgo(120),
      updatedAt: minutesAgo(120),
    },
    {
      id: 'tx-seed-bawang-done',
      offerId: offers[2].id,
      demandId: demands[2].id,
      farmerId: offers[2].farmerId,
      farmerName: offers[2].farmerName,
      collectorId: demands[2].collectorId,
      collectorName: demands[2].collectorName,
      commodity: 'Bawang Merah',
      grade: 'Grade A',
      volumeKg: 1000,
      dealPricePerKg: 28000,
      routeFuel: bawangRoute,
      farmerRateCard: bawangCards.farmerRateCard,
      collectorRateCard: bawangCards.collectorRateCard,
      status: 'COMPLETED_REVIEWED',
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: 'audit-seed-bawang',
      deliverySchedule: {
        dispatchWindow: '3 hari lalu, 06:00 – 08:30 WIB',
        pickupLocation: 'Argapura, Majalengka',
        dropoffLocation: 'Pasar Jagasatru, Cirebon',
        vehicleRecommendation: 'Truk Ringan / Pikap L300',
        instructions: 'Gunakan karung jaring 25 kg kering simpan.',
        confirmedAt: minutesAgo(260),
      },
      reviewId: 'rev-siti-1',
      createdAt: minutesAgo(300),
      dealLockedAt: minutesAgo(260),
      deliveredAt: minutesAgo(195),
      reviewedAt: minutesAgo(180),
      updatedAt: minutesAgo(180),
    },
    {
      id: 'tx-seed-jagung-done',
      offerId: offers[3].id,
      demandId: demands[4].id,
      farmerId: offers[3].farmerId,
      farmerName: offers[3].farmerName,
      collectorId: demands[4].collectorId,
      collectorName: demands[4].collectorName,
      commodity: 'Jagung',
      grade: 'Grade A',
      volumeKg: 1500,
      dealPricePerKg: 5900,
      routeFuel: jagungRoute,
      farmerRateCard: jagungCards.farmerRateCard,
      collectorRateCard: jagungCards.collectorRateCard,
      status: 'COMPLETED_REVIEWED',
      farmerApproved: true,
      collectorApproved: true,
      attemptNumber: 1,
      auditLogId: 'audit-seed-jagung',
      deliverySchedule: {
        dispatchWindow: '5 hari lalu, 04:30 – 07:30 WIB',
        pickupLocation: 'Haurgeulis, Indramayu',
        dropoffLocation: 'Pasar Gedebage, Bandung',
        vehicleRecommendation: 'Truk Engkel / Pikap Bak Terbuka',
        instructions: 'Gunakan terpal kedap air saat perjalanan menuju Bandung.',
        confirmedAt: minutesAgo(130),
      },
      reviewId: 'rev-sutrisno-1',
      createdAt: minutesAgo(155),
      dealLockedAt: minutesAgo(130),
      deliveredAt: minutesAgo(105),
      reviewedAt: minutesAgo(95),
      updatedAt: minutesAgo(95),
    },
  ];

  const auditLogs: AppDatabaseState['auditLogs'] = [
    {
      id: 'audit-seed-cabai',
      commodity: 'Cabai Merah',
      triggerType: 'manual',
      modelUsed: 'gemini-3.5-flash-lite',
      elapsedMs: 2450,
      fuelConfigSnapshot: fuelConfig,
      toolCalls: [
        {
          step: 1,
          toolName: 'get_active_offers',
          arguments: { commodity_type: 'Cabai Merah' },
          resultSummary: 'Ditemukan 2 stok aktif Jawa Barat (Garut Grade A & Bandung Barat Grade B).',
          durationMs: 12,
        },
        {
          step: 2,
          toolName: 'get_active_demands',
          arguments: { commodity_type: 'Cabai Merah' },
          resultSummary: 'Ditemukan 2 permintaan aktif (Bandung & Bekasi).',
          durationMs: 10,
        },
        {
          step: 3,
          toolName: 'calculate_route_and_fuel',
          arguments: {
            origin_label: 'Cikajang, Garut',
            dest_label: 'Pasar Induk Caringin, Bandung',
          },
          resultSummary: 'Rute Jawa Barat 62,4 km (124,8 km PP), BBM Dexlite 50:50 = Rp 99.106 per pihak.',
          durationMs: 320,
        },
        {
          step: 4,
          toolName: 'get_farmer_quality_history',
          arguments: { farmer_id: 'farmer-hendra' },
          resultSummary: 'Rating rata-rata 4,9/5 dari 2 pengiriman sebelumnya.',
          durationMs: 8,
        },
        {
          step: 5,
          toolName: 'generate_rate_cards',
          arguments: {
            offer_id: 'offer-cabai-garut',
            demand_id: 'demand-cabai-caringin',
            volume_kg: 800,
            deal_price_per_kg: 34200,
          },
          resultSummary: 'Dual Rate Card diterbitkan. Menunggu persetujuan kedua pihak.',
          durationMs: 16,
        },
      ],
      reasoningTrace:
        'Pasangan Cikajang, Garut ke Pasar Induk Caringin, Bandung terpilih karena kualitas Grade A (rating 4,9/5), jarak PP pendek 124,8 km, serta potongan BBM Dexlite 50:50 ringan sehingga harga bersih petani mencapai Rp 34.076/kg dan biaya tiba pengepul Rp 34.324/kg.',
      selectedMatch: {
        offerId: offers[0].id,
        demandId: demands[0].id,
        transactionId: 'tx-seed-cabai-pending',
        farmerNetTotalIdr: cabaiPendingCards.farmerRateCard.netTotalReceivedIdr,
        collectorLandedCostIdr: cabaiPendingCards.collectorRateCard.landedCostTotalIdr,
      },
      outcome: 'matched',
      createdAt: minutesAgo(18),
    },
  ];

  // Seed realistic monthly cashflow entries for both demo users
  const cashflowEntries: AppDatabaseState['cashflowEntries'] = [
    {
      id: 'cf-f-1',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      type: 'income',
      amountIdr: 21000000,
      category: 'Penjualan Panen',
      description: 'Penjualan Cabai Merah 600 kg ke UD Pasar Induk Caringin',
      commodity: 'Cabai Merah',
      quantityKg: 600,
      source: 'transaction',
      date: daysAgoDate(6),
      createdAt: minutesAgo(120),
    },
    {
      id: 'cf-f-2',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      type: 'expense',
      amountIdr: 850000,
      category: 'Sarana Produksi',
      description: 'Beli pupuk NPK dan obat jamur lahan Cikajang',
      source: 'telegram',
      date: daysAgoDate(4),
      createdAt: minutesAgo(90),
    },
    {
      id: 'cf-f-3',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      type: 'expense',
      amountIdr: 600000,
      category: 'Tenaga Kerja',
      description: 'Upah petik pagi 4 pekerja harian',
      source: 'web_chat',
      date: daysAgoDate(2),
      createdAt: minutesAgo(60),
    },
    {
      id: 'cf-c-1',
      ownerId: 'collector-caringin',
      ownerRole: 'collector',
      ownerName: 'UD Pasar Induk Caringin',
      type: 'expense',
      amountIdr: 21099106,
      category: 'Pembelian Komoditas',
      description: 'Beli Cabai Merah 600 kg dari Pak Hendra (termasuk BBM 50%)',
      commodity: 'Cabai Merah',
      quantityKg: 600,
      source: 'transaction',
      date: daysAgoDate(6),
      createdAt: minutesAgo(120),
    },
    {
      id: 'cf-c-2',
      ownerId: 'collector-caringin',
      ownerRole: 'collector',
      ownerName: 'UD Pasar Induk Caringin',
      type: 'expense',
      amountIdr: 320000,
      category: 'Kemasan & Gudang',
      description: 'Beli keranjang plastik berventilasi dan es balok',
      source: 'telegram',
      date: daysAgoDate(3),
      createdAt: minutesAgo(75),
    },
    {
      id: 'cf-c-3',
      ownerId: 'collector-caringin',
      ownerRole: 'collector',
      ownerName: 'UD Pasar Induk Caringin',
      type: 'expense',
      amountIdr: 450000,
      category: 'BBM & Logistik',
      description: 'Isi Dexlite armada pengantaran pasar Bandung',
      source: 'web_chat',
      date: daysAgoDate(1),
      createdAt: minutesAgo(40),
    },
  ];

  const chatMessages: AppDatabaseState['chatMessages'] = [
    {
      id: 'chat-f-welcome',
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      role: 'assistant',
      content:
        'Halo Pak Hendra! Saya siap membantu analisis harga jual wajar di Jawa Barat (berdasarkan modal tanam, waktu panen, dan harga pasar) serta mencatat pemasukan/pengeluaran. Contoh: "Modal cabai saya 24rb/kg, cocok jual berapa?" atau "Beli pupuk 150rb".',
      source: 'web',
      createdAt: minutesAgo(10),
    },
    {
      id: 'chat-c-welcome',
      ownerId: 'collector-caringin',
      ownerRole: 'collector',
      role: 'assistant',
      content:
        'Halo tim UD Pasar Induk Caringin! Saya siap membandingkan harga komoditas Jawa Barat dengan riwayat pembelian Anda, memberi rekomendasi waktu beli per 1 kg, dan merekap pengeluaran bulanan (${currentMonth}). Contoh: "Bandingkan harga cabai sekarang" atau "Bayar solar 200rb".'.replace(
          '${currentMonth}',
          currentMonth
        ),
      source: 'web',
      createdAt: minutesAgo(10),
    },
  ];

  const telegramLinks: AppDatabaseState['telegramLinks'] = [
    {
      ownerId: 'farmer-hendra',
      ownerRole: 'farmer',
      ownerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      linkCode: generateTelegramLinkCode('farmer'),
      linked: false,
    },
    {
      ownerId: 'collector-caringin',
      ownerRole: 'collector',
      ownerName: 'UD Pasar Induk Caringin',
      linkCode: generateTelegramLinkCode('collector'),
      linked: false,
    },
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
    telegramLinks,
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDatabase(): AppDatabaseState {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const seed = createSeedDatabaseState();
    saveDatabase(seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppDatabaseState>;

    // Automatically upgrade legacy pre-Jabar/pre-Auth database to new schema
    if (
      !parsed.users ||
      parsed.users.length === 0 ||
      !parsed.fuelConfig?.sourceMode ||
      !parsed.cashflowEntries ||
      !parsed.chatMessages ||
      !parsed.telegramLinks
    ) {
      const seed = createSeedDatabaseState();
      saveDatabase(seed);
      return seed;
    }

    return parsed as AppDatabaseState;
  } catch {
    const seed = createSeedDatabaseState();
    saveDatabase(seed);
    return seed;
  }
}

export function saveDatabase(state: AppDatabaseState): void {
  ensureDataDir();
  const tempFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tempFile, DB_FILE);
}
