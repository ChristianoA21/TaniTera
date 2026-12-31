import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { COMMODITIES } from '../src/domain/types.ts';
import type {
  AuthUser,
  CashflowEntry,
  ChatMessage,
  CommodityType,
} from '../src/domain/types.ts';
import {
  buildCollectorPriceComparisons,
  computeCommodityMarketSummaries,
  parseCashflowFromText,
  summarizeMonthlyCashflow,
} from '../src/domain/finance.ts';
import { dbLock, loadDatabase, saveDatabase } from './store.ts';

const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function cleanReplyText(text: string): string {
  return text.replace(/\*\*/g, '').replace(/`/g, '').trim();
}

const CASHFLOW_TOOL = {
  type: 'function' as const,
  name: 'record_cashflow_entry',
  description:
    'Mencatat transaksi pemasukan atau pengeluaran pengguna (petani atau pengepul) ke buku kas bulanan di database TaniTera.',
  parameters: {
    type: 'object',
    properties: {
      type: {
        type: 'string',
        enum: ['income', 'expense'],
        description: 'income untuk pemasukan/penjualan, expense untuk pengeluaran/pembelian.',
      },
      amount_idr: {
        type: 'number',
        description: 'Nominal uang dalam Rupiah penuh (misal 150rb = 150000, 1.5jt = 1500000).',
      },
      category: {
        type: 'string',
        description:
          'Kategori ringkas: Sarana Produksi, Tenaga Kerja, BBM & Logistik, Kemasan & Gudang, Pembelian Komoditas, Penjualan Panen, atau Operasional.',
      },
      description: {
        type: 'string',
        description: 'Deskripsi singkat transaksi.',
      },
      commodity: {
        type: 'string',
        description: 'Nama komoditas jika ada (Cabai Merah, Bawang Merah, Jagung, Tomat, Kentang, Beras Organik).',
      },
      quantity_kg: {
        type: 'number',
        description: 'Jumlah kilogram jika disebutkan.',
      },
      date: {
        type: 'string',
        description: 'Tanggal transaksi dalam format YYYY-MM-DD (default hari ini).',
      },
    },
    required: ['type', 'amount_idr', 'category', 'description'],
  },
};

export interface ChatTurnResult {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
  recordedEntry: CashflowEntry | null;
}

export async function processAssistantMessage(params: {
  user: AuthUser;
  text: string;
  source: 'web' | 'telegram';
}): Promise<ChatTurnResult> {
  const { user, source } = params;
  const trimmedText = params.text.trim();
  if (!trimmedText) {
    throw new Error('Pesan tidak boleh kosong.');
  }
  if (user.role === 'admin') {
    throw new Error('Akun Admin Master bersifat Read-Only dan tidak memiliki akses Chat AI.');
  }

  const ownerRole = user.role;
  const ownerId = user.linkedEntityId || user.id;
  const todayIso = new Date().toISOString().slice(0, 10);
  const currentMonth = todayIso.slice(0, 7);

  const userMessage: ChatMessage = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    ownerId,
    ownerRole,
    role: 'user',
    content: trimmedText,
    source,
    createdAt: new Date().toISOString(),
  };

  let recordedEntry: CashflowEntry | null = null;
  let assistantReply = '';

  const dbSnapshot = loadDatabase();
  const marketSummaries = computeCommodityMarketSummaries(dbSnapshot.offers, dbSnapshot.demands).filter(
    (m) => m.offerCount > 0 || m.demandCount > 0
  );
  const myCashflows = dbSnapshot.cashflowEntries.filter((c) => c.ownerId === ownerId);
  const monthlySummary = summarizeMonthlyCashflow(myCashflows, currentMonth);
  const myTransactions = dbSnapshot.transactions.filter((t) =>
    ownerRole === 'farmer' ? t.farmerId === ownerId : t.collectorId === ownerId
  );

  const collectorComparisons =
    ownerRole === 'collector'
      ? buildCollectorPriceComparisons(ownerId, dbSnapshot.offers, dbSnapshot.transactions)
      : [];

  const contextSummary = {
    role: ownerRole === 'farmer' ? 'Petani' : 'Pengepul',
    userName: user.displayName,
    region: 'Provinsi Jawa Barat',
    today: todayIso,
    currentMonth,
    fuelConfig: {
      product: dbSnapshot.fuelConfig.pertaminaProduct,
      pricePerLiterIdr: dbSnapshot.fuelConfig.pricePerLiterIdr,
      sourceMode: dbSnapshot.fuelConfig.sourceMode,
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
      counterparty: ownerRole === 'farmer' ? t.collectorName : t.farmerName,
    })),
    ...(ownerRole === 'collector' ? { historicalPriceComparisons: collectorComparisons } : {}),
  };

  const systemInstruction =
    ownerRole === 'farmer'
      ? `Anda adalah Asisten Keuangan & Harga TaniTera khusus PETANI di Provinsi Jawa Barat.
Jawab ringkas, ramah, dan langsung pada angka nyata dalam Bahasa Indonesia tanpa format markdown (** atau \`).
Kemampuan utama Anda:
1. Rekomendasi Harga Jual (Fair Pricing): bantu petani menilai apakah harga jual sudah pas berdasarkan (a) modal tanam/operasional yang disebutkan petani, (b) waktu panen, dan (c) rata-rata harga pasar Jawa Barat per 1 kg dari konteks database. Jelaskan dengan jelas apakah terlalu murah, pas/kompetitif, atau terlalu mahal.
2. Pencatatan Pemasukan & Pengeluaran: jika pesan pengguna menyatakan pembelian, pengeluaran, penjualan, atau pemasukan (misal "Beli pupuk 150rb" atau "Jual cabai 50kg total 1.5jt"), WAJIB panggil tool record_cashflow_entry dengan nominal Rupiah penuh lalu konfirmasikan catatan yang tersimpan beserta total kas bulan ${currentMonth}.
3. Jika pesan hanya pertanyaan harga/analisis/rekap bulanan, jangan panggil tool pencatatan.`
      : `Anda adalah Asisten Keuangan & Harga TaniTera khusus PENGEPUL di Provinsi Jawa Barat.
Jawab ringkas, tajam, dan berbasis angka nyata dalam Bahasa Indonesia tanpa format markdown (** atau \`).
Kemampuan utama Anda:
1. Komparasi Harga Historis: bandingkan harga komoditas saat ini di Jawa Barat terhadap riwayat transaksi sebelumnya milik pengepul ini (tandai jika harga sekarang paling murah dibanding pembelian sebelumnya).
2. Analisis Waktu Pembelian (Buying Timing): rekomendasikan kapan waktu pas membeli berdasarkan rata-rata harga pasar petani Jawa Barat per 1 kg.
3. Pencatatan Pengeluaran Bulanan: jika pesan pengguna menyatakan pembelian, biaya operasional, ongkos BBM, atau pengeluaran lain (misal "Bayar solar 200rb"), WAJIB panggil tool record_cashflow_entry dengan nominal Rupiah penuh lalu konfirmasikan catatan serta total pengeluaran bulan ${currentMonth}.
4. Jika pesan hanya pertanyaan harga/timing/rekap, jangan panggil tool pencatatan.`;

  const ai = getGeminiClient();

  if (ai) {
    try {
      const promptInput = `Sumber pesan: ${source === 'telegram' ? 'Bot Telegram' : 'Chat Web'}\nKonteks data pengguna & pasar Jawa Barat:\n${JSON.stringify(contextSummary)}\n\nPesan pengguna:\n"${trimmedText}"`;

      let interaction = await ai.interactions.create({
        model: PRIMARY_MODEL,
        input: promptInput,
        system_instruction: systemInstruction,
        tools: [CASHFLOW_TOOL],
        store: false,
      });

      const functionCalls = (interaction.steps ?? []).filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> =>
          step.type === 'function_call' && step.name === 'record_cashflow_entry'
      );

      if (functionCalls.length > 0) {
        const call = functionCalls[0];
        const args = (call.arguments ?? {}) as Record<string, unknown>;
        const amountIdr = Math.round(Number(args.amount_idr));
        const type = args.type === 'income' ? 'income' : 'expense';
        const commodityRaw = typeof args.commodity === 'string' ? args.commodity : undefined;
        const matchedCommodity = COMMODITIES.find(
          (c) => c.toLowerCase() === (commodityRaw || '').toLowerCase()
        ) as CommodityType | undefined;

        if (Number.isFinite(amountIdr) && amountIdr >= 500) {
          const entryDate =
            typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date)
              ? args.date
              : todayIso;

          recordedEntry = await dbLock.runExclusive(() => {
            const db = loadDatabase();
            const entry: CashflowEntry = {
              id: `cf-${crypto.randomUUID().slice(0, 8)}`,
              ownerId,
              ownerRole,
              ownerName: user.displayName,
              type,
              amountIdr,
              category: String(args.category || (type === 'income' ? 'Penjualan Panen' : 'Operasional')),
              description: String(args.description || trimmedText).slice(0, 180),
              commodity: matchedCommodity,
              quantityKg:
                Number.isFinite(Number(args.quantity_kg)) && Number(args.quantity_kg) > 0
                  ? Math.round(Number(args.quantity_kg) * 10) / 10
                  : undefined,
              source: source === 'telegram' ? 'telegram' : 'web_chat',
              date: entryDate,
              createdAt: new Date().toISOString(),
            };
            db.cashflowEntries.unshift(entry);
            saveDatabase(db);
            return entry;
          });

          const updatedCashflows = loadDatabase().cashflowEntries.filter((c) => c.ownerId === ownerId);
          const updatedMonthly = summarizeMonthlyCashflow(updatedCashflows, currentMonth);

          // Follow-up confirmation message via Gemini
          try {
            const followup = await ai.interactions.create({
              model: PRIMARY_MODEL,
              input: [
                { type: 'user_input', content: [{ type: 'text', text: promptInput }] },
                ...(interaction.steps ?? []),
                {
                  type: 'function_result',
                  call_id: call.id,
                  name: call.name,
                  result: JSON.stringify({
                    saved: true,
                    entry: recordedEntry,
                    updatedMonthlySummary: updatedMonthly,
                  }),
                },
              ],
              system_instruction: systemInstruction,
              tools: [CASHFLOW_TOOL],
              store: false,
            });
            assistantReply = cleanReplyText(followup.output_text || '');
          } catch {
            // Fallback confirmation if follow-up hits transient error
            assistantReply = `Tercatat via ${source === 'telegram' ? 'Telegram' : 'Chat Web'}: ${
              recordedEntry.type === 'income' ? 'Pemasukan' : 'Pengeluaran'
            } Rp ${recordedEntry.amountIdr.toLocaleString('id-ID')} (${recordedEntry.category}) — ${
              recordedEntry.description
            }. Total pengeluaran bulan ini: Rp ${updatedMonthly.totalExpenseIdr.toLocaleString('id-ID')}.`;
          }
        }
      } else {
        assistantReply = cleanReplyText(interaction.output_text || '');
      }
    } catch {
      // Try fallback model once for non-record queries
      try {
        const fb = await ai.interactions.create({
          model: FALLBACK_MODEL,
          input: `Konteks:\n${JSON.stringify(contextSummary)}\n\nPesan pengguna:\n"${trimmedText}"`,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
        assistantReply = cleanReplyText(fb.output_text || '');
      } catch {
        assistantReply = '';
      }
    }
  }

  // Deterministic safety net for cashflow parsing if Gemini was unavailable or didn't call the tool
  if (!recordedEntry) {
    const parsedIntent = parseCashflowFromText(trimmedText, ownerRole);
    if (parsedIntent) {
      recordedEntry = await dbLock.runExclusive(() => {
        const db = loadDatabase();
        const entry: CashflowEntry = {
          id: `cf-${crypto.randomUUID().slice(0, 8)}`,
          ownerId,
          ownerRole,
          ownerName: user.displayName,
          type: parsedIntent.type,
          amountIdr: parsedIntent.amountIdr,
          category: parsedIntent.category,
          description: parsedIntent.description,
          commodity: parsedIntent.commodity,
          quantityKg: parsedIntent.quantityKg,
          source: source === 'telegram' ? 'telegram' : 'web_chat',
          date: todayIso,
          createdAt: new Date().toISOString(),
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
      assistantReply = `Tercatat via ${source === 'telegram' ? 'Telegram' : 'Chat Web'}: ${
        recordedEntry.type === 'income' ? 'Pemasukan' : 'Pengeluaran'
      } Rp ${recordedEntry.amountIdr.toLocaleString('id-ID')} (${recordedEntry.category}) — ${
        recordedEntry.description
      }. Rekap bulan ${currentMonth}: Pemasukan Rp ${updatedMonthly.totalIncomeIdr.toLocaleString(
        'id-ID'
      )}, Pengeluaran Rp ${updatedMonthly.totalExpenseIdr.toLocaleString('id-ID')}.`;
    } else if (ownerRole === 'collector' && collectorComparisons.length > 0) {
      const top = collectorComparisons[0];
      assistantReply = `Rata-rata harga ${top.commodity} di Jawa Barat saat ini Rp ${top.currentAveragePricePerKg.toLocaleString(
        'id-ID'
      )}/kg (terendah Rp ${top.currentLowestPricePerKg.toLocaleString('id-ID')}/kg). ${top.recommendation}`;
    } else if (marketSummaries.length > 0) {
      const m = marketSummaries[0];
      assistantReply = `Rata-rata harga ${m.commodity} di Jawa Barat saat ini Rp ${m.averageFarmerPricePerKg.toLocaleString(
        'id-ID'
      )}/kg (rentang Rp ${m.minFarmerPricePerKg.toLocaleString('id-ID')} – Rp ${m.maxFarmerPricePerKg.toLocaleString(
        'id-ID'
      )}/kg). Kirimkan modal tanam per kg untuk mendapat rekomendasi harga jual ideal.`;
    } else {
      assistantReply =
        'Pesan diterima. Silakan tanyakan harga pasar Jawa Barat atau kirim catatan seperti "Beli pupuk 150rb".';
    }
  }

  const assistantMessage: ChatMessage = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    ownerId,
    ownerRole,
    role: 'assistant',
    content: assistantReply,
    source,
    createdAt: new Date().toISOString(),
  };

  await dbLock.runExclusive(() => {
    const db = loadDatabase();
    db.chatMessages.push(userMessage, assistantMessage);
    // Keep latest 80 messages per owner to keep file store tidy
    const others = db.chatMessages.filter((m) => m.ownerId !== ownerId);
    const mine = db.chatMessages.filter((m) => m.ownerId === ownerId).slice(-80);
    db.chatMessages = [...others, ...mine];
    saveDatabase(db);
  });

  return { userMessage, assistantMessage, recordedEntry };
}
