import { ArrowRight, Play, Loader2 } from 'lucide-react';
import {
  AppDatabaseState,
  CommodityType,
  COMMODITIES,
  KpiMetrics,
  Transaction,
} from '../domain/types';
import { formatIDR, formatNumber } from '../domain/matchmaking';
import { OverviewLogisticsMap } from './AgriMap';

interface OverviewDashboardProps {
  state: AppDatabaseState;
  kpis: KpiMetrics;
  selectedCommodity: CommodityType;
  onSelectCommodity: (commodity: CommodityType) => void;
  isMatching: boolean;
  onRunAgent: (commodity: CommodityType) => Promise<void>;
  highlightedTransaction: Transaction | null;
  onNavigateTab: (tab: 'overview' | 'ratecards' | 'farmer' | 'collector' | 'audit') => void;
}

export function OverviewDashboard({
  state,
  kpis,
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
      {/* KPI Strip aligned directly to PRD Section 2.2 */}
      <section aria-label="Metrik Kinerja Utama">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Match Acceptance Rate</p>
            <p className="text-2xl font-bold font-mono text-slate-900 mt-1.5 tabular-nums">
              {kpis.matchAcceptanceRatePercent}%
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Target ≥ 75% · {kpis.acceptedFirstOrSecondAttemptCount}/{kpis.decidedMatchesCount} disetujui (percobaan 1–2)
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Rata-rata Time-to-Deal</p>
            <p className="text-2xl font-bold font-mono text-slate-900 mt-1.5 tabular-nums">
              {kpis.averageTimeToDealMinutes > 0 ? `${kpis.averageTimeToDealMinutes} mnt` : '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Target &lt; 120 menit · Dari input penawaran hingga Deal
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Review Completion Rate</p>
            <p className="text-2xl font-bold font-mono text-emerald-800 mt-1.5 tabular-nums">
              {kpis.reviewCompletionRatePercent}%
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Target 100% · {kpis.reviewedCount}/{kpis.deliveredCount} pengiriman selesai diulas
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <p className="text-xs font-medium text-slate-500">Pasar Aktif & Antrean HITL</p>
            <p className="text-2xl font-bold font-mono text-slate-900 mt-1.5 tabular-nums">
              {kpis.activeOffersCount} / {kpis.activeDemandsCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Stok / Permintaan aktif · {kpis.pendingApprovalCount} menunggu persetujuan
            </p>
          </div>
        </div>
      </section>

      {/* Main Split: Interactive Google Map + Autonomous AI Agent Trigger */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Peta Sebaran Lahan Petani & Gudang Pengepul
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Rute darat kendaraan angkut barang (truk ringan/pikap) dihitung melalui Google Maps Routes API.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              Standar BBM: {formatIDR(state.fuelConfig.pricePerLiterIdr)}/L · {state.fuelConfig.consumptionKmPerLiter} km/L
            </span>
          </div>
          <OverviewLogisticsMap
            offers={state.offers}
            demands={state.demands}
            highlightedTransaction={highlightedTransaction}
          />
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Agen AI Matchmaking Otonom
              </h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Agen AI memanggil 5 tool backend secara otomatis untuk menghitung rute jalan raya PP, pembagian BBM 50:50, rekam jejak kualitas petani, dan menyusun Dual Rate Card optimal.
              </p>
            </div>

            <div>
              <label
                htmlFor="overview-commodity-select"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Pilih Komoditas untuk Pencocokan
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
              <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
                Tersedia {commodityOffersCount} penawaran aktif · {commodityDemandsCount} permintaan aktif
              </p>
            </div>

            <button
              type="button"
              disabled={isMatching || commodityOffersCount === 0 || commodityDemandsCount === 0}
              onClick={() => onRunAgent(selectedCommodity)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {isMatching ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Agen AI Sedang Menganalisis...
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" aria-hidden="true" />
                  Jalankan Matchmaking Agen AI
                </>
              )}
            </button>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">Penalaran Agen Terakhir</span>
              {latestAudit && (
                <span className="font-mono text-slate-500 tabular-nums">
                  {latestAudit.elapsedMs} ms · {latestAudit.toolCalls.length} tool
                </span>
              )}
            </div>
            {latestAudit ? (
              <p className="text-xs text-slate-600 leading-relaxed line-clamp-4">
                {latestAudit.reasoningTrace}
              </p>
            ) : (
              <p className="text-xs text-slate-500">Belum ada eksekusi Agen AI.</p>
            )}
            <div className="flex items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => onNavigateTab('ratecards')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap"
              >
                Buka Dual Rate Card
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('audit')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap"
              >
                Lihat Log Audit
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Active Offers & Demands High-Density Tables */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Penawaran Stok Petani Aktif</h3>
              <p className="text-xs text-slate-500 mt-0.5">Sumber data tool get_active_offers</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('farmer')}
              className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap"
            >
              + Input Penawaran
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Petani & Lokasi</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right">Sisa Stok</th>
                  <th className="py-2.5 px-4 text-right">Harapan/kg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {activeOffers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-slate-500">
                      Tidak ada stok aktif saat ini.
                    </td>
                  </tr>
                ) : (
                  activeOffers.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{o.farmerName}</div>
                        <div className="text-slate-500 mt-0.5">{o.location.label}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{o.commodity}</div>
                        <div className="text-slate-500 mt-0.5">{o.grade}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900 tabular-nums">
                        {formatNumber(o.remainingStockKg, 0)} kg
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-emerald-800 tabular-nums">
                        {formatIDR(o.expectedPricePerKg)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Permintaan Pengepul Aktif</h3>
              <p className="text-xs text-slate-500 mt-0.5">Sumber data tool get_active_demands</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('collector')}
              className="text-xs font-semibold text-emerald-800 hover:underline whitespace-nowrap"
            >
              + Input Permintaan
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Pengepul & Gudang</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right">Kebutuhan</th>
                  <th className="py-2.5 px-4 text-right">Maks./kg</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {activeDemands.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-slate-500">
                      Tidak ada permintaan aktif saat ini.
                    </td>
                  </tr>
                ) : (
                  activeDemands.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{d.collectorName}</div>
                        <div className="text-slate-500 mt-0.5">{d.location.label}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800">{d.commodity}</div>
                        <div className="text-slate-500 mt-0.5">Min. {d.minGrade}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900 tabular-nums">
                        {formatNumber(d.remainingNeededKg, 0)} kg
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {formatIDR(d.maxPricePerKg)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
