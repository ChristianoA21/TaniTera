import 'dotenv/config';
import crypto from 'crypto';
import path from 'path';
import express from 'express';
import {
  COMMODITIES,
  PERTAMINA_WEST_JAVA_PRICES,
} from './src/domain/types.ts';
import type {
  AppDatabaseState,
  AuthUser,
  CollectorDemand,
  CommodityType,
  DeliverySchedule,
  FarmerOffer,
  PertaminaProduct,
  PublicDatabaseState,
  QualityGrade,
  QualityReview,
  TransactionStatus,
} from './src/domain/types.ts';
import {
  canCollectorCreateDemand,
  computeAtomicStockDeduction,
  computeKpiMetrics,
  validateCollectorDemandInput,
  validateFarmerOfferInput,
  validateQualityReviewInput,
  validateStateTransition,
} from './src/domain/matchmaking.ts';
import {
  buildCollectorPriceComparisons,
  computeAdminAnalytics,
  computeCommodityMarketSummaries,
  summarizeMonthlyCashflow,
} from './src/domain/finance.ts';
import {
  createSeedDatabaseState,
  dbLock,
  generateTelegramLinkCode,
  loadDatabase,
  saveDatabase,
} from './server/store.ts';
import { runAiMatchmakingAgent } from './server/aiAgent.ts';
import { computeRoadRouteAndFuel } from './server/routesService.ts';
import {
  createAuthMiddleware,
  createSessionToken,
  requireRole,
  toPublicUser,
  verifyPassword,
} from './server/auth.ts';
import type { AuthenticatedRequest } from './server/auth.ts';
import { processAssistantMessage } from './server/chatAssistant.ts';
import {
  getTelegramTransportStatus,
  handleTelegramUpdate,
  initializeTelegramTransport,
  setupTelegramWebhook,
  startTelegramPolling,
} from './server/telegramBot.ts';

const PORT = Number(process.env.PORT) || 3000;

function slugifyId(prefix: string, name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  return `${prefix}-${clean || crypto.randomUUID().slice(0, 6)}`;
}

/**
 * Builds role-scoped state so Petani & Pengepul cannot inspect other users' private transactions
 * while Admin Master receives read-only Jawa Barat aggregates.
 */
function buildScopedState(db: AppDatabaseState, user: AuthUser): PublicDatabaseState {
  const marketSummaries = computeCommodityMarketSummaries(db.offers, db.demands);

  if (user.role === 'admin') {
    return {
      fuelConfig: db.fuelConfig,
      offers: db.offers,
      demands: db.demands,
      transactions: db.transactions,
      reviews: db.reviews,
      auditLogs: db.auditLogs,
      rejectedPairs: db.rejectedPairs,
      marketSummaries,
      adminAnalytics: computeAdminAnalytics(db.offers, db.demands, db.transactions),
    };
  }

  const entityId = user.linkedEntityId || user.id;
  const scopedTransactions = db.transactions.filter((tx) =>
    user.role === 'farmer' ? tx.farmerId === entityId : tx.collectorId === entityId
  );

  // Market listings remain visible for transparency & matchmaking context; private deals stay isolated
  return {
    fuelConfig: db.fuelConfig,
    offers: db.offers,
    demands: db.demands,
    transactions: scopedTransactions,
    reviews: db.reviews,
    auditLogs: db.auditLogs.slice(0, 15),
    rejectedPairs: db.rejectedPairs,
    marketSummaries,
  };
}

