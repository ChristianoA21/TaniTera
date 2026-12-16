import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  RefreshCw,
  Star,
  Truck,
  XCircle,
} from 'lucide-react';
import { QualityReview, Transaction, TransactionStatus } from '../domain/types';
import { formatIDR, formatNumber, validateQualityReviewInput } from '../domain/matchmaking';

const STATUS_LABELS: Record<TransactionStatus, string> = {
  ACTIVE: 'Aktif',
  MATCHING_IN_PROGRESS: 'Pencocokan AI',
  PENDING_APPROVAL: 'Menunggu Persetujuan (HITL)',
  REJECTED: 'Ditolak (Auto-Fallback)',
  DEAL: 'Deal Terkunci',
  IN_TRANSIT: 'Dalam Pengiriman',
  DELIVERED: 'Tiba di Gudang (Wajib Review)',
  COMPLETED_REVIEWED: 'Selesai & Diulas',
};

const STATUS_TEXT_CLASS: Record<TransactionStatus, string> = {
  ACTIVE: 'text-slate-600',
  MATCHING_IN_PROGRESS: 'text-sky-700',
  PENDING_APPROVAL: 'text-amber-700',
  REJECTED: 'text-red-700',
  DEAL: 'text-emerald-700',
  IN_TRANSIT: 'text-sky-700',
  DELIVERED: 'text-amber-700',
  COMPLETED_REVIEWED: 'text-emerald-800',
};

const LIFECYCLE_STEPS: Array<{ key: TransactionStatus; label: string }> = [
  { key: 'PENDING_APPROVAL', label: 'Rate Card HITL' },
  { key: 'DEAL', label: 'Deal & Kunci Stok' },
  { key: 'IN_TRANSIT', label: 'Pengiriman' },
  { key: 'DELIVERED', label: 'Tiba di Gudang' },
  { key: 'COMPLETED_REVIEWED', label: 'Ulasan Kualitas' },
];

function stepIndex(status: TransactionStatus): number {
  const idx = LIFECYCLE_STEPS.findIndex((s) => s.key === status);
  return idx === -1 ? 0 : idx;
}

interface DualRateCardViewProps {
  transactions: Transaction[];
  reviews: QualityReview[];
  viewMode: 'both' | 'farmer' | 'collector';
  busyTxId: string | null;
  onDecision: (txId: string, actor: 'farmer' | 'collector', decision: 'approve' | 'reject') => Promise<void>;
  onAdvanceStatus: (txId: string, status: 'IN_TRANSIT' | 'DELIVERED') => Promise<void>;
  onSubmitReview: (
    txId: string,
    payload: {
      rating: number;
      freshnessNote: string;
      gradeComplianceNote: string;
      weightShrinkagePercent: number;
      conditionNotes: string;
    }
  ) => Promise<void>;
  onSelectForMap?: (tx: Transaction) => void;
}

interface ReviewDraft {
  rating: number;
  freshnessNote: string;
  gradeComplianceNote: string;
  weightShrinkagePercent: string;
  conditionNotes: string;
}

