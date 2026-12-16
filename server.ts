import 'dotenv/config';
import crypto from 'crypto';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import {
  CollectorDemand,
  CommodityType,
  COMMODITIES,
  DeliverySchedule,
  FarmerOffer,
  QualityGrade,
  QualityReview,
  TransactionStatus,
} from './src/domain/types';
import {
  canCollectorCreateDemand,
  computeAtomicStockDeduction,
  computeKpiMetrics,
  validateCollectorDemandInput,
  validateFarmerOfferInput,
  validateQualityReviewInput,
  validateStateTransition,
} from './src/domain/matchmaking';
import { createSeedDatabaseState, dbLock, loadDatabase, saveDatabase } from './server/store';
import { runAiMatchmakingAgent } from './server/aiAgent';
import { computeRoadRouteAndFuel } from './server/routesService';

const PORT = 3000;

function slugifyId(prefix: string, name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  return `${prefix}-${clean || crypto.randomUUID().slice(0, 6)}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // GET /api/state — Full platform state + live KPIs
  app.get('/api/state', (_req, res) => {
    const db = loadDatabase();
    const kpis = computeKpiMetrics(db.offers, db.demands, db.transactions);
    res.json({ state: db, kpis });
  });

  // POST /api/offers — FR-1.1 Input Penawaran Petani
  app.post('/api/offers', async (req, res) => {
    const body = req.body ?? {};
    const validation = validateFarmerOfferInput({
      farmerName: body.farmerName,
      commodity: body.commodity,
      stockKg: Number(body.stockKg),
      expectedPricePerKg: Number(body.expectedPricePerKg),
      grade: body.grade,
      lat: Number(body.lat),
      lng: Number(body.lng),
      locationLabel: body.locationLabel,
    });

    if (!validation.valid) {
      res.status(400).json({ error: 'Validasi input penawaran petani gagal.', details: validation.errors });
      return;
    }

    const offer = await dbLock.runExclusive(() => {
      const db = loadDatabase();
      const now = new Date().toISOString();
      const existingFarmer = db.offers.find(
        (o) => o.farmerName.toLowerCase() === String(body.farmerName).trim().toLowerCase()
      );
      const farmerId =
        typeof body.farmerId === 'string' && body.farmerId.trim()
          ? body.farmerId.trim()
          : existingFarmer?.farmerId || slugifyId('farmer', String(body.farmerName));

      const newOffer: FarmerOffer = {
        id: `offer-${crypto.randomUUID().slice(0, 8)}`,
        farmerId,
        farmerName: String(body.farmerName).trim(),
        commodity: body.commodity as CommodityType,
        initialStockKg: Math.round(Number(body.stockKg)),
        remainingStockKg: Math.round(Number(body.stockKg)),
        expectedPricePerKg: Math.round(Number(body.expectedPricePerKg)),
        location: {
          lat: Number(body.lat),
          lng: Number(body.lng),
          label: String(body.locationLabel).trim(),
        },
        grade: body.grade as QualityGrade,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };
      db.offers.unshift(newOffer);
      saveDatabase(db);
      return newOffer;
    });

    const db = loadDatabase();
    res.status(201).json({
      offer,
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // POST /api/demands — FR-1.2 Input Permintaan Pengepul + FR-5.3 Mandatory Review Gate
  app.post('/api/demands', async (req, res) => {
    const body = req.body ?? {};
    const validation = validateCollectorDemandInput({
      collectorName: body.collectorName,
      commodity: body.commodity,
      neededKg: Number(body.neededKg),
      maxPricePerKg: Number(body.maxPricePerKg),
      minGrade: body.minGrade,
      lat: Number(body.lat),
      lng: Number(body.lng),
      locationLabel: body.locationLabel,
    });

    if (!validation.valid) {
      res.status(400).json({ error: 'Validasi input permintaan pengepul gagal.', details: validation.errors });
      return;
    }

    const result = await dbLock.runExclusive(() => {
      const db = loadDatabase();
      const existingCollector = db.demands.find(
        (d) => d.collectorName.toLowerCase() === String(body.collectorName).trim().toLowerCase()
      );
      const collectorId =
        typeof body.collectorId === 'string' && body.collectorId.trim()
          ? body.collectorId.trim()
          : existingCollector?.collectorId || slugifyId('collector', String(body.collectorName));

      // Enforce PRD FR-5.3 & KPI 2.2: 100% review completion before new demand
      const gate = canCollectorCreateDemand(collectorId, db.transactions);
      if (!gate.allowed) {
        return {
          blocked: true as const,
          pendingReviewTransactions: gate.pendingReviewTransactions,
        };
      }

      const now = new Date().toISOString();
      const newDemand: CollectorDemand = {
        id: `demand-${crypto.randomUUID().slice(0, 8)}`,
        collectorId,
        collectorName: String(body.collectorName).trim(),
        commodity: body.commodity as CommodityType,
        initialNeededKg: Math.round(Number(body.neededKg)),
        remainingNeededKg: Math.round(Number(body.neededKg)),
        maxPricePerKg: Math.round(Number(body.maxPricePerKg)),
        location: {
          lat: Number(body.lat),
          lng: Number(body.lng),
          label: String(body.locationLabel).trim(),
        },
        minGrade: body.minGrade as QualityGrade,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };
      db.demands.unshift(newDemand);
      saveDatabase(db);
      return { blocked: false as const, demand: newDemand };
    });

    if (result.blocked) {
      res.status(409).json({
        error:
          'Permintaan baru diblokir: Pengepul wajib menyelesaikan ulasan kualitas pasca-pengiriman terlebih dahulu.',
        pendingReviewTransactionIds: result.pendingReviewTransactions.map((t) => t.id),
      });
      return;
    }

    const db = loadDatabase();
    res.status(201).json({
      demand: result.demand,
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // POST /api/agent/match — Tahap 2 & 3: Autonomous AI Agent Matchmaking & Dual Rate Card Generation
  app.post('/api/agent/match', async (req, res) => {
    const commodity = req.body?.commodity as CommodityType;
    if (!commodity || !COMMODITIES.includes(commodity)) {
      res.status(400).json({ error: 'Komoditas tidak valid untuk pencocokan Agen AI.' });
      return;
    }

    try {
      const matchRes = await runAiMatchmakingAgent(commodity, 'manual');
      const db = loadDatabase();
      res.json({
        ...matchRes,
        state: db,
        kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menjalankan Agen AI.';
      res.status(502).json({ error: message });
    }
  });

  // POST /api/transactions/:id/decision — Tahap 4 (HITL) & Tahap 5.1-5.2 (Atomic Stock Deduction + Auto-Fallback)
  app.post('/api/transactions/:id/decision', async (req, res) => {
    const txId = req.params.id;
    const { actor, decision, reason } = req.body ?? {};

    if (actor !== 'farmer' && actor !== 'collector') {
      res.status(400).json({ error: 'Aktor harus berupa farmer atau collector.' });
      return;
    }
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Keputusan harus berupa approve atau reject.' });
      return;
    }

    let triggerRematchCommodity: CommodityType | null = null;
    let updatedTxId = txId;

    try {
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const tx = db.transactions.find((t) => t.id === txId);
        if (!tx) {
          throw Object.assign(new Error('Transaksi tidak ditemukan.'), { statusCode: 404 });
        }
        if (tx.status !== 'PENDING_APPROVAL') {
          throw Object.assign(
            new Error(`Transaksi sudah berstatus ${tx.status} dan tidak dapat diubah lagi.`),
            { statusCode: 409 }
          );
        }

        const now = new Date().toISOString();

        if (decision === 'reject') {
          if (!validateStateTransition(tx.status, 'REJECTED')) {
            throw Object.assign(new Error('Transisi status ke REJECTED tidak valid.'), {
              statusCode: 409,
            });
          }
          tx.status = 'REJECTED';
          tx.rejectedBy = actor;
          tx.rejectionReason =
            typeof reason === 'string' && reason.trim()
              ? reason.trim()
              : actor === 'farmer'
                ? 'Ditolak oleh Petani pada gerbang persetujuan Rate Card.'
                : 'Ditolak oleh Pengepul pada gerbang persetujuan Rate Card.';
          tx.updatedAt = now;

          const alreadyRecorded = db.rejectedPairs.some(
            (p) => p.offerId === tx.offerId && p.demandId === tx.demandId
          );
          if (!alreadyRecorded) {
            db.rejectedPairs.push({
              offerId: tx.offerId,
              demandId: tx.demandId,
              rejectedAt: now,
            });
          }
          triggerRematchCommodity = tx.commodity;
          saveDatabase(db);
          return;
        }

        // Approve flow
        if (actor === 'farmer') tx.farmerApproved = true;
        if (actor === 'collector') tx.collectorApproved = true;
        tx.updatedAt = now;

        // If BOTH approved -> Atomic stock deduction inside dbLock (PRD Section 6)
        if (tx.farmerApproved && tx.collectorApproved) {
          if (!validateStateTransition(tx.status, 'DEAL')) {
            throw Object.assign(new Error('Transisi status ke DEAL tidak valid.'), {
              statusCode: 409,
            });
          }

          const offer = db.offers.find((o) => o.id === tx.offerId);
          const demand = db.demands.find((d) => d.id === tx.demandId);
          if (!offer || !demand) {
            throw Object.assign(
              new Error('Data penawaran atau permintaan terkait tidak ditemukan.'),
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

          const schedule: DeliverySchedule = {
            dispatchWindow: 'Besok, 05:00 – 08:00 WIB (Petik Pagi / Muat Gudang)',
            pickupLocation: offer.location.label,
            dropoffLocation: demand.location.label,
            vehicleRecommendation: `${db.fuelConfig.vehicleClass} (muatan ${tx.volumeKg.toLocaleString('id-ID')} kg)`,
            instructions: `Pastikan kemasan ${tx.commodity} (${tx.grade}) berventilasi baik. Biaya BBM 50:50 (${tx.routeFuel.roundTripDistanceKm} km PP) telah terkunci otomatis pada Rate Card.`,
            confirmedAt: now,
          };

          tx.status = 'DEAL';
          tx.dealLockedAt = now;
          tx.deliverySchedule = schedule;
        }

        saveDatabase(db);
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      const message = err instanceof Error ? err.message : 'Gagal memproses keputusan.';
      res.status(status).json({ error: message });
      return;
    }

    // FR-4.3 Auto-Fallback Re-matching if rejected
    let autoRematch: {
      attempted: boolean;
      newTransactionId?: string;
      message?: string;
      quotaExceeded?: boolean;
    } = { attempted: false };

    if (triggerRematchCommodity) {
      try {
        const rematchRes = await runAiMatchmakingAgent(
          triggerRematchCommodity,
          'auto_fallback_rematch',
          updatedTxId
        );
        autoRematch = {
          attempted: true,
          newTransactionId: rematchRes.transaction?.id,
          quotaExceeded: rematchRes.quotaExceeded,
          message: rematchRes.transaction
            ? `Auto-Fallback aktif: Agen AI otomatis menerbitkan kandidat alternatif ${rematchRes.transaction.farmerName} ↔ ${rematchRes.transaction.collectorName}.`
            : 'Auto-Fallback selesai: Tidak ada kandidat alternatif lain yang memenuhi kriteria saat ini.',
        };
      } catch (err) {
        autoRematch = {
          attempted: true,
          message: `Auto-Fallback gagal dijalankan: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    const db = loadDatabase();
    res.json({
      transaction: db.transactions.find((t) => t.id === updatedTxId),
      autoRematch,
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // POST /api/transactions/:id/status — Advance delivery state (DEAL -> IN_TRANSIT -> DELIVERED)
  app.post('/api/transactions/:id/status', async (req, res) => {
    const txId = req.params.id;
    const nextStatus = req.body?.status as TransactionStatus;

    if (nextStatus !== 'IN_TRANSIT' && nextStatus !== 'DELIVERED') {
      res.status(400).json({ error: 'Status pengiriman harus IN_TRANSIT atau DELIVERED.' });
      return;
    }

    try {
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const tx = db.transactions.find((t) => t.id === txId);
        if (!tx) {
          throw Object.assign(new Error('Transaksi tidak ditemukan.'), { statusCode: 404 });
        }
        if (!validateStateTransition(tx.status, nextStatus)) {
          throw Object.assign(
            new Error(`Transisi status tidak diizinkan dari ${tx.status} ke ${nextStatus}.`),
            { statusCode: 409 }
          );
        }
        const now = new Date().toISOString();
        tx.status = nextStatus;
        if (nextStatus === 'DELIVERED') {
          tx.deliveredAt = now;
        }
        tx.updatedAt = now;
        saveDatabase(db);
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status.' });
      return;
    }

    const db = loadDatabase();
    res.json({
      transaction: db.transactions.find((t) => t.id === txId),
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // POST /api/transactions/:id/review — FR-5.3 Mandatory Post-Delivery Quality Review
  app.post('/api/transactions/:id/review', async (req, res) => {
    const txId = req.params.id;
    const body = req.body ?? {};
    const validation = validateQualityReviewInput({
      rating: Number(body.rating),
      freshnessNote: body.freshnessNote,
      gradeComplianceNote: body.gradeComplianceNote,
      weightShrinkagePercent: Number(body.weightShrinkagePercent),
      conditionNotes: body.conditionNotes,
    });

    if (!validation.valid) {
      res.status(400).json({ error: 'Validasi ulasan kualitas gagal.', details: validation.errors });
      return;
    }

    try {
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const tx = db.transactions.find((t) => t.id === txId);
        if (!tx) {
          throw Object.assign(new Error('Transaksi tidak ditemukan.'), { statusCode: 404 });
        }
        if (!validateStateTransition(tx.status, 'COMPLETED_REVIEWED')) {
          throw Object.assign(
            new Error(`Ulasan hanya dapat dikirim untuk transaksi berstatus DELIVERED (saat ini: ${tx.status}).`),
            { statusCode: 409 }
          );
        }

        const now = new Date().toISOString();
        const review: QualityReview = {
          id: `rev-${crypto.randomUUID().slice(0, 8)}`,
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
          createdAt: now,
        };

        db.reviews.unshift(review);
        tx.status = 'COMPLETED_REVIEWED';
        tx.reviewId = review.id;
        tx.reviewedAt = now;
        tx.updatedAt = now;
        saveDatabase(db);
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 400;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan ulasan.' });
      return;
    }

    const db = loadDatabase();
    res.status(201).json({
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // PUT /api/admin/fuel-config — Section 7 Admin Dynamic Fuel Config
  app.put('/api/admin/fuel-config', async (req, res) => {
    const { fuelType, pricePerLiterIdr, consumptionKmPerLiter, vehicleClass } = req.body ?? {};
    const price = Number(pricePerLiterIdr);
    const consumption = Number(consumptionKmPerLiter);

    if (!fuelType || typeof fuelType !== 'string' || fuelType.trim().length < 2) {
      res.status(400).json({ error: 'Nama jenis BBM wajib diisi.' });
      return;
    }
    if (!Number.isFinite(price) || price < 3000 || price > 50000) {
      res.status(400).json({ error: 'Harga BBM per liter harus antara Rp 3.000 – Rp 50.000.' });
      return;
    }
    if (!Number.isFinite(consumption) || consumption < 2 || consumption > 30) {
      res.status(400).json({ error: 'Konsumsi BBM kendaraan harus antara 2 – 30 km/liter.' });
      return;
    }

    await dbLock.runExclusive(() => {
      const db = loadDatabase();
      db.fuelConfig = {
        fuelType: fuelType.trim(),
        pricePerLiterIdr: Math.round(price),
        consumptionKmPerLiter: Math.round(consumption * 10) / 10,
        vehicleClass:
          typeof vehicleClass === 'string' && vehicleClass.trim()
            ? vehicleClass.trim()
            : db.fuelConfig.vehicleClass,
        updatedAt: new Date().toISOString(),
      };
      saveDatabase(db);
    });

    const db = loadDatabase();
    res.json({
      fuelConfig: db.fuelConfig,
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  // POST /api/routes/preview — Server-side Routes API proxy for route preview
  app.post('/api/routes/preview', async (req, res) => {
    const { origin, destination } = req.body ?? {};
    if (
      !origin ||
      !destination ||
      !Number.isFinite(Number(origin.lat)) ||
      !Number.isFinite(Number(origin.lng)) ||
      !Number.isFinite(Number(destination.lat)) ||
      !Number.isFinite(Number(destination.lng))
    ) {
      res.status(400).json({ error: 'Koordinat asal dan tujuan tidak valid.' });
      return;
    }

    const db = loadDatabase();
    const routeRes = await computeRoadRouteAndFuel(
      { lat: Number(origin.lat), lng: Number(origin.lng), label: String(origin.label || 'Asal') },
      {
        lat: Number(destination.lat),
        lng: Number(destination.lng),
        label: String(destination.label || 'Tujuan'),
      },
      db.fuelConfig
    );
    res.json(routeRes);
  });

  // POST /api/admin/reset-demo — Reset demo database cleanly
  app.post('/api/admin/reset-demo', async (_req, res) => {
    await dbLock.runExclusive(() => {
      const seed = createSeedDatabaseState();
      saveDatabase(seed);
    });
    const db = loadDatabase();
    res.json({
      state: db,
      kpis: computeKpiMetrics(db.offers, db.demands, db.transactions),
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TaniTera server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TaniTera server:', err);
  process.exit(1);
});