function getScopedKpis(scoped: PublicDatabaseState) {
  return computeKpiMetrics(scoped.offers, scoped.demands, scoped.transactions);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const requireAuth = createAuthMiddleware(() => loadDatabase().users);

  // =========================================================================
  // AUTHENTICATION ROUTES (Public login + authenticated session info)
  // =========================================================================
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
      return;
    }

    const db = loadDatabase();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Email atau kata sandi tidak cocok.' });
      return;
    }

    const publicUser = toPublicUser(user);
    const token = createSessionToken(publicUser);
    const scopedState = buildScopedState(db, publicUser);

    res.json({
      token,
      user: publicUser,
      state: scopedState,
      kpis: getScopedKpis(scopedState),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const db = loadDatabase();
    const scopedState = buildScopedState(db, user);
    res.json({
      user,
      state: scopedState,
      kpis: getScopedKpis(scopedState),
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  // =========================================================================
  // TELEGRAM BOT WEBHOOK (Public endpoint verified via optional secret header)
  // =========================================================================
  app.post('/api/telegram/webhook', async (req, res) => {
    const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
      const a = Buffer.from(provided, 'utf-8');
      const b = Buffer.from(expectedSecret, 'utf-8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Secret webhook Telegram tidak valid.' });
        return;
      }
    }

    try {
      const result = await handleTelegramUpdate(req.body ?? {});
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses pesan Telegram.' });
    }
  });

  // =========================================================================
  // AUTHENTICATED PLATFORM STATE & MARKET ROUTES
  // =========================================================================
  app.get('/api/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const scopedState = buildScopedState(db, req.authUser!);
    res.json({ state: scopedState, kpis: getScopedKpis(scopedState) });
  });

  // POST /api/offers — Petani only + Jawa Barat bounds validation
  app.post('/api/offers', requireAuth, requireRole('farmer'), async (req: AuthenticatedRequest, res) => {
    const body = req.body ?? {};
    const user = req.authUser!;
    const farmerName =
      typeof body.farmerName === 'string' && body.farmerName.trim()
        ? body.farmerName.trim()
        : user.displayName;

    const validation = validateFarmerOfferInput({
      farmerName,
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
      const farmerId = user.linkedEntityId || user.id;

      const newOffer: FarmerOffer = {
        id: `offer-${crypto.randomUUID().slice(0, 8)}`,
        farmerId,
        farmerName,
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
    const scopedState = buildScopedState(db, user);
    res.status(201).json({
      offer,
      state: scopedState,
      kpis: getScopedKpis(scopedState),
    });
  });

  // POST /api/demands — Pengepul only + Jawa Barat bounds + Mandatory Review Gate
  app.post(
    '/api/demands',
    requireAuth,
    requireRole('collector'),
    async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const user = req.authUser!;
      const collectorName =
        typeof body.collectorName === 'string' && body.collectorName.trim()
          ? body.collectorName.trim()
          : user.displayName;

      const validation = validateCollectorDemandInput({
        collectorName,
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
        const collectorId = user.linkedEntityId || slugifyId('collector', collectorName);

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
          collectorName,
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
            'Permintaan baru diblokir: Selesaikan ulasan kualitas pasca-pengiriman terlebih dahulu.',
          pendingReviewTransactionIds: result.pendingReviewTransactions.map((t) => t.id),
        });
        return;
      }

      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.status(201).json({
        demand: result.demand,
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  // POST /api/agent/match — Farmer or Collector only (Admin Master is Read-Only)
  app.post(
    '/api/agent/match',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const commodity = req.body?.commodity as CommodityType;
      if (!commodity || !COMMODITIES.includes(commodity)) {
        res.status(400).json({ error: 'Komoditas tidak valid untuk pencocokan Agen AI.' });
        return;
      }

      try {
        const matchRes = await runAiMatchmakingAgent(commodity, 'manual');
        const db = loadDatabase();
        const scopedState = buildScopedState(db, req.authUser!);
        res.json({
          ...matchRes,
          state: scopedState,
          kpis: getScopedKpis(scopedState),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Gagal menjalankan Agen AI.';
        res.status(502).json({ error: message });
      }
    }
  );

  // POST /api/transactions/:id/decision — HITL approve/reject scoped to authenticated role
  app.post(
    '/api/transactions/:id/decision',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const txId = req.params.id;
      const user = req.authUser!;
      const { actor, decision, reason } = req.body ?? {};

      if (actor !== 'farmer' && actor !== 'collector') {
        res.status(400).json({ error: 'Aktor harus berupa farmer atau collector.' });
        return;
      }
      if (actor !== user.role) {
        res.status(403).json({
          error: `Akun ${user.role === 'farmer' ? 'Petani' : 'Pengepul'} hanya dapat mengambil keputusan atas perannya sendiri.`,
        });
        return;
      }
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'Keputusan harus berupa approve atau reject.' });
        return;
      }

      let triggerRematchCommodity: CommodityType | null = null;
      const entityId = user.linkedEntityId || user.id;

      try {
        await dbLock.runExclusive(() => {
          const db = loadDatabase();
          const tx = db.transactions.find((t) => t.id === txId);
          if (!tx) {
            throw Object.assign(new Error('Transaksi tidak ditemukan.'), { statusCode: 404 });
          }
          if (
            (user.role === 'farmer' && tx.farmerId !== entityId) ||
            (user.role === 'collector' && tx.collectorId !== entityId)
          ) {
            throw Object.assign(new Error('Anda tidak memiliki akses ke transaksi ini.'), {
              statusCode: 403,
            });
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

          if (actor === 'farmer') tx.farmerApproved = true;
          if (actor === 'collector') tx.collectorApproved = true;
          tx.updatedAt = now;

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
              instructions: `Pastikan kemasan ${tx.commodity} (${tx.grade}) berventilasi baik. Biaya BBM 50:50 (${tx.routeFuel.roundTripDistanceKm} km PP) telah terkunci pada Rate Card.`,
              confirmedAt: now,
            };

            tx.status = 'DEAL';
            tx.dealLockedAt = now;
            tx.deliverySchedule = schedule;

            // Record transaction automatically into cashflow ledger for both parties
            const today = now.slice(0, 10);
            db.cashflowEntries.unshift(
              {
                id: `cf-${crypto.randomUUID().slice(0, 8)}`,
                ownerId: tx.farmerId,
                ownerRole: 'farmer',
                ownerName: tx.farmerName,
                type: 'income',
                amountIdr: tx.farmerRateCard.netTotalReceivedIdr,
                category: 'Penjualan Panen',
                description: `Deal ${tx.commodity} ${tx.volumeKg} kg ke ${tx.collectorName} (bersih setelah BBM 50%)`,
                commodity: tx.commodity,
                quantityKg: tx.volumeKg,
                source: 'transaction',
                date: today,
                createdAt: now,
              },
              {
                id: `cf-${crypto.randomUUID().slice(0, 8)}`,
                ownerId: tx.collectorId,
                ownerRole: 'collector',
                ownerName: tx.collectorName,
                type: 'expense',
                amountIdr: tx.collectorRateCard.landedCostTotalIdr,
                category: 'Pembelian Komoditas',
                description: `Deal ${tx.commodity} ${tx.volumeKg} kg dari ${tx.farmerName} (termasuk BBM 50%)`,
                commodity: tx.commodity,
                quantityKg: tx.volumeKg,
                source: 'transaction',
                date: today,
                createdAt: now,
              }
            );
          }

          saveDatabase(db);
        });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode || 400;
        const message = err instanceof Error ? err.message : 'Gagal memproses keputusan.';
        res.status(status).json({ error: message });
        return;
      }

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
            txId
          );
          autoRematch = {
            attempted: true,
            newTransactionId: rematchRes.transaction?.id,
            quotaExceeded: rematchRes.quotaExceeded,
            message: rematchRes.transaction
              ? `Auto-Fallback aktif: Agen AI menawarkan kandidat alternatif ${rematchRes.transaction.farmerName} ↔ ${rematchRes.transaction.collectorName}.`
              : 'Auto-Fallback selesai: Tidak ada kandidat alternatif lain di Jawa Barat saat ini.',
          };
        } catch (err) {
          autoRematch = {
            attempted: true,
            message: `Auto-Fallback gagal dijalankan: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }

      const db = loadDatabase();
      const scopedState = buildScopedState(db, user);
      res.json({
        transaction: scopedState.transactions.find((t) => t.id === txId),
        autoRematch,
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  // POST /api/transactions/:id/status — Advance delivery state
  app.post(
    '/api/transactions/:id/status',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const txId = req.params.id;
      const user = req.authUser!;
      const entityId = user.linkedEntityId || user.id;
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
          if (tx.farmerId !== entityId && tx.collectorId !== entityId) {
            throw Object.assign(new Error('Anda tidak memiliki akses ke transaksi ini.'), {
              statusCode: 403,
            });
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
      const scopedState = buildScopedState(db, user);
      res.json({
        transaction: scopedState.transactions.find((t) => t.id === txId),
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  // POST /api/transactions/:id/review — Collector post-delivery quality review
  app.post(
    '/api/transactions/:id/review',
    requireAuth,
    requireRole('collector'),
    async (req: AuthenticatedRequest, res) => {
      const txId = req.params.id;
      const user = req.authUser!;
      const entityId = user.linkedEntityId || user.id;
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
          if (tx.collectorId !== entityId) {
            throw Object.assign(new Error('Anda hanya dapat mengulas transaksi Anda sendiri.'), {
              statusCode: 403,
            });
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
      const scopedState = buildScopedState(db, user);
      res.status(201).json({
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  // =========================================================================
  // PERTAMINA JAWA BARAT FUEL CONFIG + MANUAL FALLBACK
  // =========================================================================
  app.get('/api/fuel/pertamina', requireAuth, (_req, res) => {
    const db = loadDatabase();
    res.json({
      region: 'Jawa Barat',
      catalog: PERTAMINA_WEST_JAVA_PRICES,
      current: db.fuelConfig,
      syncedAt: new Date().toISOString(),
    });
  });

  app.post(
    '/api/fuel/sync-pertamina',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const requestedProduct = (req.body?.product || 'Dexlite') as PertaminaProduct;
      const entry = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === requestedProduct);
      if (!entry) {
        res.status(400).json({ error: 'Produk BBM Pertamina tidak dikenal.' });
        return;
      }

      const now = new Date().toISOString();
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        db.fuelConfig = {
          ...db.fuelConfig,
          fuelType: entry.product,
          pertaminaProduct: entry.product,
          sourceMode: 'pertamina_auto',
          region: 'Jawa Barat',
          pricePerLiterIdr: entry.pricePerLiterIdr,
          lastSyncedAt: now,
          syncStatusMessage: `Acuan otomatis BUMN Pertamina Jawa Barat (${entry.product}: Rp ${entry.pricePerLiterIdr.toLocaleString('id-ID')}/L).`,
          updatedAt: now,
        };
        saveDatabase(db);
      });

      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser!);
      res.json({
        fuelConfig: db.fuelConfig,
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  app.put(
    '/api/admin/fuel-config',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const {
        fuelType,
        pertaminaProduct,
        sourceMode,
        pricePerLiterIdr,
        consumptionKmPerLiter,
        vehicleClass,
      } = req.body ?? {};

      const mode = sourceMode === 'manual_fallback' ? 'manual_fallback' : 'pertamina_auto';
      const product: PertaminaProduct = PERTAMINA_WEST_JAVA_PRICES.some(
        (p) => p.product === pertaminaProduct
      )
        ? pertaminaProduct
        : 'Dexlite';
      const refEntry = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === product)!;

      const resolvedPrice =
        mode === 'pertamina_auto' ? refEntry.pricePerLiterIdr : Number(pricePerLiterIdr);
      const consumption = Number(consumptionKmPerLiter);

      if (!Number.isFinite(resolvedPrice) || resolvedPrice < 3000 || resolvedPrice > 50000) {
        res.status(400).json({ error: 'Harga BBM per liter harus antara Rp 3.000 – Rp 50.000.' });
        return;
      }
      if (!Number.isFinite(consumption) || consumption < 2 || consumption > 30) {
        res.status(400).json({ error: 'Konsumsi BBM kendaraan harus antara 2 – 30 km/liter.' });
        return;
      }

      const now = new Date().toISOString();
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        db.fuelConfig = {
          fuelType:
            typeof fuelType === 'string' && fuelType.trim() ? fuelType.trim() : refEntry.product,
          pertaminaProduct: product,
          sourceMode: mode,
          region: 'Jawa Barat',
          pricePerLiterIdr: Math.round(resolvedPrice),
          consumptionKmPerLiter: Math.round(consumption * 10) / 10,
          vehicleClass:
            typeof vehicleClass === 'string' && vehicleClass.trim()
              ? vehicleClass.trim()
              : db.fuelConfig.vehicleClass,
          lastSyncedAt: mode === 'pertamina_auto' ? now : db.fuelConfig.lastSyncedAt,
          syncStatusMessage:
            mode === 'pertamina_auto'
              ? `Acuan otomatis BUMN Pertamina Jawa Barat (${product}: Rp ${refEntry.pricePerLiterIdr.toLocaleString('id-ID')}/L).`
              : `Mode fallback manual aktif (Rp ${Math.round(resolvedPrice).toLocaleString('id-ID')}/L).`,
          updatedAt: now,
        };
        saveDatabase(db);
      });

      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser!);
      res.json({
        fuelConfig: db.fuelConfig,
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  // =========================================================================
  // CHAT AI KEUANGAN & HARGA + TELEGRAM LINKING / SIMULATOR
  // =========================================================================
  app.get(
    '/api/chat/state',
    requireAuth,
    requireRole('farmer', 'collector'),
    (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const ownerId = user.linkedEntityId || user.id;
      const db = loadDatabase();
      const currentMonth = new Date().toISOString().slice(0, 7);

      const messages = db.chatMessages.filter((m) => m.ownerId === ownerId);
      const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
      const monthlySummary = summarizeMonthlyCashflow(cashflowEntries, currentMonth);
      const marketSummaries = computeCommodityMarketSummaries(db.offers, db.demands).filter(
        (m) => m.offerCount > 0 || m.demandCount > 0
      );
      const priceComparisons =
        user.role === 'collector'
          ? buildCollectorPriceComparisons(ownerId, db.offers, db.transactions)
          : [];

      let telegramLink = db.telegramLinks.find((l) => l.ownerId === ownerId);
      if (!telegramLink) {
        const chatRole = user.role as 'farmer' | 'collector';
        telegramLink = {
          ownerId,
          ownerRole: chatRole,
          ownerName: user.displayName,
          linkCode: generateTelegramLinkCode(chatRole),
          linked: false,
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
        telegramStatus,
      });
    }
  );

  app.post(
    '/api/chat/message',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const text = String(req.body?.text || '').trim();
      if (!text) {
        res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
        return;
      }

      try {
        const turn = await processAssistantMessage({
          user: req.authUser!,
          text,
          source: 'web',
        });

        const ownerId = req.authUser!.linkedEntityId || req.authUser!.id;
        const db = loadDatabase();
        const currentMonth = new Date().toISOString().slice(0, 7);
        const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);

        res.json({
          ...turn,
          messages: db.chatMessages.filter((m) => m.ownerId === ownerId),
          cashflowEntries,
          monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth),
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memproses pesan AI.' });
      }
    }
  );

  app.delete(
    '/api/chat/cashflow/:id',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const entryId = req.params.id;
      const ownerId = req.authUser!.linkedEntityId || req.authUser!.id;

      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const idx = db.cashflowEntries.findIndex((c) => c.id === entryId && c.ownerId === ownerId);
        if (idx !== -1) {
          db.cashflowEntries.splice(idx, 1);
          saveDatabase(db);
        }
      });

      const db = loadDatabase();
      const currentMonth = new Date().toISOString().slice(0, 7);
      const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
      res.json({
        cashflowEntries,
        monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth),
      });
    }
  );

  app.post(
    '/api/telegram/regenerate-code',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const ownerId = user.linkedEntityId || user.id;

      const updatedLink = await dbLock.runExclusive(() => {
        const db = loadDatabase();
        let link = db.telegramLinks.find((l) => l.ownerId === ownerId);
        if (!link) {
          link = {
            ownerId,
            ownerRole: user.role as 'farmer' | 'collector',
            ownerName: user.displayName,
            linkCode: generateTelegramLinkCode(user.role as 'farmer' | 'collector'),
            linked: false,
          };
          db.telegramLinks.push(link);
        } else {
          link.linkCode = generateTelegramLinkCode(user.role as 'farmer' | 'collector');
          link.linked = false;
          link.telegramChatId = undefined;
          link.telegramUsername = undefined;
          link.linkedAt = undefined;
        }
        saveDatabase(db);
        return { ...link };
      });

      res.json({ telegramLink: updatedLink });
    }
  );

  app.post(
    '/api/telegram/simulate',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      const user = req.authUser!;
      const ownerId = user.linkedEntityId || user.id;
      const text = String(req.body?.text || '').trim();
      if (!text) {
        res.status(400).json({ error: 'Isi pesan Telegram tidak boleh kosong.' });
        return;
      }

      // Auto-link simulated Telegram session on first test
      await dbLock.runExclusive(() => {
        const db = loadDatabase();
        let link = db.telegramLinks.find((l) => l.ownerId === ownerId);
        if (!link) {
          link = {
            ownerId,
            ownerRole: user.role as 'farmer' | 'collector',
            ownerName: user.displayName,
            linkCode: generateTelegramLinkCode(user.role as 'farmer' | 'collector'),
            linked: true,
            telegramChatId: `sim-${ownerId}`,
            telegramUsername: user.role === 'farmer' ? 'petani_jabar_demo' : 'pengepul_bdg_demo',
            linkedAt: new Date().toISOString(),
          };
          db.telegramLinks.push(link);
          saveDatabase(db);
        } else if (!link.linked) {
          link.linked = true;
          link.telegramChatId = `sim-${ownerId}`;
          link.telegramUsername = user.role === 'farmer' ? 'petani_jabar_demo' : 'pengepul_bdg_demo';
          link.linkedAt = new Date().toISOString();
          saveDatabase(db);
        }
      });

      try {
        const turn = await processAssistantMessage({
          user,
          text,
          source: 'telegram',
        });

        const db = loadDatabase();
        const currentMonth = new Date().toISOString().slice(0, 7);
        const cashflowEntries = db.cashflowEntries.filter((c) => c.ownerId === ownerId);
        const telegramLink = db.telegramLinks.find((l) => l.ownerId === ownerId);

        res.json({
          ...turn,
          telegramLink,
          messages: db.chatMessages.filter((m) => m.ownerId === ownerId),
          cashflowEntries,
          monthlySummary: summarizeMonthlyCashflow(cashflowEntries, currentMonth),
        });
      } catch (err) {
        res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memproses simulasi Telegram.' });
      }
    }
  );

  // GET /api/telegram/status — Inspect live bot transport mode (simulation | polling | webhook)
  app.get('/api/telegram/status', requireAuth, (_req, res) => {
    res.json(getTelegramTransportStatus());
  });

  // POST /api/telegram/setup-webhook — Register webhook automatically using APP_URL or validated custom HTTPS URL
  app.post(
    '/api/telegram/setup-webhook',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req, res) => {
      const customUrl = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : undefined;
      const result = await setupTelegramWebhook(customUrl || undefined);
      if (!result.ok) {
        res.status(400).json({
          ok: false,
          error: result.error || 'Gagal mendaftarkan webhook Telegram.',
          telegramStatus: result.status,
        });
        return;
      }
      res.json({
        ok: true,
        description: result.description,
        telegramStatus: result.status,
      });
    }
  );

  // POST /api/telegram/start-polling — Switch to Long Polling (getUpdates) fallback for local/preview
  app.post(
    '/api/telegram/start-polling',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req, res) => {
      const deleteExistingWebhook = Boolean(req.body?.deleteExistingWebhook);
      const result = await startTelegramPolling({ deleteExistingWebhook });
      if (!result.ok) {
        res.status(400).json({
          ok: false,
          error: result.error || 'Gagal mengaktifkan Long Polling Telegram.',
          telegramStatus: result.status,
        });
        return;
      }
      res.json({
        ok: true,
        telegramStatus: result.status,
      });
    }
  );

  // POST /api/routes/preview — Server-side Routes API proxy
  app.post('/api/routes/preview', requireAuth, async (req, res) => {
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

  // POST /api/admin/reset-demo — Reset demo database (non-read-only demo roles)
  app.post(
    '/api/admin/reset-demo',
    requireAuth,
    requireRole('farmer', 'collector'),
    async (req: AuthenticatedRequest, res) => {
      await dbLock.runExclusive(() => {
        const seed = createSeedDatabaseState();
        saveDatabase(seed);
      });
      const db = loadDatabase();
      const scopedState = buildScopedState(db, req.authUser!);
      res.json({
        state: scopedState,
        kpis: getScopedKpis(scopedState),
      });
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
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
    void initializeTelegramTransport();
  });
}

startServer().catch((err) => {
  console.error('Failed to start TaniTera server:', err);
  process.exit(1);
});
