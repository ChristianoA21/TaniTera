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
import { QualityReview, Transaction, TransactionStatus, UserRole } from '../domain/types';
import { formatIDR, formatNumber, validateQualityReviewInput } from '../domain/matchmaking';

const STATUS_LABELS: Record<TransactionStatus, string> = {
  ACTIVE: 'Aktif',
  MATCHING_IN_PROGRESS: 'Pencocokan',
  PENDING_APPROVAL: 'Menunggu Setuju',
  REJECTED: 'Ditolak',
  DEAL: 'Disetujui',
  IN_TRANSIT: 'Dikirim',
  DELIVERED: 'Tiba — Perlu Ulasan',
  COMPLETED_REVIEWED: 'Selesai',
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

interface DualRateCardViewProps {
  transactions: Transaction[];
  reviews: QualityReview[];
  viewMode: 'both' | 'farmer' | 'collector';
  currentRole?: UserRole;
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
  currentRole,
  busyTxId,
  onDecision,
  onAdvanceStatus,
  onSubmitReview,
  onSelectForMap,
}: DualRateCardViewProps) {
  const canApproveFarmer = !currentRole || currentRole === 'farmer';
  const canApproveCollector = !currentRole || currentRole === 'collector';
  const canSubmitReview = !currentRole || currentRole === 'collector';
  const canAdvanceDelivery = !currentRole || currentRole !== 'admin';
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
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Transaksi</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Setujui kedua pihak untuk mengunci stok dan menjadwalkan kirim.
          </p>
        </div>

        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit shrink-0"
          role="tablist"
          aria-label="Filter status transaksi"
        >
          {[
            { id: 'all', label: `Semua (${transactions.length})` },
            {
              id: 'pending',
              label: `Perlu Setuju (${transactions.filter((t) => t.status === 'PENDING_APPROVAL').length})`,
            },
            {
              id: 'active_deal',
              label: `Berjalan (${transactions.filter((t) => ['DEAL', 'IN_TRANSIT', 'DELIVERED'].includes(t.status)).length})`,
            },
            {
              id: 'done',
              label: `Selesai (${transactions.filter((t) => ['COMPLETED_REVIEWED', 'REJECTED'].includes(t.status)).length})`,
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
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm font-medium text-slate-800">Belum ada transaksi di kategori ini.</p>
          <p className="text-xs text-slate-500 mt-1">
            Tekan &ldquo;Cocokkan AI&rdquo; di bagian atas untuk membuat rekomendasi baru.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filtered.map((tx) => {
            const isBusy = busyTxId === tx.id;
            const txReview = tx.reviewId ? reviews.find((r) => r.id === tx.reviewId) : undefined;
            const draft = getDraft(tx.id);
            const errs = reviewErrors[tx.id] || {};

            return (
              <article
                key={tx.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                data-testid={`transaction-card-${tx.id}`}
              >
                {/* Header */}
                <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${STATUS_TEXT_CLASS[tx.status]}`}>
                        {STATUS_LABELS[tx.status]}
                      </span>
                      {tx.attemptNumber > 1 && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="text-slate-500">Kandidat alternatif</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {tx.commodity} ({tx.grade}) — {formatNumber(tx.volumeKg, 0)} kg @{' '}
                      <span className="font-mono tabular-nums">{formatIDR(tx.dealPricePerKg)}/kg</span>
                    </h3>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-600">
                    <span className="font-mono tabular-nums">
                      {tx.routeFuel.roundTripDistanceKm} km PP
                    </span>
                    {onSelectForMap && (
                      <button
                        type="button"
                        onClick={() => onSelectForMap(tx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        Peta
                      </button>
                    )}
                  </div>
                </div>

                {/* Dual Rate Cards */}
                <div
                  className={`grid grid-cols-1 ${
                    viewMode === 'both' ? 'lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200' : ''
                  }`}
                >
                  {/* Farmer Side */}
                  {(viewMode === 'both' || viewMode === 'farmer') && (
                    <div className="p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-medium text-emerald-800">Petani</p>
                            <h4 className="text-sm font-semibold text-slate-900 mt-0.5">
                              {tx.farmerName}
                            </h4>
                          </div>
                          <span
                            className={`text-xs font-medium ${
                              tx.farmerApproved
                                ? 'text-emerald-700'
                                : tx.rejectedBy === 'farmer'
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {tx.farmerApproved
                              ? 'Sudah setuju'
                              : tx.rejectedBy === 'farmer'
                                ? 'Menolak'
                                : 'Menunggu'}
                          </span>
                        </div>

                        <dl className="divide-y divide-slate-100 text-xs">
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">Harga Kotor</dt>
                            <dd className="font-mono font-medium text-slate-900 tabular-nums">
                              {formatIDR(tx.farmerRateCard.grossTotalIdr)}
                            </dd>
                          </div>
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">BBM 50%</dt>
                            <dd className="font-mono font-medium text-red-700 tabular-nums">
                              - {formatIDR(tx.farmerRateCard.fuelDeductionIdr)}
                            </dd>
                          </div>
                          <div className="pt-2.5 flex items-center justify-between">
                            <dt className="font-semibold text-slate-900">Diterima Bersih</dt>
                            <dd className="text-right">
                              <div className="font-mono text-base font-bold text-emerald-800 tabular-nums">
                                {formatIDR(tx.farmerRateCard.netTotalReceivedIdr)}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {formatIDR(tx.farmerRateCard.netPricePerKg)}/kg
                              </div>
                            </dd>
                          </div>
                        </dl>

                        <div className="bg-slate-50 rounded-lg p-3">
                          <p className="text-[11px] font-semibold text-slate-600">Alasan Pemilihan</p>
                          <p className="text-xs text-slate-700 leading-relaxed mt-0.5">
                            {tx.farmerRateCard.aiReasoningSummary}
                          </p>
                        </div>
                      </div>

                      {tx.status === 'PENDING_APPROVAL' && canApproveFarmer && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy || tx.farmerApproved}
                            onClick={() => onDecision(tx.id, 'farmer', 'approve')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            {tx.farmerApproved ? 'Sudah Setuju' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDecision(tx.id, 'farmer', 'reject')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Collector Side */}
                  {(viewMode === 'both' || viewMode === 'collector') && (
                    <div className="p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-medium text-amber-800">Pengepul</p>
                            <h4 className="text-sm font-semibold text-slate-900 mt-0.5">
                              {tx.collectorName}
                            </h4>
                          </div>
                          <span
                            className={`text-xs font-medium ${
                              tx.collectorApproved
                                ? 'text-emerald-700'
                                : tx.rejectedBy === 'collector'
                                  ? 'text-red-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {tx.collectorApproved
                              ? 'Sudah setuju'
                              : tx.rejectedBy === 'collector'
                                ? 'Menolak'
                                : 'Menunggu'}
                          </span>
                        </div>

                        <dl className="divide-y divide-slate-100 text-xs">
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">Harga Beli</dt>
                            <dd className="font-mono font-medium text-slate-900 tabular-nums">
                              {formatIDR(tx.collectorRateCard.commodityCostIdr)}
                            </dd>
                          </div>
                          <div className="py-2 flex items-center justify-between">
                            <dt className="text-slate-600">BBM 50%</dt>
                            <dd className="font-mono font-medium text-amber-800 tabular-nums">
                              + {formatIDR(tx.collectorRateCard.fuelAdditionIdr)}
                            </dd>
                          </div>
                          <div className="pt-2.5 flex items-center justify-between">
                            <dt className="font-semibold text-slate-900">Total Biaya Tiba</dt>
                            <dd className="text-right">
                              <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                                {formatIDR(tx.collectorRateCard.landedCostTotalIdr)}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {formatIDR(tx.collectorRateCard.landedCostPerKg)}/kg
                              </div>
                            </dd>
                          </div>
                        </dl>

                        <div className="bg-slate-50 rounded-lg p-3">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <p className="text-[11px] font-semibold text-slate-600">Reputasi Petani</p>
                            <span className="text-[11px] font-mono text-slate-600 tabular-nums">
                              {tx.collectorRateCard.farmerAverageRating !== null
                                ? `${tx.collectorRateCard.farmerAverageRating}/5 (${tx.collectorRateCard.farmerReviewCount} ulasan)`
                                : 'Belum ada ulasan'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 leading-relaxed mt-0.5">
                            {tx.collectorRateCard.qualityReputationSummary}
                          </p>
                        </div>
                      </div>

                      {tx.status === 'PENDING_APPROVAL' && canApproveCollector && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy || tx.collectorApproved}
                            onClick={() => onDecision(tx.id, 'collector', 'approve')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            {tx.collectorApproved ? 'Sudah Setuju' : 'Setujui'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onDecision(tx.id, 'collector', 'reject')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-300 rounded-lg hover:bg-red-50 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Rejection Banner */}
                {tx.status === 'REJECTED' && (
                  <div className="px-5 py-3 bg-red-50 border-t border-red-200 text-xs text-red-900 flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      <strong>Ditolak:</strong> {tx.rejectionReason} Sistem mencari kandidat pengganti otomatis.
                    </span>
                  </div>
                )}

                {/* Delivery Actions */}
                {tx.deliverySchedule &&
                  (tx.status === 'DEAL' ||
                    tx.status === 'IN_TRANSIT' ||
                    tx.status === 'DELIVERED' ||
                    tx.status === 'COMPLETED_REVIEWED') && (
                    <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-slate-600 flex items-center gap-2">
                        <Truck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                        <span>
                          <strong className="text-slate-800">{tx.deliverySchedule.dispatchWindow}</strong>
                          {' · '}
                          {tx.deliverySchedule.vehicleRecommendation}
                        </span>
                      </div>

                      {canAdvanceDelivery && (
                        <div className="shrink-0">
                          {tx.status === 'DEAL' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onAdvanceStatus(tx.id, 'IN_TRANSIT')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                              Mulai Kirim
                            </button>
                          )}
                          {tx.status === 'IN_TRANSIT' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onAdvanceStatus(tx.id, 'DELIVERED')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 rounded-lg hover:bg-amber-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              Tiba di Gudang
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                {/* Mandatory Review Form */}
                {tx.status === 'DELIVERED' && canSubmitReview && (
                  <div className="p-5 bg-amber-50/60 border-t border-amber-200 space-y-3.5">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900">
                        Ulasan Kualitas ({tx.collectorName})
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Wajib diisi sebelum {tx.collectorName} dapat membuat permintaan baru.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor={`rating-${tx.id}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Rating (1–5)
                        </label>
                        <select
                          id={`rating-${tx.id}`}
                          value={draft.rating}
                          onChange={(e) => updateDraft(tx.id, { rating: Number(e.target.value) })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                          Kesegaran
                        </label>
                        <input
                          id={`freshness-${tx.id}`}
                          type="text"
                          value={draft.freshnessNote}
                          onChange={(e) => updateDraft(tx.id, { freshnessNote: e.target.value })}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                          Susut (%)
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
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                        Catatan Kondisi
                      </label>
                      <textarea
                        id={`notes-${tx.id}`}
                        rows={2}
                        placeholder="Contoh: Barang datang segar, warna merata, susut sesuai toleransi."
                        value={draft.conditionNotes}
                        onChange={(e) => updateDraft(tx.id, { conditionNotes: e.target.value })}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Star className="w-3.5 h-3.5" aria-hidden="true" />
                        Simpan Ulasan
                      </button>
                    </div>
                  </div>
                )}

                {/* Saved Review Summary */}
                {tx.status === 'COMPLETED_REVIEWED' && txReview && (
                  <div className="px-5 py-3 bg-emerald-50/40 border-t border-slate-200 text-xs text-slate-700">
                    <span className="font-semibold text-emerald-900">
                      Ulasan {txReview.rating}/5
                    </span>
                    <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                    <span>Susut {txReview.weightShrinkagePercent}%</span>
                    <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                    <span>{txReview.conditionNotes}</span>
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
