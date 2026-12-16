import { FormEvent, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import {
  AppDatabaseState,
  CommodityType,
  COMMODITIES,
  QUALITY_GRADES,
  QualityGrade,
  WAREHOUSE_LOCATION_PRESETS,
} from '../domain/types';
import {
  canCollectorCreateDemand,
  formatIDR,
  formatNumber,
  validateCollectorDemandInput,
} from '../domain/matchmaking';
import { LocationPickerMap } from './AgriMap';
import { DualRateCardView } from './DualRateCardView';

interface CollectorPortalProps {
  state: AppDatabaseState;
  busyTxId: string | null;
  onCreateDemand: (payload: {
    collectorId?: string;
    collectorName: string;
    commodity: CommodityType;
    neededKg: number;
    maxPricePerKg: number;
    minGrade: QualityGrade;
    lat: number;
    lng: number;
    locationLabel: string;
  }) => Promise<void>;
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
}

export function CollectorPortal({
  state,
  busyTxId,
  onCreateDemand,
  onDecision,
  onAdvanceStatus,
  onSubmitReview,
}: CollectorPortalProps) {
  const [collectorName, setCollectorName] = useState('');
  const [commodity, setCommodity] = useState<CommodityType>('Cabai Merah');
  const [neededKg, setNeededKg] = useState('800');
  const [maxPricePerKg, setMaxPricePerKg] = useState('37000');
  const [minGrade, setMinGrade] = useState<QualityGrade>('Grade A');
  const [locationLabel, setLocationLabel] = useState(WAREHOUSE_LOCATION_PRESETS[0].label);
  const [coords, setCoords] = useState({
    lat: WAREHOUSE_LOCATION_PRESETS[0].lat,
    lng: WAREHOUSE_LOCATION_PRESETS[0].lng,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Check if typed collector currently has any unreviewed DELIVERED transactions (FR-5.3)
  const matchedExistingCollector = state.demands.find(
    (d) => d.collectorName.toLowerCase() === collectorName.trim().toLowerCase()
  );
  const reviewGate = matchedExistingCollector
    ? canCollectorCreateDemand(matchedExistingCollector.collectorId, state.transactions)
    : { allowed: true, pendingReviewTransactions: [] };

  const allUnreviewedDelivered = state.transactions.filter((tx) => tx.status === 'DELIVERED');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSuccessMsg(null);
    setServerError(null);
    const payload = {
      collectorId: matchedExistingCollector?.collectorId,
      collectorName: collectorName.trim(),
      commodity,
      neededKg: Number(neededKg),
      maxPricePerKg: Number(maxPricePerKg),
      minGrade,
      lat: coords.lat,
      lng: coords.lng,
      locationLabel: locationLabel.trim(),
    };
    const check = validateCollectorDemandInput(payload);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await onCreateDemand(payload);
      setCollectorName('');
      setSuccessMsg(
        `Permintaan ${payload.commodity} (${formatNumber(payload.neededKg, 0)} kg) berhasil disimpan ke database aktif.`
      );
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Gagal membuat permintaan pengepul.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      {allUnreviewedDelivered.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 flex items-start gap-3 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Gerbang Wajib Review Kualitas Aktif ({allUnreviewedDelivered.length} pengiriman menunggu ulasan)
            </p>
            <p className="mt-0.5 text-amber-900">
              Sesuai kebijakan kualitas 100% (FR-5.3), pengepul berikut wajib menyelesaikan formulir Review Kualitas di bawah sebelum dapat membuat permintaan baru:{' '}
              <strong>
                {Array.from(new Set(allUnreviewedDelivered.map((t) => t.collectorName))).join(', ')}
              </strong>
              .
            </p>
          </div>
        </div>
      )}

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* FR-1.2 Input Permintaan Pengepul */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Input Permintaan Komoditas Pengepul (FR-1.2)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tentukan jumlah kebutuhan, harga beli maksimal, syarat grade minimal, dan lokasi gudang/pasar tujuan.
            </p>
          </div>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
              {successMsg}
            </div>
          )}
          {serverError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-900">
              {serverError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="collector-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Pengepul / Usaha Dagang
              </label>
              <input
                id="collector-name"
                type="text"
                list="existing-collectors-list"
                placeholder="Contoh: PT Sentra Pangan Kramat Jati"
                value={collectorName}
                onChange={(e) => setCollectorName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <datalist id="existing-collectors-list">
                {Array.from(new Set(state.demands.map((d) => d.collectorName))).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              {errors.collectorName && (
                <p className="text-xs text-red-700 mt-1">{errors.collectorName}</p>
              )}
              {!reviewGate.allowed && (
                <p className="text-xs text-red-700 font-medium mt-1">
                  Pengepul ini masih memiliki {reviewGate.pendingReviewTransactions.length} pengiriman DELIVERED yang belum diulas. Selesaikan ulasan kualitas di bawah untuk membuka akses permintaan baru.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="collector-commodity" className="block text-xs font-medium text-slate-700 mb-1">
                Komoditas Dicari
              </label>
              <select
                id="collector-commodity"
                value={commodity}
                onChange={(e) => setCommodity(e.target.value as CommodityType)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {COMMODITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="collector-grade" className="block text-xs font-medium text-slate-700 mb-1">
                Syarat Kualitas Minimal
              </label>
              <select
                id="collector-grade"
                value={minGrade}
                onChange={(e) => setMinGrade(e.target.value as QualityGrade)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {QUALITY_GRADES.map((g) => (
                  <option key={g} value={g}>
                    Minimal {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="collector-needed" className="block text-xs font-medium text-slate-700 mb-1">
                Jumlah Kebutuhan (kg)
              </label>
              <input
                id="collector-needed"
                type="number"
                min="10"
                step="10"
                value={neededKg}
                onChange={(e) => setNeededKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.neededKg && <p className="text-xs text-red-700 mt-1">{errors.neededKg}</p>}
            </div>

            <div>
              <label htmlFor="collector-max-price" className="block text-xs font-medium text-slate-700 mb-1">
                Harga Beli Maksimal (IDR / kg)
              </label>
              <input
                id="collector-max-price"
                type="number"
                min="1000"
                step="500"
                value={maxPricePerKg}
                onChange={(e) => setMaxPricePerKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.maxPricePerKg && (
                <p className="text-xs text-red-700 mt-1">{errors.maxPricePerKg}</p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="collector-location-label" className="text-xs font-medium text-slate-700">
                Lokasi Gudang / Pasar Tujuan
              </label>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {WAREHOUSE_LOCATION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setLocationLabel(preset.label);
                    setCoords({ lat: preset.lat, lng: preset.lng });
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                    locationLabel === preset.label
                      ? 'bg-amber-50 border-amber-600 text-amber-950 font-medium'
                      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {preset.label.split(',')[0]}
                </button>
              ))}
            </div>

            <input
              id="collector-location-label"
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {errors.locationLabel && (
              <p className="text-xs text-red-700">{errors.locationLabel}</p>
            )}
            {errors.location && <p className="text-xs text-red-700">{errors.location}</p>}

            <LocationPickerMap value={coords} onChange={setCoords} pinColor="collector" />
          </div>

          <button
            type="submit"
            disabled={submitting || !reviewGate.allowed}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {submitting
              ? 'Menyimpan Permintaan...'
              : !reviewGate.allowed
                ? 'Diblokir — Selesaikan Review Kualitas'
                : 'Publikasikan Permintaan Komoditas'}
          </button>
        </form>

        {/* Active Collector Demands Ledger */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Daftar Kuota Permintaan Pengepul</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kuota otomatis berkurang saat transaksi dikunci menjadi DEAL.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Pengepul</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Sisa / Target</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.demands.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{d.collectorName}</div>
                      <div className="text-slate-500 mt-0.5">{d.location.label}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{d.commodity}</div>
                      <div className="text-slate-500 font-mono tabular-nums mt-0.5 whitespace-nowrap">
                        Min. {d.minGrade} · Maks. {formatIDR(d.maxPricePerKg)}/kg
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatNumber(d.remainingNeededKg, 0)} / {formatNumber(d.initialNeededKg, 0)} kg
                    </td>
                    <td className="py-3 px-4 text-right font-medium whitespace-nowrap">
                      <span className={d.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'}>
                        {d.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <DualRateCardView
        transactions={state.transactions}
        reviews={state.reviews}
        viewMode="collector"
        busyTxId={busyTxId}
        onDecision={onDecision}
        onAdvanceStatus={onAdvanceStatus}
        onSubmitReview={onSubmitReview}
      />
    </div>
  );
}
