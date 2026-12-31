import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  AgentAuditLog,
  AgentToolCallLog,
  CommodityType,
  RouteFuelResult,
  Transaction,
} from '../src/domain/types.ts';
import {
  buildDualRateCards,
  computeNegotiatedDealPricePerKg,
  isGradeCompatible,
} from '../src/domain/matchmaking.ts';
import { dbLock, loadDatabase, saveDatabase } from './store.ts';
import { computeRoadRouteAndFuel } from './routesService.ts';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|500|429|UNAVAILABLE|high demand|overloaded|temporarily|rate limit|ECONNRESET|ETIMEDOUT|TIMEOUT/i.test(
    msg
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY belum tersedia di server. Silakan periksa panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function createInteractionWithRetry(
  ai: GoogleGenAI,
  params: {
    model: string;
    input: Parameters<typeof ai.interactions.create>[0]['input'];
    previous_interaction_id?: string;
    system_instruction: string;
    tools: typeof AGENT_TOOLS;
  },
  maxAttempts = 2,
  timeoutMs = 12000
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const apiPromise =
        params.model === 'gemini-4-hydrogen'
          ? ai.interactions.create({
              model: params.model,
              input: params.input,
              ...(params.previous_interaction_id
                ? { previous_interaction_id: params.previous_interaction_id }
                : {}),
              system_instruction: params.system_instruction,
              tools: params.tools,
              generation_config: { thinking_level: 'low' },
            })
          : ai.interactions.create({
              model: params.model,
              input: params.input,
              ...(params.previous_interaction_id
                ? { previous_interaction_id: params.previous_interaction_id }
                : {}),
              system_instruction: params.system_instruction,
              tools: params.tools,
            });

      return await Promise.race([
        apiPromise,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`TIMEOUT ${timeoutMs}ms on ${params.model}`)), timeoutMs)
        ),
      ]);
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || attempt === maxAttempts) {
        throw err;
      }
      await sleep(600 * attempt);
    }
  }
  throw lastError;
}