export function DualRateCardView({
  transactions,
  reviews,
  viewMode,
  busyTxId,
  onDecision,
  onAdvanceStatus,
  onSubmitReview,
  onSelectForMap,
}: DualRateCardViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active_deal' | 'done'>('all');
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, ReviewDraft>>({});
  const [reviewErrors, setReviewErrors] = useState<Record<string, Record<string, string>>>({});

  const filtered = transactions.filter((tx) => {
    if (statusFilter === 'pending') return tx.status === 'PENDING_APPROVAL';
    if (statusFilter === 'active_deal') {
      return tx.status === 'DEAL' || tx.status === 'IN_TRANSIT' || tx.status === 'DELIVERED';
    }
    if (statusFilter === 'done') {
      return tx.status === 'COMPLETED_REVIEWED' || tx.status === 'REJECTED';
    }
    return true;
  });

  function getDraft(txId: string): ReviewDraft {
    return (
      reviewDrafts[txId] || {
        rating: 5,
        freshnessNote: 'Segar dan kadar air sesuai standar',
        gradeComplianceNote: 'Sesuai klaim grade panen',
        weightShrinkagePercent: '1.2',
        conditionNotes: '',
      }
    );
  }

  function updateDraft(txId: string, patch: Partial<ReviewDraft>) {
    setReviewDrafts((prev) => ({
      ...prev,
      [txId]: { ...getDraft(txId), ...patch },
    }));
  }

  async function handleReviewSubmit(txId: string) {
    const draft = getDraft(txId);
    const payload = {
      rating: Number(draft.rating),
      freshnessNote: draft.freshnessNote,
      gradeComplianceNote: draft.gradeComplianceNote,
      weightShrinkagePercent: Number(draft.weightShrinkagePercent),
      conditionNotes: draft.conditionNotes,
    };
    const check = validateQualityReviewInput(payload);
    if (!check.valid) {
      setReviewErrors((prev) => ({ ...prev, [txId]: check.errors }));
      return;
    }
    setReviewErrors((prev) => ({ ...prev, [txId]: {} }));
    await onSubmitReview(txId, payload);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900">
            {viewMode === 'farmer'
              ? 'Rate Card Penawaran Petani & Persetujuan'
              : viewMode === 'collector'
                ? 'Rate Card Landed Cost Pengepul & Ulasan Kualitas'
                : 'Dual Rate Card, Persetujuan HITL & Eksekusi Pengiriman'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Pembagian BBM 50:50 transparan; penolakan otomatis memicu pencarian kandidat alternatif.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit shrink-0" role="tablist" aria-label="Filter status transaksi">
          {[
            { id: 'all', label: `Semua (${transactions.length})` },
            {
              id: 'pending',
              label: `Pending (${transactions.filter((t) => t.status === 'PENDING_APPROVAL').length})`,
            },
            {
              id: 'active_deal',
              label: `Berjalan (${transactions.filter((t) => ['DEAL', 'IN_TRANSIT', 'DELIVERED'].includes(t.status)).length})`,
            },
            {
              id: 'done',
              label: `Riwayat (${transactions.filter((t) => ['COMPLETED_REVIEWED', 'REJECTED'].includes(t.status)).length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
          <p className="text-sm font-medium text-slate-800">Belum ada transaksi pada filter ini.</p>
          <p className="text-xs text-slate-500 mt-1">
            Jalankan Agen AI pada Ringkasan Pasar untuk menghasilkan pasangan Dual Rate Card baru.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {filtered.map((tx) => {
            const isBusy = busyTxId === tx.id;
            const currentIdx = stepIndex(tx.status);
            const txReview = tx.reviewId ? reviews.find((r) => r.id === tx.reviewId) : undefined;
            const draft = getDraft(tx.id);
            const errs = reviewErrors[tx.id] || {};

            return (
              <article
                key={tx.id}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                data-testid={`transaction-card-${tx.id}`}
              >
                {/* Header bar */}
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{tx.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>Percobaan #{tx.attemptNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${STATUS_TEXT_CLASS[tx.status]}`}>
                        {STATUS_LABELS[tx.status]}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">
                      {tx.commodity} ({tx.grade}) — {formatNumber(tx.volumeKg, 0)} kg @{' '}
                      <span className="font-mono tabular-nums">{formatIDR(tx.dealPricePerKg)}/kg</span>
                    </h3>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="font-mono tabular-nums">
                      Jarak PP: {tx.routeFuel.roundTripDistanceKm} km (
                      {tx.routeFuel.routeSource === 'google_routes_api' ? 'Google Routes API' : 'Estimasi Rute Darat'})
                    </span>
                    {onSelectForMap && (
                      <button
                        type="button"
                        onClick={() => onSelectForMap(tx)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        Lihat Rute
                      </button>
                    )}
                  </div>
                </div>

                {/* State machine progress bar */}
                {tx.status !== 'REJECTED' && (
                  <div className="px-6 py-3 border-b border-slate-100 bg-white">
                    <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                      {LIFECYCLE_STEPS.map((st, idx) => {
                        const completed = idx < currentIdx || tx.status === 'COMPLETED_REVIEWED';
                        const active = idx === currentIdx && tx.status !== 'COMPLETED_REVIEWED';
                        return (
                          <li
                            key={st.key}
                            className={`flex items-center gap-2 ${
                              completed
                                ? 'text-emerald-700 font-medium'
                                : active
                                  ? 'text-slate-900 font-semibold'
                                  : 'text-slate-400'
                            }`}
                          >
                            <span className="font-mono text-[11px] tabular-nums">0{idx + 1}.</span>
                            <span className="truncate">{st.label}</span>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Dual Rate Cards Grid */}
                <div
                  className={`grid grid-cols-1 ${
                    viewMode === 'both' ? 'lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200' : ''
                  }`}
                >
                  {/* FR-3.1: Rate Card Petani */}
                  {(viewMode === 'both' || viewMode === 'farmer') && (
                    <div className="p-6 flex flex-col justify-between gap-5">
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-xs font-medium text-emerald-800">
                              Rate Card Petani (Produsen)
                            </p>
                            <h4 className="text-base font-semibold text-slate-900 mt-0.5">
                              {tx.farmerName}
                            </h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Tujuan: {tx.farmerRateCard.collectorName} · {tx.farmerRateCard.collectorLocationLabel}
                            </p>
                          </div>
                          <div className="text-right text-xs">
                            <span className={tx.farmerApproved ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                              {tx.farmerApproved ? 'Disetujui Petani' : tx.rejectedBy === 'farmer' ? 'Ditolak Petani' : 'Belum Diputuskan'}
                            </span>
                          </div>
                        </div>

                        <dl className="divide-y divide-slate-100 text-sm">
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">
                              Harga Deal Kotor ({formatNumber(tx.farmerRateCard.volumeKg, 0)} kg × {formatIDR(tx.farmerRateCard.dealPricePerKg)})
                            </dt>
                            <dd className="font-mono font-medium text-slate-900 tabular-nums">
                              {formatIDR(tx.farmerRateCard.grossTotalIdr)}
                            </dd>
                          </div>
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">
                              Potongan 50% Biaya BBM ({tx.farmerRateCard.roundTripDistanceKm} km PP)
                            </dt>
                            <dd className="font-mono font-medium text-red-700 tabular-nums">
                              - {formatIDR(tx.farmerRateCard.fuelDeductionIdr)}
                            </dd>
                          </div>
                          <div className="pt-3 pb-1 flex items-center justify-between">
                            <dt className="font-semibold text-slate-900">Harga Bersih Diterima Petani</dt>
                            <dd className="text-right">
                              <div className="font-mono text-lg font-bold text-emerald-800 tabular-nums">
                                {formatIDR(tx.farmerRateCard.netTotalReceivedIdr)}
                              </div>
                              <div className="font-mono text-xs text-slate-500 tabular-nums">
                                Bersih {formatIDR(tx.farmerRateCard.netPricePerKg)}/kg
                              </div>
                            </dd>
                          </div>
                        </dl>

                        <div className="bg-slate-50 rounded-md p-4">
                          <p className="text-xs font-semibold text-slate-700">Ringkasan Penalaran Agen AI</p>
                          <p className="text-xs text-slate-700 leading-relaxed mt-1">
                            {tx.farmerRateCard.aiReasoningSummary}
                          </p>
                        </div>
                      </div>

                      {tx.status === 'PENDING_APPROVAL' && (
                        <div className="flex flex-wrap items-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={isBusy || tx.farmerApproved}
                            onClick={() => onDecision(tx.id, 'farmer', 'approve')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            {tx.farmerApproved ? 'Petani Sudah Setuju' : 'Setujui (Petani)'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDecision(tx.id, 'farmer', 'reject')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            Tolak & Cari Ulang
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* FR-3.2: Rate Card Pengepul */}
                  {(viewMode === 'both' || viewMode === 'collector') && (
                    <div className="p-6 flex flex-col justify-between gap-5">
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <p className="text-xs font-medium text-amber-800">
                              Rate Card Pengepul (Pembeli)
                            </p>
                            <h4 className="text-base font-semibold text-slate-900 mt-0.5">
                              {tx.collectorName}
                            </h4>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Asal: {tx.collectorRateCard.farmerName} · {tx.collectorRateCard.farmerLocationLabel}
                            </p>
                          </div>
                          <div className="text-right text-xs">
                            <span className={tx.collectorApproved ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                              {tx.collectorApproved ? 'Disetujui Pengepul' : tx.rejectedBy === 'collector' ? 'Ditolak Pengepul' : 'Belum Diputuskan'}
                            </span>
                          </div>
                        </div>

                        <dl className="divide-y divide-slate-100 text-sm">
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">
                              Harga Beli Komoditas ({formatNumber(tx.collectorRateCard.volumeKg, 0)} kg × {formatIDR(tx.collectorRateCard.dealPricePerKg)})
                            </dt>
                            <dd className="font-mono font-medium text-slate-900 tabular-nums">
                              {formatIDR(tx.collectorRateCard.commodityCostIdr)}
                            </dd>
                          </div>
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">
                              Tambahan 50% Biaya BBM ({tx.collectorRateCard.roundTripDistanceKm} km PP)
                            </dt>
                            <dd className="font-mono font-medium text-amber-800 tabular-nums">
                              + {formatIDR(tx.collectorRateCard.fuelAdditionIdr)}
                            </dd>
                          </div>
                          <div className="pt-3 pb-1 flex items-center justify-between">
                            <dt className="font-semibold text-slate-900">Total Biaya Mendarat (Landed Cost)</dt>
                            <dd className="text-right">
                              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                                {formatIDR(tx.collectorRateCard.landedCostTotalIdr)}
                              </div>
                              <div className="font-mono text-xs text-slate-500 tabular-nums">
                                Mendarat {formatIDR(tx.collectorRateCard.landedCostPerKg)}/kg
                              </div>
                            </dd>
                          </div>
                        </dl>

                        <div className="bg-slate-50 rounded-md p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-700">
                              Reputasi & Kualitas Historis Petani
                            </p>
                            <span className="text-xs font-mono text-slate-700 tabular-nums">
                              Klaim {tx.collectorRateCard.claimedGrade} ·{' '}
                              {tx.collectorRateCard.farmerAverageRating !== null
                                ? `Rating ${tx.collectorRateCard.farmerAverageRating}/5 (${tx.collectorRateCard.farmerReviewCount} ulasan)`
                                : 'Belum ada ulasan'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed mt-1">
                            {tx.collectorRateCard.qualityReputationSummary}
                          </p>
                        </div>
                      </div>

                      {tx.status === 'PENDING_APPROVAL' && (
                        <div className="flex flex-wrap items-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={isBusy || tx.collectorApproved}
                            onClick={() => onDecision(tx.id, 'collector', 'approve')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            {tx.collectorApproved ? 'Pengepul Sudah Setuju' : 'Setujui (Pengepul)'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDecision(tx.id, 'collector', 'reject')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <XCircle className="w-4 h-4" aria-hidden="true" />
                            Tolak & Cari Ulang
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Rejection Banner */}
                {tx.status === 'REJECTED' && (
                  <div className="px-6 py-3.5 bg-red-50 border-t border-red-200 text-xs text-red-900 flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>Transaksi Ditolak:</strong> {tx.rejectionReason} Sistem telah memicu Auto-Fallback Re-matching untuk menawarkan kandidat alternatif.
                    </span>
                  </div>
                )}

                {/* FR-5.2 Delivery Schedule & Execution Actions */}
                {tx.deliverySchedule &&
                  (tx.status === 'DEAL' ||
                    tx.status === 'IN_TRANSIT' ||
                    tx.status === 'DELIVERED' ||
                    tx.status === 'COMPLETED_REVIEWED') && (
                    <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                          <Truck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                          <span>Jadwal & Instruksi Pengiriman</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-600">{tx.deliverySchedule.dispatchWindow}</span>
                        </div>
                        <p className="text-xs text-slate-600">
                          Armada: {tx.deliverySchedule.vehicleRecommendation} — {tx.deliverySchedule.instructions}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {tx.status === 'DEAL' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onAdvanceStatus(tx.id, 'IN_TRANSIT')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Truck className="w-4 h-4" aria-hidden="true" />
                            Mulai Pengiriman (In Transit)
                          </button>
                        )}
                        {tx.status === 'IN_TRANSIT' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onAdvanceStatus(tx.id, 'DELIVERED')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-amber-700 rounded-md hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                            Konfirmasi Tiba di Gudang (Delivered)
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                {/* FR-5.3 Mandatory Post-Delivery Quality Review Form */}
                {tx.status === 'DELIVERED' && (
                  <div className="p-6 bg-amber-50/50 border-t border-amber-200 space-y-4">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Wajib Review Kualitas Pasca-Pengiriman ({tx.collectorName})
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Pengepul wajib mengisi ulasan kondisi barang sebelum dapat membuat permintaan baru. Data ini langsung digunakan Agen AI pada transaksi berikutnya.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                      <div>
                        <label
                          htmlFor={`rating-${tx.id}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Rating Kualitas (1–5)
                        </label>
                        <select
                          id={`rating-${tx.id}`}
                          value={draft.rating}
                          onChange={(e) => updateDraft(tx.id, { rating: Number(e.target.value) })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                          <option value={5}>5 — Sangat Baik</option>
                          <option value={4}>4 — Baik</option>
                          <option value={3}>3 — Cukup</option>
                          <option value={2}>2 — Kurang</option>
                          <option value={1}>1 — Buruk</option>
                        </select>
                        {errs.rating && <p className="text-xs text-red-700 mt-1">{errs.rating}</p>}
                      </div>

                      <div>
                        <label
                          htmlFor={`freshness-${tx.id}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Tingkat Kesegaran
                        </label>
                        <input
                          id={`freshness-${tx.id}`}
                          type="text"
                          value={draft.freshnessNote}
                          onChange={(e) => updateDraft(tx.id, { freshnessNote: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {errs.freshnessNote && (
                          <p className="text-xs text-red-700 mt-1">{errs.freshnessNote}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`grade-check-${tx.id}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Kesesuaian Grade
                        </label>
                        <input
                          id={`grade-check-${tx.id}`}
                          type="text"
                          value={draft.gradeComplianceNote}
                          onChange={(e) =>
                            updateDraft(tx.id, { gradeComplianceNote: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {errs.gradeComplianceNote && (
                          <p className="text-xs text-red-700 mt-1">{errs.gradeComplianceNote}</p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`shrinkage-${tx.id}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Susut Bobot (%)
                        </label>
                        <input
                          id={`shrinkage-${tx.id}`}
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={draft.weightShrinkagePercent}
                          onChange={(e) =>
                            updateDraft(tx.id, { weightShrinkagePercent: e.target.value })
                          }
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        {errs.weightShrinkagePercent && (
                          <p className="text-xs text-red-700 mt-1">{errs.weightShrinkagePercent}</p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`notes-${tx.id}`}
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Catatan Kondisi Barang di Gudang
                      </label>
                      <textarea
                        id={`notes-${tx.id}`}
                        rows={2}
                        placeholder="Contoh: Barang datang segar, warna merata, kemasan rapi, susut bobot sesuai toleransi."
                        value={draft.conditionNotes}
                        onChange={(e) => updateDraft(tx.id, { conditionNotes: e.target.value })}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      {errs.conditionNotes && (
                        <p className="text-xs text-red-700 mt-1">{errs.conditionNotes}</p>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReviewSubmit(tx.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Star className="w-4 h-4" aria-hidden="true" />
                        Simpan Ulasan & Selesaikan Transaksi
                      </button>
                    </div>
                  </div>
                )}

                {/* Saved Review Summary */}
                {tx.status === 'COMPLETED_REVIEWED' && txReview && (
                  <div className="px-6 py-3.5 bg-emerald-50/40 border-t border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-emerald-900">
                        Ulasan Tersimpan ({txReview.rating}/5)
                      </span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>Susut {txReview.weightShrinkagePercent}%</span>
                      <span className="mx-2" aria-hidden="true">·</span>
                      <span>{txReview.conditionNotes}</span>
                    </div>
                    <span className="text-slate-500">Masuk ke profil historis petani</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
