import { ArrowRight, Loader2 } from 'lucide-react';
import {
  CommodityType,
  COMMODITIES,
  KpiMetrics,
  PublicDatabaseState,
  Transaction,
  UserRole,
} from '../domain/types';
import { formatIDR } from '../domain/matchmaking';
import { OverviewLogisticsMap } from './AgriMap';

interface OverviewDashboardProps {
  state: PublicDatabaseState;
  kpis: KpiMetrics;
  userRole: UserRole;
  selectedCommodity: CommodityType;
  onSelectCommodity: (commodity: CommodityType) => void;
  isMatching: boolean;
  onRunAgent: (commodity: CommodityType) => Promise<void>;
  highlightedTransaction: Transaction | null;
  onNavigateTab: (
    tab: 'overview' | 'ratecards' | 'market' | 'chat' | 'audit',
    marketMode?: 'farmer' | 'collector'
  ) => void;
}

export function OverviewDashboard({
  state,
  kpis,
  userRole,
  selectedCommodity,
  onSelectCommodity,
  isMatching,
  onRunAgent,
  highlightedTransaction,
  onNavigateTab,
}: OverviewDashboardProps) {
  const activeOffers = state.offers.filter((o) => o.status === 'ACTIVE' && o.remainingStockKg > 0);
  const activeDemands = state.demands.filter((d) => d.status === 'ACTIVE' && d.remainingNeededKg > 0);
  const commodityOffersCount = activeOffers.filter((o) => o.commodity === selectedCommodity).length;
  const commodityDemandsCount = activeDemands.filter((d) => d.commodity === selectedCommodity).length;
  const latestAudit = state.auditLogs[0];

  return (
    <div className="space-y-8">
      {/* 1. Primary Action Card: Simple Matchmaking Trigger */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="max-w-lg">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Cocokkan panen & pembeli terbaik
            </h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Khusus Provinsi Jawa Barat. Pilih komoditas agar AI menghitung harga bersih petani, rute jalan PP, dan BBM 50:50 ({state.fuelConfig.pertaminaProduct} {formatIDR(state.fuelConfig.pricePerLiterIdr)}/L).
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3 shrink-0">
            <div className="sm:w-48">
              <label
                htmlFor="overview-commodity-select"
                className="block text-xs font-medium text-slate-600 mb-1"
              >
                Komoditas
              </label>
              <select
                id="overview-commodity-select"
                value={selectedCommodity}
                onChange={(e) => onSelectCommodity(e.target.value as CommodityType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {COMMODITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={isMatching || commodityOffersCount === 0 || commodityDemandsCount === 0}
              onClick={() => onRunAgent(selectedCommodity)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 h-[38px]"
            >
              {isMatching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Mencocokkan...
                </>
              ) : (
                'Jalankan Pencocokan'
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 text-xs text-slate-600">
          <span className="tabular-nums">
            {selectedCommodity}: {commodityOffersCount} stok petani · {commodityDemandsCount} permintaan pengepul
          </span>
          <div className="flex items-center gap-4">
            {userRole === 'farmer' && (
              <button
                type="button"
                onClick={() => onNavigateTab('market', 'farmer')}
                className="font-medium text-slate-700 hover:text-emerald-800 hover:underline whitespace-nowrap"
              >
                + Stok Petani
              </button>
            )}
            {userRole === 'collector' && (
              <button
                type="button"
                onClick={() => onNavigateTab('market', 'collector')}
                className="font-medium text-slate-700 hover:text-emerald-800 hover:underline whitespace-nowrap"
              >
                + Permintaan Pengepul
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('chat')}
              className="font-medium text-emerald-800 hover:underline whitespace-nowrap"
            >
              Chat Keuangan
            </button>
          </div>
        </div>
      </section>

      {/* 2. Calm Inline Metrics Strip (No heavy 4-card boxes) */}
      <section
        aria-label="Ringkasan kinerja"
        className="grid grid-cols-2 sm:grid-cols-4 gap-6 px-1"
      >
        <div>
          <p className="text-xs text-slate-500">Tingkat Diterima</p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {kpis.matchAcceptanceRatePercent}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Rata-rata Deal</p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {kpis.averageTimeToDealMinutes > 0 ? `${kpis.averageTimeToDealMinutes} mnt` : '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Ulasan Selesai</p>
          <p className="text-2xl font-bold font-mono text-emerald-800 mt-1 tabular-nums">
            {kpis.reviewCompletionRatePercent}%
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Perlu Persetujuan</p>
          <p className="text-2xl font-bold font-mono text-amber-700 mt-1 tabular-nums">
            {kpis.pendingApprovalCount}
          </p>
        </div>
      </section>

      {/* 3. Single Clean Map Section */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Peta Lokasi & Rute Terpilih
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('ratecards')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap"
          >
            Lihat Transaksi
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <OverviewLogisticsMap
          offers={state.offers}
          demands={state.demands}
          highlightedTransaction={highlightedTransaction}
        />

        {latestAudit && (
          <p className="text-xs text-slate-600 pt-3 border-t border-slate-100 leading-relaxed line-clamp-2">
            <span className="font-semibold text-slate-800">Rekomendasi terakhir:</span>{' '}
            {latestAudit.reasoningTrace}
          </p>
        )}
      </section>
    </div>
  );
}