const AGENT_TOOLS = [
  {
    type: 'function' as const,
    name: 'get_active_offers',
    description:
      'Mengambil daftar penawaran stok petani yang berstatus ACTIVE untuk jenis komoditas tertentu.',
    parameters: {
      type: 'object',
      properties: {
        commodity_type: {
          type: 'string',
          description: 'Jenis komoditas, misal: Cabai Merah, Bawang Merah, Jagung.',
        },
      },
      required: ['commodity_type'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_active_demands',
    description:
      'Mengambil daftar permintaan pengepul yang berstatus ACTIVE untuk jenis komoditas tertentu.',
    parameters: {
      type: 'object',
      properties: {
        commodity_type: {
          type: 'string',
          description: 'Jenis komoditas yang dicari pengepul.',
        },
      },
      required: ['commodity_type'],
    },
  },
  {
    type: 'function' as const,
    name: 'calculate_route_and_fuel',
    description:
      'Menghitung jarak rute jalan raya truk/pikap pulang-pergi (d_PP) dari lokasi lahan petani ke gudang pengepul, biaya BBM total (C_BBM), serta pembagian biaya BBM 50:50 (C_Petani dan C_Pengepul) dalam Rupiah.',
    parameters: {
      type: 'object',
      properties: {
        origin_lat: { type: 'number', description: 'Latitude lokasi lahan petani' },
        origin_lng: { type: 'number', description: 'Longitude lokasi lahan petani' },
        origin_label: { type: 'string', description: 'Label nama lokasi lahan petani' },
        dest_lat: { type: 'number', description: 'Latitude lokasi gudang pengepul' },
        dest_lng: { type: 'number', description: 'Longitude lokasi gudang pengepul' },
        dest_label: { type: 'string', description: 'Label nama lokasi gudang pengepul' },
      },
      required: ['origin_lat', 'origin_lng', 'origin_label', 'dest_lat', 'dest_lng', 'dest_label'],
    },
  },
  {
    type: 'function' as const,
    name: 'get_farmer_quality_history',
    description:
      'Mengambil daftar rating historis dan catatan ulasan kualitas hasil panen petani dari transaksi-transaksi terdahulu.',
    parameters: {
      type: 'object',
      properties: {
        farmer_id: { type: 'string', description: 'ID unik petani' },
      },
      required: ['farmer_id'],
    },
  },
  {
    type: 'function' as const,
    name: 'generate_rate_cards',
    description:
      'Menyusun dan menerbitkan Dual Rate Card terpisah untuk Petani dan Pengepul lalu menyimpan kandidat pasangan optimal dengan status PENDING_APPROVAL.',
    parameters: {
      type: 'object',
      properties: {
        offer_id: { type: 'string', description: 'ID penawaran petani terpilih' },
        demand_id: { type: 'string', description: 'ID permintaan pengepul terpilih' },
        volume_kg: {
          type: 'number',
          description: 'Volume transaksi dalam kg (tidak melebihi sisa stok petani maupun kebutuhan pengepul)',
        },
        deal_price_per_kg: {
          type: 'number',
          description: 'Harga deal per kg dalam IDR (antara harga jual harapan petani dan harga beli maksimal pengepul)',
        },
        farmer_reasoning_summary: {
          type: 'string',
          description:
            'Penjelasan singkat & jelas dalam Bahasa Indonesia kepada petani mengapa pengepul ini dipilih, lengkap dengan angka komparasi pendapatan bersih & jarak BBM.',
        },
        collector_reputation_summary: {
          type: 'string',
          description:
            'Ringkasan klaim grade saat ini beserta rangkuman riwayat ulasan kualitas petani dalam Bahasa Indonesia untuk pengepul.',
        },
      },
      required: [
        'offer_id',
        'demand_id',
        'volume_kg',
        'deal_price_per_kg',
        'farmer_reasoning_summary',
        'collector_reputation_summary',
      ],
    },
  },
];

const SYSTEM_INSTRUCTION = `Anda adalah Agen AI Broker Agrikultur Otonom pada platform TaniTera khusus wilayah Provinsi Jawa Barat.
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

export interface AgentMatchResponse {
  auditLog: AgentAuditLog;
  transaction: Transaction | null;
  quotaExceeded: boolean;
}

export async function runAiMatchmakingAgent(
  commodity: CommodityType,
  triggerType: 'manual' | 'auto_fallback_rematch' = 'manual',
  triggeredByTransactionId?: string
): Promise<AgentMatchResponse> {
  const startedAt = Date.now();
  const auditId = `audit-${crypto.randomUUID().slice(0, 8)}`;
  const toolCalls: AgentToolCallLog[] = [];
  const matchBox: { transaction: Transaction | null } = { transaction: null };
  let routeQuotaExceeded = false;
  const computedRoutesByPair: Record<string, RouteFuelResult> = {};

  const dbSnapshot = loadDatabase();
  const fuelConfig = dbSnapshot.fuelConfig;

  const ai = getGeminiClient();

  const rejectedSummary =
    dbSnapshot.rejectedPairs.length > 0
      ? `Pasangan yang SUDAH DITOLAK dan TIDAK BOLEH dipilih lagi: ${JSON.stringify(
          dbSnapshot.rejectedPairs.map((p) => ({ offer_id: p.offerId, demand_id: p.demandId }))
        )}.`
      : 'Belum ada pasangan yang ditolak.';

  const pendingPairs = dbSnapshot.transactions
    .filter((t) => t.status === 'PENDING_APPROVAL')
    .map((t) => ({ offer_id: t.offerId, demand_id: t.demandId }));

  const pendingSummary =
    pendingPairs.length > 0
      ? `Pasangan yang SEDANG MENUNGGU PERSETUJUAN (jangan diduplikasi): ${JSON.stringify(pendingPairs)}.`
      : '';

  const userPrompt =
    triggerType === 'auto_fallback_rematch'
      ? `Jalankan Auto-Fallback Re-matching untuk komoditas "${commodity}" karena kandidat sebelumnya ditolak. Cari kandidat alternatif terbaik berikutnya. ${rejectedSummary} ${pendingSummary}`
      : `Jalankan matchmaking optimal untuk komoditas "${commodity}". ${rejectedSummary} ${pendingSummary}`;

  let stepCounter = 0;
  let finalReasoningText = '';
  let activeModel = PRIMARY_MODEL;
  let interaction;

  try {
    interaction = await createInteractionWithRetry(
      ai,
      {
        model: PRIMARY_MODEL,
        input: userPrompt,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: AGENT_TOOLS,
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
        tools: AGENT_TOOLS,
      },
      2
    );
  }

  // Agentic tool-calling loop (bounded to 8 turns to strictly satisfy < 15s NFR)
  for (let turn = 0; turn < 8; turn++) {
    const functionCalls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      finalReasoningText = interaction.output_text?.trim() || '';
      break;
    }

    const resultSteps = await Promise.all(
      functionCalls.map(async (call) => {
        const t0 = Date.now();
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        let output: unknown;
        let resultSummary = '';

        try {
          const currentDb = loadDatabase();

          if (call.name === 'get_active_offers') {
            const targetCommodity = String(args.commodity_type || commodity);
            const activeOffers = currentDb.offers.filter(
              (o) =>
                o.commodity.toLowerCase() === targetCommodity.toLowerCase() &&
                o.status === 'ACTIVE' &&
                o.remainingStockKg > 0
            );
            output = activeOffers.map((o) => ({
              offer_id: o.id,
              farmer_id: o.farmerId,
              farmer_name: o.farmerName,
              commodity: o.commodity,
              remaining_stock_kg: o.remainingStockKg,
              expected_price_per_kg: o.expectedPricePerKg,
              grade: o.grade,
              location: o.location,
            }));
            resultSummary = `Ditemukan ${activeOffers.length} penawaran aktif untuk ${targetCommodity}.`;
          } else if (call.name === 'get_active_demands') {
            const targetCommodity = String(args.commodity_type || commodity);
            const activeDemands = currentDb.demands.filter(
              (d) =>
                d.commodity.toLowerCase() === targetCommodity.toLowerCase() &&
                d.status === 'ACTIVE' &&
                d.remainingNeededKg > 0
            );
            output = activeDemands.map((d) => ({
              demand_id: d.id,
              collector_id: d.collectorId,
              collector_name: d.collectorName,
              commodity: d.commodity,
              remaining_needed_kg: d.remainingNeededKg,
              max_price_per_kg: d.maxPricePerKg,
              min_grade: d.minGrade,
              location: d.location,
            }));
            resultSummary = `Ditemukan ${activeDemands.length} permintaan aktif untuk ${targetCommodity}.`;
          } else if (call.name === 'calculate_route_and_fuel') {
            const origin = {
              lat: Number(args.origin_lat),
              lng: Number(args.origin_lng),
              label: String(args.origin_label || 'Lahan Petani'),
            };
            const dest = {
              lat: Number(args.dest_lat),
              lng: Number(args.dest_lng),
              label: String(args.dest_label || 'Gudang Pengepul'),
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
              route_source: routeRes.result.routeSource,
            };
            resultSummary = `Rute ${origin.label} → ${dest.label}: ${routeRes.result.oneWayDistanceKm} km (${routeRes.result.roundTripDistanceKm} km PP), BBM total Rp ${routeRes.result.totalFuelCostIdr.toLocaleString('id-ID')} (50:50 = Rp ${routeRes.result.farmerFuelShareIdr.toLocaleString('id-ID')}/pihak).`;
          } else if (call.name === 'get_farmer_quality_history') {
            const farmerId = String(args.farmer_id || '');
            const farmerReviews = currentDb.reviews.filter((r) => r.farmerId === farmerId);
            const avgRating =
              farmerReviews.length > 0
                ? Math.round(
                    (farmerReviews.reduce((s, r) => s + r.rating, 0) / farmerReviews.length) * 10
                  ) / 10
                : null;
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
                created_at: r.createdAt,
              })),
            };
            resultSummary =
              farmerReviews.length > 0
                ? `Petani ${farmerId}: rata-rata rating ${avgRating}/5 dari ${farmerReviews.length} ulasan historis.`
                : `Petani ${farmerId}: belum memiliki ulasan kualitas historis.`;
          } else if (call.name === 'generate_rate_cards') {
            const offerId = String(args.offer_id || '');
            const demandId = String(args.demand_id || '');
            const farmerReasoningSummary = String(args.farmer_reasoning_summary || '');
            const collectorReputationSummary = String(args.collector_reputation_summary || '');

            const txResult = await dbLock.runExclusive(async () => {
              const db = loadDatabase();
              const offer = db.offers.find((o) => o.id === offerId && o.status === 'ACTIVE');
              const demand = db.demands.find((d) => d.id === demandId && d.status === 'ACTIVE');

              if (!offer || !demand) {
                return { error: 'Penawaran atau permintaan sudah tidak aktif.' };
              }
              if (offer.commodity !== demand.commodity) {
                return { error: 'Komoditas penawaran dan permintaan tidak cocok.' };
              }
              if (!isGradeCompatible(offer.grade, demand.minGrade)) {
                return { error: `Grade ${offer.grade} tidak memenuhi syarat minimal ${demand.minGrade}.` };
              }
              const isRejected = db.rejectedPairs.some(
                (p) => p.offerId === offer.id && p.demandId === demand.id
              );
              if (isRejected) {
                return { error: 'Pasangan ini sudah pernah ditolak sebelumnya.' };
              }
              const isDuplicatePending = db.transactions.some(
                (t) =>
                  t.offerId === offer.id &&
                  t.demandId === demand.id &&
                  t.status === 'PENDING_APPROVAL'
              );
              if (isDuplicatePending) {
                return { error: 'Pasangan ini sudah memiliki Rate Card berstatus PENDING_APPROVAL.' };
              }

              const maxAllowedVol = Math.min(offer.remainingStockKg, demand.remainingNeededKg);
              const requestedVol = Number(args.volume_kg) || maxAllowedVol;
              const volumeKg = Math.max(1, Math.min(maxAllowedVol, Math.round(requestedVol)));

              const recommendedPrice = computeNegotiatedDealPricePerKg(
                offer.expectedPricePerKg,
                demand.maxPricePerKg
              );
              if (recommendedPrice === null) {
                return { error: 'Harga beli maksimal pengepul di bawah harga harapan petani.' };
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
                farmerReasoningSummary:
                  farmerReasoningSummary ||
                  `Pengepul ${demand.collectorName} terpilih karena menghasilkan harga bersih tertinggi sebesar Rp ${(
                    volumeKg * dealPricePerKg -
                    routeFuel.farmerFuelShareIdr
                  ).toLocaleString('id-ID')}.`,
                collectorReputationSummary,
              });

              const priorAttemptsForCommodity = db.transactions.filter(
                (t) =>
                  t.commodity === offer.commodity &&
                  (t.offerId === offer.id || t.demandId === demand.id) &&
                  t.status === 'REJECTED'
              ).length;

              const now = new Date().toISOString();
              const newTx: Transaction = {
                id: `tx-${crypto.randomUUID().slice(0, 8)}`,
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
                status: 'PENDING_APPROVAL',
                farmerApproved: false,
                collectorApproved: false,
                attemptNumber: priorAttemptsForCommodity + 1,
                auditLogId: auditId,
                createdAt: now,
                updatedAt: now,
              };

              db.transactions.unshift(newTx);
              saveDatabase(db);
              return { transaction: newTx };
            });

            if ('error' in txResult) {
              output = { status: 'error', message: txResult.error };
              resultSummary = `Gagal menerbitkan Rate Card: ${txResult.error}`;
            } else {
              matchBox.transaction = txResult.transaction;
              output = {
                status: 'PENDING_APPROVAL',
                transaction_id: txResult.transaction.id,
                farmer_rate_card: txResult.transaction.farmerRateCard,
                collector_rate_card: txResult.transaction.collectorRateCard,
              };
              resultSummary = `Dual Rate Card ${txResult.transaction.id} diterbitkan (${txResult.transaction.farmerName} ↔ ${txResult.transaction.collectorName}, ${txResult.transaction.volumeKg} kg @ Rp ${txResult.transaction.dealPricePerKg.toLocaleString('id-ID')}/kg).`;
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
          toolName: call.name as AgentToolCallLog['toolName'],
          arguments: args,
          resultSummary,
          durationMs: Date.now() - t0,
        });

        return {
          type: 'function_result' as const,
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(output),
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
          tools: AGENT_TOOLS,
        },
        3
      );
    } catch (err) {
      if (activeModel === PRIMARY_MODEL && isTransientGeminiError(err)) {
        activeModel = FALLBACK_MODEL;
        const collectedSummary = toolCalls
          .map((t) => `${t.toolName}: ${t.resultSummary}`)
          .join('\n');
        interaction = await createInteractionWithRetry(
          ai,
          {
            model: FALLBACK_MODEL,
            input: `${userPrompt}\n\nRingkasan hasil tool sejauh ini:\n${collectedSummary}\n\nLanjutkan proses dengan memanggil tool yang tersisa (termasuk generate_rate_cards jika belum dipanggil) lalu berikan kesimpulan singkat.`,
            system_instruction: SYSTEM_INSTRUCTION,
            tools: AGENT_TOOLS,
          },
          2
        );
      } else {
        throw err;
      }
    }
  }

  const createdTransaction = matchBox.transaction;
  const rawReasoning =
    finalReasoningText ||
    interaction.output_text?.trim() ||
    (createdTransaction
      ? createdTransaction.farmerRateCard.aiReasoningSummary
      : `Tidak ditemukan pasangan kandidat baru yang memenuhi kriteria harga, stok, dan grade untuk ${commodity}.`);
  finalReasoningText = rawReasoning.replace(/\*\*/g, '').replace(/`/g, '');

  const auditLog: AgentAuditLog = {
    id: auditId,
    commodity,
    triggerType,
    triggeredByTransactionId,
    modelUsed: activeModel,
    elapsedMs: Date.now() - startedAt,
    fuelConfigSnapshot: fuelConfig,
    toolCalls,
    reasoningTrace: finalReasoningText,
    selectedMatch: createdTransaction
      ? {
          offerId: createdTransaction.offerId,
          demandId: createdTransaction.demandId,
          transactionId: createdTransaction.id,
          farmerNetTotalIdr: createdTransaction.farmerRateCard.netTotalReceivedIdr,
          collectorLandedCostIdr: createdTransaction.collectorRateCard.landedCostTotalIdr,
        }
      : undefined,
    outcome: createdTransaction ? 'matched' : 'no_viable_match',
    createdAt: new Date().toISOString(),
  };

  await dbLock.runExclusive(() => {
    const db = loadDatabase();
    db.auditLogs.unshift(auditLog);
    saveDatabase(db);
  });

  return {
    auditLog,
    transaction: createdTransaction,
    quotaExceeded: routeQuotaExceeded,
  };
}
