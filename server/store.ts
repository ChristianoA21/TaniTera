import fs from 'fs';
import path from 'path';
import {
  AppDatabaseState,
  FuelConfig,
} from '../src/domain/types';
import { buildDualRateCards, calculateFuelSplit } from '../src/domain/matchmaking';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'agri_db.json');

/**
 * Simple FIFO async mutex to enforce database transaction locking
 * during stock deduction at DEAL confirmation (PRD Section 6).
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

export function createSeedDatabaseState(): AppDatabaseState {
  const minutesAgo = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();

  const fuelConfig: FuelConfig = {
    fuelType: 'Dexlite / Biosolar Logistik',
    pricePerLiterIdr: 13500,
    consumptionKmPerLiter: 8.5,
    vehicleClass: 'Truk Ringan / Pikap L300',
    updatedAt: minutesAgo(60),
  };

  const offers: AppDatabaseState['offers'] = [
    {
      id: 'offer-cabai-garut',
      farmerId: 'farmer-hendra',
      farmerName: 'Pak Hendra Wijaya (Poktan Cikajang)',
      commodity: 'Cabai Merah',
      initialStockKg: 1200,
      remainingStockKg: 1200,
      expectedPricePerKg: 32000,
      location: { lat: -7.362, lng: 107.792, label: 'Cikajang, Garut (Sentra Cabai)' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(22),
      updatedAt: minutesAgo(22),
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
      createdAt: minutesAgo(18),
      updatedAt: minutesAgo(18),
    },
    {
      id: 'offer-bawang-brebes',
      farmerId: 'farmer-siti',
      farmerName: 'Ibu Siti Aminah (Tani Makmur Brebes)',
      commodity: 'Bawang Merah',
      initialStockKg: 2000,
      remainingStockKg: 2000,
      expectedPricePerKg: 26000,
      location: { lat: -6.8731, lng: 109.0422, label: 'Wanasari, Brebes (Sentra Bawang)' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: minutesAgo(28),
      updatedAt: minutesAgo(28),
    },
    {
      id: 'offer-jagung-grobogan',
      farmerId: 'farmer-sutrisno',
      farmerName: 'Pak Sutrisno (Koperasi Tani Grobogan)',
      commodity: 'Jagung',
      initialStockKg: 3500,
      remainingStockKg: 2000,
      expectedPricePerKg: 5400,
      location: { lat: -7.0281, lng: 110.9225, label: 'Grobogan, Jawa Tengah (Sentra Jagung)' },
      grade: 'Grade A',
      status: 'ACTIVE',
      createdAt: '2026-12-15T22:00:00.000Z',
      updatedAt: '2026-12-16T00:10:00.000Z',
    },
  ];

  const demands: AppDatabaseState['demands'] = [
    {
      id: 'demand-cabai-kramatjati',
      collectorId: 'collector-kramatjati',
      collectorName: 'PT Sentra Pangan Kramat Jati',
      commodity: 'Cabai Merah',
      initialNeededKg: 1000,
      remainingNeededKg: 1000,
      maxPricePerKg: 36500,
      location: { lat: -6.2889, lng: 106.8662, label: 'Pasar Induk Kramat Jati, Jakarta Timur' },
      minGrade: 'Grade A',
      status: 'ACTIVE',
      createdAt: '2026-12-16T01:20:00.000Z',
      updatedAt: '2026-12-16T01:20:00.000Z',
    },
    {
      id: 'demand-cabai-caringin',
      collectorId: 'collector-caringin',
      collectorName: 'UD Pasar Induk Caringin',
      commodity: 'Cabai Merah',
      initialNeededKg: 1000,
      remainingNeededKg: 1000,
      maxPricePerKg: 33200,
      location: { lat: -6.9428, lng: 107.5812, label: 'Pasar Induk Caringin, Bandung' },
      minGrade: 'Grade B',
      status: 'ACTIVE',
      createdAt: '2026-12-16T01:30:00.000Z',
      updatedAt: '2026-12-16T01:30:00.000Z',
    },
    {
      id: 'demand-bawang-semarang',
      collectorId: 'collector-semarang',
      collectorName: 'CV Agro Nusantara Semarang',
      commodity: 'Bawang Merah',
      initialNeededKg: 1500,
      remainingNeededKg: 1500,
      maxPricePerKg: 29000,
      location: { lat: -6.9708, lng: 110.4256, label: 'Pasar Johar / Gudang Agro Semarang' },
      minGrade: 'Grade A',
      status: 'ACTIVE',
      createdAt: '2026-12-16T00:50:00.000Z',
      updatedAt: '2026-12-16T00:50:00.000Z',
    },
    {
      id: 'demand-bawang-cibitung',
      collectorId: 'collector-cibitung',
      collectorName: 'UD Sumber Hasil Cibitung',
      commodity: 'Bawang Merah',
      initialNeededKg: 1200,
      remainingNeededKg: 1200,
      maxPricePerKg: 27800,
      location: { lat: -6.2636, lng: 107.0908, label: 'Pasar Induk Cibitung, Bekasi' },
      minGrade: 'Grade B',
      status: 'ACTIVE',
      createdAt: '2026-12-16T00:55:00.000Z',
      updatedAt: '2026-12-16T00:55:00.000Z',
    },
    {
      id: 'demand-jagung-jogja',
      collectorId: 'collector-jogja',
      collectorName: 'Koperasi Pakan Giwangan',
      commodity: 'Jagung',
      initialNeededKg: 1500,
      remainingNeededKg: 0,
      maxPricePerKg: 6100,
      location: { lat: -7.8342, lng: 110.3886, label: 'Pasar Induk Giwangan, Yogyakarta' },
      minGrade: 'Grade A',
      status: 'FULFILLED',
      createdAt: '2026-12-15T22:10:00.000Z',
      updatedAt: '2026-12-16T00:10:00.000Z',
    },
  ];

  const reviews: AppDatabaseState['reviews'] = [
    {
      id: 'rev-hendra-1',
      transactionId: 'tx-hist-hendra-1',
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
        'Cabai merah keriting petik pagi, kadar air rendah, susut bobot di bawah 1,5%, sortasi sangat konsisten.',
      createdAt: '2026-12-08T09:00:00.000Z',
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
      freshnessNote: 'Segar sampai gudang meski rute lintas kota',
      gradeComplianceNote: 'Sesuai Grade A',
      weightShrinkagePercent: 1.4,
      conditionNotes:
        'Pengemasan keranjang berventilasi sangat rapi, warna merah merata, sangat layak untuk pasar induk Jakarta.',
      createdAt: '2026-12-12T10:30:00.000Z',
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
      rating: 3.5,
      freshnessNote: 'Cukup segar, sedikit lembap di lapisan bawah',
      gradeComplianceNote: 'Grade B sesuai, namun ada campuran ukuran kecil ~12%',
      weightShrinkagePercent: 3.2,
      conditionNotes:
        'Pengiriman tepat waktu, namun perlu sortasi ulang untuk memisahkan cabai ukuran kecil sebelum masuk ritel.',
      createdAt: '2026-12-11T07:45:00.000Z',
    },
    {
      id: 'rev-siti-1',
      transactionId: 'tx-hist-siti-1',
      farmerId: 'farmer-siti',
      farmerName: 'Ibu Siti Aminah (Tani Makmur Brebes)',
      collectorId: 'collector-semarang',
      collectorName: 'CV Agro Nusantara Semarang',
      commodity: 'Bawang Merah',
      claimedGrade: 'Grade A',
      rating: 4.8,
      freshnessNote: 'Umbi kering simpan optimal, kulit mengilap',
      gradeComplianceNote: 'Sesuai Grade A diameter > 2,5 cm',
      weightShrinkagePercent: 0.9,
      conditionNotes:
        'Kadar air rendah, tidak ada umbi busuk, karung jaring 25 kg tertimbang akurat.',
      createdAt: '2026-12-10T11:20:00.000Z',
    },
    {
      id: 'rev-sutrisno-1',
      transactionId: 'tx-seed-jagung-done',
      farmerId: 'farmer-sutrisno',
      farmerName: 'Pak Sutrisno (Koperasi Tani Grobogan)',
      collectorId: 'collector-jogja',
      collectorName: 'Koperasi Pakan Giwangan',
      commodity: 'Jagung',
      claimedGrade: 'Grade A',
      rating: 4.9,
      freshnessNote: 'Jagung pipil kering kadar air 14%',
      gradeComplianceNote: 'Sesuai Grade A pakan & konsumsi',
      weightShrinkagePercent: 0.6,
      conditionNotes:
        'Biji bersih dari tongkol, kadar air seragam 14%, tidak berjamur, sangat memuaskan.',
      createdAt: '2026-12-16T00:55:00.000Z',
    },
  ];

  // Seed 1 COMPLETED_REVIEWED transaction (Jagung) for real KPI baseline
  const jagungRoute = calculateFuelSplit(138.4, fuelConfig, 165, 'road_estimate_fallback');
  const jagungCards = buildDualRateCards({
    offer: offers[3],
    demand: demands[4],
    volumeKg: 1500,
    dealPricePerKg: 5900,
    routeFuel: jagungRoute,
    farmerReviews: [reviews[4]],
    farmerReasoningSummary:
      'Koperasi Pakan Giwangan menawarkan harga Rp 5.900/kg untuk 1.500 kg Jagung Grade A sehingga pendapatan bersih petani mencapai Rp 8.630.000 setelah potongan 50% BBM.',
  });

  // Seed 1 PENDING_APPROVAL transaction (Bawang Merah) ready for HITL Approval or Reject + Auto-Rematch
  const bawangRoute = calculateFuelSplit(168.5, fuelConfig, 155, 'road_estimate_fallback');
  const bawangCards = buildDualRateCards({
    offer: offers[2],
    demand: demands[2],
    volumeKg: 1500,
    dealPricePerKg: 28000,
    routeFuel: bawangRoute,
    farmerReviews: [reviews[3]],
    farmerReasoningSummary:
      'Meskipun rute tol Trans-Jawa ke Semarang menempuh 337 km PP dengan porsi 50% BBM Rp 267.618, harga kesepakatan Rp 28.000/kg menghasilkan pendapatan bersih Rp 41.732.382 (Rp 27.822/kg bersih), lebih tinggi Rp 1.580.000 dibanding penawaran Cibitung.',
    collectorReputationSummary:
      'Klaim Grade A didukung rekam jejak rating 4,8/5 dari pengiriman sebelumnya (umbi kering simpan optimal, susut bobot 0,9%, karung jaring akurat).',
  });

  const transactions: AppDatabaseState['transactions'] = [
    {
      id: 'tx-seed-bawang-pending',
      offerId: offers[2].id,
      demandId: demands[2].id,
      farmerId: offers[2].farmerId,
      farmerName: offers[2].farmerName,
      collectorId: demands[2].collectorId,
      collectorName: demands[2].collectorName,
      commodity: 'Bawang Merah',
      grade: 'Grade A',
      volumeKg: 1500,
      dealPricePerKg: 28000,
      routeFuel: bawangRoute,
      farmerRateCard: bawangCards.farmerRateCard,
      collectorRateCard: bawangCards.collectorRateCard,
      status: 'PENDING_APPROVAL',
      farmerApproved: false,
      collectorApproved: false,
      attemptNumber: 1,
      auditLogId: 'audit-seed-bawang',
      createdAt: minutesAgo(16),
      updatedAt: minutesAgo(16),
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
        dispatchWindow: '16 Des 2026, 04:30 – 07:30 WIB',
        pickupLocation: offers[3].location.label,
        dropoffLocation: demands[4].location.label,
        vehicleRecommendation: 'Truk Engkel / Pikap Bak Terbuka (kapasitas 1,5–2 ton)',
        instructions: 'Gunakan terpal kedap air, serahkan surat jalan digital saat bongkar muat di Pasar Giwangan.',
        confirmedAt: '2026-12-15T22:52:00.000Z',
      },
      reviewId: 'rev-sutrisno-1',
      createdAt: '2026-12-15T22:15:00.000Z',
      dealLockedAt: '2026-12-15T22:52:00.000Z',
      deliveredAt: '2026-12-16T00:40:00.000Z',
      reviewedAt: '2026-12-16T00:55:00.000Z',
      updatedAt: '2026-12-16T00:55:00.000Z',
    },
  ];

  const auditLogs: AppDatabaseState['auditLogs'] = [
    {
      id: 'audit-seed-bawang',
      commodity: 'Bawang Merah',
      triggerType: 'manual',
      modelUsed: 'gemini-4-hydrogen',
      elapsedMs: 3820,
      fuelConfigSnapshot: fuelConfig,
      toolCalls: [
        {
          step: 1,
          toolName: 'get_active_offers',
          arguments: { commodity_type: 'Bawang Merah' },
          resultSummary: 'Ditemukan 1 penawaran aktif (Ibu Siti Aminah, 2.000 kg Grade A, Rp 26.000/kg).',
          durationMs: 14,
        },
        {
          step: 2,
          toolName: 'get_active_demands',
          arguments: { commodity_type: 'Bawang Merah' },
          resultSummary: 'Ditemukan 2 permintaan aktif: CV Agro Nusantara Semarang (Rp 29.000/kg, Min Grade A) & UD Sumber Hasil Cibitung (Rp 27.800/kg, Min Grade B).',
          durationMs: 12,
        },
        {
          step: 3,
          toolName: 'calculate_route_and_fuel',
          arguments: {
            origin_label: 'Wanasari, Brebes',
            dest_label: 'Pasar Johar / Gudang Agro Semarang',
          },
          resultSummary: 'Rute darat truk 168,5 km satu arah (337 km PP), total BBM Rp 535.236, pembagian 50:50 = Rp 267.618 per pihak.',
          durationMs: 410,
        },
        {
          step: 4,
          toolName: 'get_farmer_quality_history',
          arguments: { farmer_id: 'farmer-siti' },
          resultSummary: 'Rating rata-rata 4,8/5 dari 1 transaksi historis (susut bobot 0,9%, Grade A konsisten).',
          durationMs: 9,
        },
        {
          step: 5,
          toolName: 'generate_rate_cards',
          arguments: {
            offer_id: 'offer-bawang-brebes',
            demand_id: 'demand-bawang-semarang',
            volume_kg: 1500,
            deal_price_per_kg: 28000,
          },
          resultSummary: 'Dual Rate Card diterbitkan. Status transaksi: PENDING_APPROVAL.',
          durationMs: 18,
        },
      ],
      reasoningTrace:
        'Evaluasi multi-variabel membandingkan kandidat Semarang vs Cibitung untuk stok Bawang Merah Grade A Brebes. Semarang menawarkan plafon harga lebih tinggi (Rp 29.000/kg) dan lebih dekat dari Brebes (168,5 km vs 234 km ke Cibitung), sehingga biaya BBM 50:50 lebih hemat sekaligus menghasilkan Harga Bersih Petani Rp 41.732.382 (Rp 27.822/kg bersih) dan Landed Cost Pengepul Rp 28.178/kg yang masih di bawah batas maksimal Rp 29.000/kg.',
      selectedMatch: {
        offerId: offers[2].id,
        demandId: demands[2].id,
        transactionId: 'tx-seed-bawang-pending',
        farmerNetTotalIdr: bawangCards.farmerRateCard.netTotalReceivedIdr,
        collectorLandedCostIdr: bawangCards.collectorRateCard.landedCostTotalIdr,
      },
      outcome: 'matched',
      createdAt: '2026-12-16T01:05:00.000Z',
    },
  ];

  return {
    fuelConfig,
    offers,
    demands,
    transactions,
    reviews,
    auditLogs,
    rejectedPairs: [],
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
    return JSON.parse(raw) as AppDatabaseState;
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
