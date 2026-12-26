import { FormEvent, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Plus } from 'lucide-react';
import {
  CommodityType,
  COMMODITIES,
  FARM_LOCATION_PRESETS,
  PublicDatabaseState,
  QUALITY_GRADES,
  QualityGrade,
} from '../domain/types';
import { formatIDR, formatNumber, validateFarmerOfferInput } from '../domain/matchmaking';
import { LocationPickerMap } from './AgriMap';

interface FarmerPortalProps {
  state: PublicDatabaseState;
  defaultFarmerName?: string;
  readOnly?: boolean;
  onCreateOffer: (payload: {
    farmerName: string;
    commodity: CommodityType;
    stockKg: number;
    expectedPricePerKg: number;
    grade: QualityGrade;
    lat: number;
    lng: number;
    locationLabel: string;
  }) => Promise<void>;
}

export function FarmerPortal({
  state,
  defaultFarmerName = '',
  readOnly = false,
  onCreateOffer,
}: FarmerPortalProps) {
  const [farmerName, setFarmerName] = useState(defaultFarmerName);
  const [commodity, setCommodity] = useState<CommodityType>('Cabai Merah');
  const [stockKg, setStockKg] = useState('900');
  const [expectedPricePerKg, setExpectedPricePerKg] = useState('32500');
  const [grade, setGrade] = useState<QualityGrade>('Grade A');
  const [locationLabel, setLocationLabel] = useState(FARM_LOCATION_PRESETS[0].label);
  const [coords, setCoords] = useState({
    lat: FARM_LOCATION_PRESETS[0].lat,
    lng: FARM_LOCATION_PRESETS[0].lng,
  });
  const [showMap, setShowMap] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSuccessMsg(null);
    const payload = {
      farmerName: farmerName.trim(),
      commodity,
      stockKg: Number(stockKg),
      expectedPricePerKg: Number(expectedPricePerKg),
      grade,
      lat: coords.lat,
      lng: coords.lng,
      locationLabel: locationLabel.trim(),
    };
    const check = validateFarmerOfferInput(payload);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      await onCreateOffer(payload);
      setFarmerName('');
      setSuccessMsg(
        `Stok ${payload.commodity} (${formatNumber(payload.stockKg, 0)} kg) berhasil dicatat.`
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900">Catat Stok Panen</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {readOnly
              ? 'Masuk sebagai akun Petani untuk menambahkan stok panen baru.'
              : 'Khusus lahan di Provinsi Jawa Barat agar dapat dicocokkan dengan pengepul.'}
          </p>
        </div>

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
            {successMsg}
          </div>
        )}

        <div className="space-y-3.5">
          <div>
            <label htmlFor="farmer-name" className="block text-xs font-medium text-slate-700 mb-1">
              Nama Petani
            </label>
            <input
              id="farmer-name"
              type="text"
              placeholder="Contoh: Pak Hendra Wijaya (Poktan Cikajang)"
              value={farmerName}
              disabled={readOnly}
              onChange={(e) => setFarmerName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50"
            />
            {errors.farmerName && <p className="text-xs text-red-700 mt-1">{errors.farmerName}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="farmer-commodity" className="block text-xs font-medium text-slate-700 mb-1">
                Komoditas
              </label>
              <select
                id="farmer-commodity"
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
              <label htmlFor="farmer-grade" className="block text-xs font-medium text-slate-700 mb-1">
                Grade
              </label>
              <select
                id="farmer-grade"
                value={grade}
                onChange={(e) => setGrade(e.target.value as QualityGrade)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {QUALITY_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="farmer-stock" className="block text-xs font-medium text-slate-700 mb-1">
                Stok (kg)
              </label>
              <input
                id="farmer-stock"
                type="number"
                min="10"
                step="10"
                value={stockKg}
                onChange={(e) => setStockKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.stockKg && <p className="text-xs text-red-700 mt-1">{errors.stockKg}</p>}
            </div>

            <div>
              <label htmlFor="farmer-price" className="block text-xs font-medium text-slate-700 mb-1">
                Harga Harapan (Rp/kg)
              </label>
              <input
                id="farmer-price"
                type="number"
                min="1000"
                step="500"
                value={expectedPricePerKg}
                onChange={(e) => setExpectedPricePerKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.expectedPricePerKg && (
                <p className="text-xs text-red-700 mt-1">{errors.expectedPricePerKg}</p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <label htmlFor="farmer-location-label" className="block text-xs font-medium text-slate-700">
            Lokasi Lahan
          </label>
          <div className="flex flex-wrap gap-1.5">
            {FARM_LOCATION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setLocationLabel(preset.label);
                  setCoords({ lat: preset.lat, lng: preset.lng });
                }}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                  locationLabel === preset.label
                    ? 'bg-emerald-50 border-emerald-600 text-emerald-900 font-medium'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                }`}
              >
                {preset.label.split(' (')[0]}
              </button>
            ))}
          </div>
          <input
            id="farmer-location-label"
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
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:text-emerald-950"
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            {showMap ? 'Sembunyikan peta' : 'Pilih titik di peta'}
          </button>

          {showMap && (
            <div className="pt-1 space-y-1.5">
              <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </p>
              <LocationPickerMap value={coords} onChange={setCoords} pinColor="farmer" />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting || readOnly}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {readOnly ? 'Khusus Akun Petani' : submitting ? 'Menyimpan...' : 'Simpan Stok Panen'}
        </button>
      </form>

      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Stok Petani Aktif</h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {state.offers.length} data
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Petani</th>
                  <th className="py-2.5 px-4">Komoditas</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Sisa Stok</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {state.offers.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{o.farmerName}</div>
                      <div className="text-slate-500 mt-0.5">{o.location.label}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{o.commodity}</div>
                      <div className="text-slate-500 font-mono tabular-nums mt-0.5 whitespace-nowrap">
                        {o.grade} · {formatIDR(o.expectedPricePerKg)}/kg
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatNumber(o.remainingStockKg, 0)} / {formatNumber(o.initialStockKg, 0)} kg
                    </td>
                    <td className="py-3 px-4 text-right font-medium whitespace-nowrap">
                      <span className={o.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-400'}>
                        {o.status === 'ACTIVE' ? 'Tersedia' : 'Habis'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowReviews((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors"
            aria-expanded={showReviews}
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Reputasi & Ulasan Petani ({state.reviews.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Menjadi bahan pertimbangan AI saat memilih petani terbaik.
              </p>
            </div>
            {showReviews ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showReviews && (
            <div className="divide-y divide-slate-100 border-t border-slate-200">
              {state.reviews.map((rev) => (
                <div key={rev.id} className="px-5 py-3.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{rev.farmerName}</span>
                    <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                      {rev.rating}/5 · Susut {rev.weightShrinkagePercent}%
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {rev.commodity} ({rev.claimedGrade}) · oleh {rev.collectorName}
                  </p>
                  <p className="text-slate-700 leading-relaxed">{rev.conditionNotes}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
