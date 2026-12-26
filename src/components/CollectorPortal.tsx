import { FormEvent, useState } from 'react';
import { AlertTriangle, ArrowRight, MapPin, Plus } from 'lucide-react';
import {
  CommodityType,
  COMMODITIES,
  PublicDatabaseState,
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

interface CollectorPortalProps {
  state: PublicDatabaseState;
  defaultCollectorName?: string;
  readOnly?: boolean;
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
  onOpenTransactions: () => void;
}

export function CollectorPortal({
  state,
  defaultCollectorName = '',
  readOnly = false,
  onCreateDemand,
  onOpenTransactions,
}: CollectorPortalProps) {
  const [collectorName, setCollectorName] = useState(defaultCollectorName);
  const [commodity, setCommodity] = useState<CommodityType>('Cabai Merah');
  const [neededKg, setNeededKg] = useState('800');
  const [maxPricePerKg, setMaxPricePerKg] = useState('37000');
  const [minGrade, setMinGrade] = useState<QualityGrade>('Grade A');
  const [locationLabel, setLocationLabel] = useState(WAREHOUSE_LOCATION_PRESETS[0].label);
  const [coords, setCoords] = useState({
    lat: WAREHOUSE_LOCATION_PRESETS[0].lat,
    lng: WAREHOUSE_LOCATION_PRESETS[0].lng,
  });
  const [showMap, setShowMap] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
        `Permintaan ${payload.commodity} (${formatNumber(payload.neededKg, 0)} kg) berhasil dicatat.`
      );
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Gagal membuat permintaan pengepul.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {allUnreviewedDelivered.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong>{allUnreviewedDelivered.length} pengiriman menunggu ulasan</strong> dari{' '}
              {Array.from(new Set(allUnreviewedDelivered.map((t) => t.collectorName))).join(', ')}{' '}
              sebelum dapat membuat permintaan baru.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTransactions}
            className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            Isi Ulasan Sekarang
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Catat Permintaan Beli</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {readOnly
                ? 'Masuk sebagai akun Pengepul untuk mencatat permintaan beli baru.'
                : 'Khusus gudang/pasar di Provinsi Jawa Barat untuk dicocokkan dengan petani.'}
            </p>
          </div>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
              {successMsg}
            </div>
          )}
          {serverError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900">
              {serverError}
            </div>
          )}

          <div className="space-y-3.5">
            <div>
              <label htmlFor="collector-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Pengepul / Usaha
              </label>
              <input
                id="collector-name"
                type="text"
                list="existing-collectors-list"
                placeholder="Contoh: UD Pasar Induk Caringin"
                value={collectorName}
                disabled={readOnly}
                onChange={(e) => setCollectorName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50"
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
                  Masih ada {reviewGate.pendingReviewTransactions.length} pengiriman belum diulas. Selesaikan ulasan di tab Transaksi dulu.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="collector-commodity" className="block text-xs font-medium text-slate-700 mb-1">
                  Komoditas
                </label>
                <select
                  id="collector-commodity"
                  value={commodity}
                  onChange={(e) => setCommodity(e.target.value as CommodityType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                  Grade Minimal
                </label>
                <select
                  id="collector-grade"
                  value={minGrade}
                  onChange={(e) => setMinGrade(e.target.value as QualityGrade)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {QUALITY_GRADES.map((g) => (
                    <option key={g} value={g}>
                      Min. {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="collector-needed" className="block text-xs font-medium text-slate-700 mb-1">
                  Kebutuhan (kg)
                </label>
                <input
                  id="collector-needed"
                  type="number"
                  min="10"
                  step="10"
                  value={neededKg}
                  onChange={(e) => setNeededKg(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {errors.neededKg && <p className="text-xs text-red-700 mt-1">{errors.neededKg}</p>}
              </div>

              <div>
                <label htmlFor="collector-max-price" className="block text-xs font-medium text-slate-700 mb-1">
                  Harga Maks. (Rp/kg)
                </label>
                <input
                  id="collector-max-price"
                  type="number"
                  min="1000"
                  step="500"
                  value={maxPricePerKg}
                  onChange={(e) => setMaxPricePerKg(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {errors.maxPricePerKg && (
                  <p className="text-xs text-red-700 mt-1">{errors.maxPricePerKg}</p>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-slate-100">
            <label htmlFor="collector-location-label" className="block text-xs font-medium text-slate-700">
              Lokasi Gudang / Pasar
            </label>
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
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {errors.locationLabel && <p className="text-xs text-red-700">{errors.locationLabel}</p>}
            {errors.location && <p className="text-xs text-red-700">{errors.location}</p>}

            <button
              type="button"
              onClick={() => setShowMap((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-900 hover:text-amber-950"
            >
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              {showMap ? 'Sembunyikan peta' : 'Pilih titik di peta'}
            </button>

            {showMap && (
              <div className="pt-1 space-y-1.5">
                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                  {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                </p>
                <LocationPickerMap value={coords} onChange={setCoords} pinColor="collector" />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !reviewGate.allowed || readOnly}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {readOnly
              ? 'Khusus Akun Pengepul'
              : submitting
                ? 'Menyimpan...'
                : !reviewGate.allowed
                  ? 'Selesaikan Ulasan Dulu'
                  : 'Simpan Permintaan Beli'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Permintaan Pengepul Aktif</h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {state.demands.length} data
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Pengepul</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Sisa Kuota</th>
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
                      <span className={d.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-400'}>
                        {d.status === 'ACTIVE' ? 'Aktif' : 'Terpenuhi'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
