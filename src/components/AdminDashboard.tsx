import { KpiMetrics, PublicDatabaseState } from '../domain/types';
import { formatIDR, formatNumber } from '../domain/matchmaking';
import { OverviewLogisticsMap } from './AgriMap';

interface AdminDashboardProps {
  state: PublicDatabaseState;
  kpis: KpiMetrics;
}

const TX_STATUS_TEXT: Record<string, string> = {
  ACTIVE: 'Aktif',
  MATCHING_IN_PROGRESS: 'Pencocokan',
  PENDING_APPROVAL: 'Menunggu Setuju',
  REJECTED: 'Ditolak',
  DEAL: 'Disetujui',
  IN_TRANSIT: 'Dikirim',
  DELIVERED: 'Tiba',
  COMPLETED_REVIEWED: 'Selesai',
};

export function AdminDashboard({ state, kpis }: AdminDashboardProps) {
  const analytics = state.adminAnalytics;

  return (
    <div className="space-y-8">
      <section className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Analitik Agregat Jawa Barat
          </h1>
          <span className="text-xs font-medium text-slate-500">
            Mode Read-Only · Pemprov Jawa Barat
          </span>
        </div>
        <p className="text-sm text-slate-600">
          Pantau rata-rata harga petani, keseimbangan pasokan vs permintaan, dan volume distribusi lintas kabupaten/kota di Jawa Barat.
        </p>
      </section>

      {/* Inline KPI Strip */}
      <section
        aria-label="Ringkasan analitik provinsi"
        className="grid grid-cols-2 sm:grid-cols-4 gap-6 px-1"
      >
        <div>
          <p className="text-xs text-slate-500">Total Transaksi</p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {analytics?.totalTransactions ?? state.transactions.length}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Volume Tersalur</p>
          <p className="text-2xl font-bold font-mono text-emerald-800 mt-1 tabular-nums">
            {formatNumber(analytics?.totalVolumeKg ?? 0, 0)} kg
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Nilai Transaksi</p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {formatIDR(analytics?.totalTransactionValueIdr ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">Rata-rata Deal</p>
          <p className="text-2xl font-bold font-mono text-slate-900 mt-1 tabular-nums">
            {kpis.averageTimeToDealMinutes > 0 ? `${kpis.averageTimeToDealMinutes} mnt` : '—'}
          </p>
        </div>
      </section>

      {/* Supply vs Demand Trends */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Tren Pasokan vs Permintaan per Komoditas
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Komoditas</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Harga Rata-rata</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Pasokan</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Permintaan</th>
                <th className="py-2.5 px-4">Keseimbangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {(analytics?.commoditySummaries ?? state.marketSummaries).map((row) => {
                const maxKg = Math.max(row.totalSupplyKg, row.totalDemandKg, 1);
                const supplyPct = Math.round((row.totalSupplyKg / maxKg) * 100);
                const demandPct = Math.round((row.totalDemandKg / maxKg) * 100);
                const statusText =
                  row.totalSupplyKg === 0 && row.totalDemandKg === 0
                    ? 'Belum ada data'
                    : row.totalSupplyKg > row.totalDemandKg
                      ? 'Surplus'
                      : row.totalSupplyKg < row.totalDemandKg
                        ? 'Defisit'
                        : 'Seimbang';

                return (
                  <tr key={row.commodity}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{row.commodity}</div>
                      {row.regions.length > 0 && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {row.regions.join(', ')}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {row.averageFarmerPricePerKg > 0 ? `${formatIDR(row.averageFarmerPricePerKg)}/kg` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                      {formatNumber(row.totalSupplyKg, 0)} kg
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-800 whitespace-nowrap">
                      {formatNumber(row.totalDemandKg, 0)} kg
                    </td>
                    <td className="py-3 px-4 min-w-[170px]">
                      <div className="space-y-1">
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-emerald-600" style={{ width: `${supplyPct}%` }} />
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-500" style={{ width: `${demandPct}%` }} />
                        </div>
                        <span className="text-[11px] text-slate-500">{statusText}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Average Farmer Price per Commodity & Region */}
      {analytics && analytics.regionPriceRows.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Rata-rata Harga Petani per Komoditas &amp; Daerah
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Daerah</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Rata-rata / kg</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Sisa Stok</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Listing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {analytics.regionPriceRows.map((row) => (
                  <tr key={`${row.region}-${row.commodity}`}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{row.region}</td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{row.commodity}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                      {formatIDR(row.averagePricePerKg)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatNumber(row.supplyKg, 0)} kg
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {row.listingCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Map */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Sebaran Lokasi Petani &amp; Pengepul Jawa Barat
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            BBM acuan: {state.fuelConfig.pertaminaProduct} ({formatIDR(state.fuelConfig.pricePerLiterIdr)}/L)
          </span>
        </div>
        <OverviewLogisticsMap
          offers={state.offers}
          demands={state.demands}
          highlightedTransaction={state.transactions[0] || null}
        />
      </section>

      {/* Read-Only Aggregate Transaction History */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Transaksi Agregat ({state.transactions.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Komoditas</th>
                <th className="py-2.5 px-4">Pasangan</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Volume</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Harga / kg</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {state.transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                    Belum ada transaksi tercatat.
                  </td>
                </tr>
              ) : (
                state.transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {tx.commodity} ({tx.grade})
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {tx.farmerName} → {tx.collectorName}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatNumber(tx.volumeKg, 0)} kg
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatIDR(tx.dealPricePerKg)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-medium text-slate-700 whitespace-nowrap">
                      {TX_STATUS_TEXT[tx.status] || tx.status}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
