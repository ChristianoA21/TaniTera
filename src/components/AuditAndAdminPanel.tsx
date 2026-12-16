import { FormEvent, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { AppDatabaseState, FuelConfig } from '../domain/types';
import { calculateFuelSplit, formatIDR } from '../domain/matchmaking';

interface AuditAndAdminPanelProps {
  state: AppDatabaseState;
  onSaveFuelConfig: (payload: Omit<FuelConfig, 'updatedAt'>) => Promise<void>;
  onResetDemo: () => Promise<void>;
}

export function AuditAndAdminPanel({
  state,
  onSaveFuelConfig,
  onResetDemo,
}: AuditAndAdminPanelProps) {
  const [fuelType, setFuelType] = useState(state.fuelConfig.fuelType);
  const [pricePerLiterIdr, setPricePerLiterIdr] = useState(String(state.fuelConfig.pricePerLiterIdr));
  const [consumptionKmPerLiter, setConsumptionKmPerLiter] = useState(
    String(state.fuelConfig.consumptionKmPerLiter)
  );
  const [vehicleClass, setVehicleClass] = useState(state.fuelConfig.vehicleClass);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewConfig: FuelConfig = {
    fuelType,
    pricePerLiterIdr: Math.max(1000, Number(pricePerLiterIdr) || state.fuelConfig.pricePerLiterIdr),
    consumptionKmPerLiter: Math.max(
      1,
      Number(consumptionKmPerLiter) || state.fuelConfig.consumptionKmPerLiter
    ),
    vehicleClass,
    updatedAt: state.fuelConfig.updatedAt,
  };
  const sample100Km = calculateFuelSplit(100, previewConfig, 120, 'google_routes_api');

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSaveFuelConfig({
        fuelType: fuelType.trim(),
        pricePerLiterIdr: Number(pricePerLiterIdr),
        consumptionKmPerLiter: Number(consumptionKmPerLiter),
        vehicleClass: vehicleClass.trim(),
      });
      setNotice('Standar BBM logistik berhasil diperbarui dan langsung berlaku pada kalkulasi Agen AI berikutnya.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi BBM.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    setNotice(null);
    try {
      await onResetDemo();
      setNotice('Database demo telah dikembalikan ke kondisi awal.');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Section 7: Admin Fuel Parameter Configuration */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Konfigurasi Standar BBM Logistik (Admin)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mengatur parameter harga BBM per liter dan konsumsi armada truk ringan/pikap yang dipakai tool calculate_route_and_fuel.
            </p>
          </div>

          {notice && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
              {notice}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="admin-fuel-type" className="block text-xs font-medium text-slate-700 mb-1">
                Standar Jenis BBM
              </label>
              <input
                id="admin-fuel-type"
                type="text"
                value={fuelType}
                onChange={(e) => setFuelType(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="admin-vehicle-class" className="block text-xs font-medium text-slate-700 mb-1">
                Kelas Kendaraan Angkut
              </label>
              <input
                id="admin-vehicle-class"
                type="text"
                value={vehicleClass}
                onChange={(e) => setVehicleClass(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="admin-fuel-price" className="block text-xs font-medium text-slate-700 mb-1">
                Harga BBM per Liter (IDR)
              </label>
              <input
                id="admin-fuel-price"
                type="number"
                min="3000"
                max="50000"
                step="100"
                value={pricePerLiterIdr}
                onChange={(e) => setPricePerLiterIdr(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="admin-consumption" className="block text-xs font-medium text-slate-700 mb-1">
                Konsumsi Armada (km / liter)
              </label>
              <input
                id="admin-consumption"
                type="number"
                min="2"
                max="30"
                step="0.5"
                value={consumptionKmPerLiter}
                onChange={(e) => setConsumptionKmPerLiter(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Menyimpan...' : 'Simpan Parameter BBM'}
            </button>

            <button
              type="button"
              disabled={resetting}
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {resetting ? 'Mengatur Ulang...' : 'Reset Data Simulasi Awal'}
            </button>
          </div>
        </form>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Simulasi Pembagian Biaya BBM 50:50
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Contoh rute darat 100 km satu arah (200 km pulang-pergi) dengan parameter di samping:
            </p>

            <dl className="mt-4 divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-600">Jarak Pulang-Pergi (d_PP)</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {sample100Km.roundTripDistanceKm} km
                </dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-600">Estimasi Konsumsi BBM</dt>
                <dd className="font-mono font-medium text-slate-900 tabular-nums">
                  {sample100Km.fuelLitersNeeded} liter
                </dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-600">Total Biaya BBM (C_BBM)</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatIDR(sample100Km.totalFuelCostIdr)}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-600">Porsi Petani (50%)</dt>
                <dd className="font-mono font-semibold text-emerald-800 tabular-nums">
                  {formatIDR(sample100Km.farmerFuelShareIdr)}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between">
                <dt className="text-slate-600">Porsi Pengepul (50%)</dt>
                <dd className="font-mono font-semibold text-amber-800 tabular-nums">
                  {formatIDR(sample100Km.collectorFuelShareIdr)}
                </dd>
              </div>
            </dl>
          </div>
          <p className="text-xs text-slate-500 mt-4 pt-3 border-t border-slate-100">
            Integritas data: Penguncian transaksi DEAL dilindungi mutex transaksional untuk mencegah penjualan stok ganda.
          </p>
        </div>
      </section>

      {/* Section 6: AI Reasoning & Tool Calling Audit Logs */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Log Audit & Penalaran Agen AI (Transparansi & Auditabilitas)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Setiap keputusan matchmaking menyimpan seluruh jejak pemanggilan tool, parameter BBM, durasi respons (target &lt; 15 detik), dan penalaran akhir untuk keperluan audit sengketa.
          </p>
        </div>

        <div className="space-y-4">
          {state.auditLogs.map((log) => (
            <article key={log.id} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-slate-900">{log.id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-800">{log.commodity}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600">
                    {log.triggerType === 'auto_fallback_rematch' ? 'Auto-Fallback Re-match' : 'Matchmaking Manual'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={log.outcome === 'matched' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {log.outcome === 'matched' ? 'Berhasil Dipasangkan' : 'Tidak Ada Kandidat Kompatibel'}
                  </span>
                </div>
                <div className="font-mono text-slate-500 tabular-nums">
                  {log.modelUsed} · {(log.elapsedMs / 1000).toFixed(2)} dtk · BBM {formatIDR(log.fuelConfigSnapshot.pricePerLiterIdr)}/L
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div>
                  <h3 className="text-xs font-semibold text-slate-700">Ringkasan Penalaran Multi-Variabel</h3>
                  <p className="text-sm text-slate-800 leading-relaxed mt-1">{log.reasoningTrace}</p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2">
                    Jejak Eksekusi Tool Calling ({log.toolCalls.length} langkah)
                  </h3>
                  <div className="overflow-x-auto border border-slate-200 rounded-md">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                          <th className="py-2 px-3 w-12">#</th>
                          <th className="py-2 px-3">Nama Tool</th>
                          <th className="py-2 px-3">Hasil Ringkas</th>
                          <th className="py-2 px-3 text-right">Durasi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {log.toolCalls.map((tc) => (
                          <tr key={`${log.id}-${tc.step}`}>
                            <td className="py-2.5 px-3 font-mono text-slate-500 tabular-nums">
                              {tc.step}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-medium text-emerald-800">
                              {tc.toolName}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{tc.resultSummary}</td>
                            <td className="py-2.5 px-3 text-right font-mono text-slate-500 tabular-nums">
                              {tc.durationMs} ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
