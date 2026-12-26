import { FormEvent, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, RotateCcw, Save } from 'lucide-react';
import {
  FuelConfig,
  FuelSourceMode,
  PERTAMINA_WEST_JAVA_PRICES,
  PertaminaProduct,
  PublicDatabaseState,
} from '../domain/types';
import { calculateFuelSplit, formatIDR } from '../domain/matchmaking';
import { FuelUpdatePayload } from '../services/api';

interface AuditAndAdminPanelProps {
  state: PublicDatabaseState;
  readOnly?: boolean;
  onSaveFuelConfig: (payload: FuelUpdatePayload) => Promise<void>;
  onSyncPertamina: (product: PertaminaProduct) => Promise<void>;
  onResetDemo: () => Promise<void>;
}

export function AuditAndAdminPanel({
  state,
  readOnly = false,
  onSaveFuelConfig,
  onSyncPertamina,
  onResetDemo,
}: AuditAndAdminPanelProps) {
  const [sourceMode, setSourceMode] = useState<FuelSourceMode>(state.fuelConfig.sourceMode);
  const [pertaminaProduct, setPertaminaProduct] = useState<PertaminaProduct>(
    state.fuelConfig.pertaminaProduct
  );
  const [fuelType, setFuelType] = useState(state.fuelConfig.fuelType);
  const [pricePerLiterIdr, setPricePerLiterIdr] = useState(String(state.fuelConfig.pricePerLiterIdr));
  const [consumptionKmPerLiter, setConsumptionKmPerLiter] = useState(
    String(state.fuelConfig.consumptionKmPerLiter)
  );
  const [vehicleClass, setVehicleClass] = useState(state.fuelConfig.vehicleClass);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  useEffect(() => {
    setSourceMode(state.fuelConfig.sourceMode);
    setPertaminaProduct(state.fuelConfig.pertaminaProduct);
    setFuelType(state.fuelConfig.fuelType);
    setPricePerLiterIdr(String(state.fuelConfig.pricePerLiterIdr));
    setConsumptionKmPerLiter(String(state.fuelConfig.consumptionKmPerLiter));
    setVehicleClass(state.fuelConfig.vehicleClass);
  }, [state.fuelConfig]);

  const selectedRef =
    PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === pertaminaProduct) ||
    PERTAMINA_WEST_JAVA_PRICES[3];
  const effectivePrice =
    sourceMode === 'pertamina_auto'
      ? selectedRef.pricePerLiterIdr
      : Math.max(1000, Number(pricePerLiterIdr) || state.fuelConfig.pricePerLiterIdr);

  const previewConfig: FuelConfig = {
    fuelType: sourceMode === 'pertamina_auto' ? selectedRef.product : fuelType,
    pertaminaProduct,
    sourceMode,
    region: 'Jawa Barat',
    pricePerLiterIdr: effectivePrice,
    consumptionKmPerLiter: Math.max(
      1,
      Number(consumptionKmPerLiter) || state.fuelConfig.consumptionKmPerLiter
    ),
    vehicleClass,
    lastSyncedAt: state.fuelConfig.lastSyncedAt,
    syncStatusMessage: state.fuelConfig.syncStatusMessage,
    updatedAt: state.fuelConfig.updatedAt,
  };
  const sample100Km = calculateFuelSplit(100, previewConfig, 120, 'google_routes_api');

  async function handleSyncFromPertamina() {
    if (readOnly) return;
    setNotice(null);
    setErrorMsg(null);
    setSyncing(true);
    try {
      await onSyncPertamina(pertaminaProduct);
      setNotice(`Harga BBM diperbarui dari acuan Pertamina Jawa Barat (${pertaminaProduct}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui harga Pertamina.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setNotice(null);
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSaveFuelConfig({
        fuelType: sourceMode === 'pertamina_auto' ? selectedRef.product : fuelType.trim(),
        pertaminaProduct,
        sourceMode,
        pricePerLiterIdr:
          sourceMode === 'pertamina_auto' ? selectedRef.pricePerLiterIdr : Number(pricePerLiterIdr),
        consumptionKmPerLiter: Number(consumptionKmPerLiter),
        vehicleClass: vehicleClass.trim(),
      });
      setNotice(
        sourceMode === 'pertamina_auto'
          ? `Pengaturan BBM otomatis Pertamina (${pertaminaProduct}) tersimpan.`
          : 'Pengaturan BBM mode fallback manual tersimpan.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan BBM.');
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (readOnly) return;
    setResetting(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await onResetDemo();
      setNotice('Data simulasi Jawa Barat telah direset ke kondisi awal.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mereset data simulasi.');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Dual-Layer Fuel Config: Pertamina Jawa Barat + Manual Fallback */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Pengaturan BBM (Jawa Barat)</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Menggunakan acuan resmi Pertamina Jawa Barat dengan opsi fallback manual untuk pembagian BBM 50:50.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncFromPertamina()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {syncing ? 'Memperbarui...' : 'Perbarui dari Pertamina'}
            </button>
          )}
        </div>

        {/* Mode Switcher */}
        <div
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit"
          role="radiogroup"
          aria-label="Sumber harga BBM"
        >
          <button
            type="button"
            role="radio"
            aria-checked={sourceMode === 'pertamina_auto'}
            disabled={readOnly}
            onClick={() => {
              setSourceMode('pertamina_auto');
              setPricePerLiterIdr(String(selectedRef.pricePerLiterIdr));
              setFuelType(selectedRef.product);
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              sourceMode === 'pertamina_auto'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Otomatis Pertamina Jabar
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={sourceMode === 'manual_fallback'}
            disabled={readOnly}
            onClick={() => setSourceMode('manual_fallback')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              sourceMode === 'manual_fallback'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Fallback Manual
          </button>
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
            <label htmlFor="pertamina-product" className="block text-xs font-medium text-slate-700 mb-1">
              Produk BBM Pertamina (Jawa Barat)
            </label>
            <select
              id="pertamina-product"
              value={pertaminaProduct}
              disabled={readOnly}
              onChange={(e) => {
                const next = e.target.value as PertaminaProduct;
                const entry = PERTAMINA_WEST_JAVA_PRICES.find((p) => p.product === next);
                setPertaminaProduct(next);
                if (entry && sourceMode === 'pertamina_auto') {
                  setFuelType(entry.product);
                  setPricePerLiterIdr(String(entry.pricePerLiterIdr));
                }
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50"
            >
              {PERTAMINA_WEST_JAVA_PRICES.map((entry) => (
                <option key={entry.product} value={entry.product}>
                  {entry.product} — {formatIDR(entry.pricePerLiterIdr)}/L ({entry.category})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 mt-1">{selectedRef.recommendedFor}</p>
          </div>

          <div>
            <label htmlFor="admin-vehicle-class" className="block text-xs font-medium text-slate-700 mb-1">
              Jenis Armada
            </label>
            <input
              id="admin-vehicle-class"
              type="text"
              value={vehicleClass}
              disabled={readOnly}
              onChange={(e) => setVehicleClass(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50"
            />
          </div>

          <div>
            <label htmlFor="admin-fuel-price" className="block text-xs font-medium text-slate-700 mb-1">
              Harga per Liter (Rp){' '}
              <span className="font-normal text-slate-400">
                {sourceMode === 'pertamina_auto' ? '(terkunci acuan)' : '(manual override)'}
              </span>
            </label>
            <input
              id="admin-fuel-price"
              type="number"
              min="3000"
              max="50000"
              step="100"
              disabled={readOnly || sourceMode === 'pertamina_auto'}
              value={sourceMode === 'pertamina_auto' ? selectedRef.pricePerLiterIdr : pricePerLiterIdr}
              onChange={(e) => setPricePerLiterIdr(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50 disabled:text-slate-600"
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
              disabled={readOnly}
              value={consumptionKmPerLiter}
              onChange={(e) => setConsumptionKmPerLiter(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50"
            />
          </div>
        </div>

        <p className="text-[11px] text-slate-500">
          Status sinkronisasi: {state.fuelConfig.syncStatusMessage}
        </p>

        <p className="text-xs text-slate-600 bg-slate-50 rounded-md px-4 py-3 font-mono tabular-nums">
          Simulasi 200 km PP: {sample100Km.fuelLitersNeeded} L · Total {formatIDR(sample100Km.totalFuelCostIdr)} · {formatIDR(sample100Km.farmerFuelShareIdr)} per pihak
        </p>

        {!readOnly && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>

            <button
              type="button"
              disabled={resetting}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {resetting ? 'Mereset...' : 'Reset Data Awal'}
            </button>
          </div>
        )}
      </form>

      {/* Collapsible AI Audit History */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Riwayat Proses AI</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Klik baris untuk melihat ringkasan penalaran dan langkah perhitungan AI.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {state.auditLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Belum ada riwayat pencocokan AI.
            </div>
          ) : (
            state.auditLogs.map((log) => {
              const isOpen = expandedLogId === log.id;
              return (
                <div key={log.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedLogId(isOpen ? null : log.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{log.commodity}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className={log.outcome === 'matched' ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                        {log.outcome === 'matched' ? 'Berhasil' : 'Tidak ada pasangan'}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">
                        {log.triggerType === 'auto_fallback_rematch' ? 'Cari ulang otomatis' : 'Manual'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums shrink-0">
                      <span>{(log.elapsedMs / 1000).toFixed(1)} dtk</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-2 bg-slate-50/70 space-y-4 text-xs">
                      <p className="text-slate-700 leading-relaxed">{log.reasoningTrace}</p>
                      <div className="space-y-1.5">
                        <p className="font-semibold text-slate-700">
                          Langkah ({log.toolCalls.length})
                        </p>
                        <ul className="space-y-1 text-slate-600">
                          {log.toolCalls.map((tc) => (
                            <li key={`${log.id}-${tc.step}`} className="flex justify-between gap-4">
                              <span>
                                <span className="font-mono text-slate-400 mr-2">{tc.step}.</span>
                                {tc.resultSummary}
                              </span>
                              <span className="font-mono text-slate-400 tabular-nums shrink-0">
                                {tc.durationMs} ms
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
