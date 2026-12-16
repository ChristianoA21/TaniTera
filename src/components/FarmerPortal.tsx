import { FormEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  AppDatabaseState,
  CommodityType,
  COMMODITIES,
  FARM_LOCATION_PRESETS,
  QUALITY_GRADES,
  QualityGrade,
} from '../domain/types';
import { formatIDR, formatNumber, validateFarmerOfferInput } from '../domain/matchmaking';
import { LocationPickerMap } from './AgriMap';
import { DualRateCardView } from './DualRateCardView';

interface FarmerPortalProps {
  state: AppDatabaseState;
  busyTxId: string | null;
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

export function FarmerPortal({
  state,
  busyTxId,
  onCreateOffer,
  onDecision,
  onAdvanceStatus,
  onSubmitReview,
}: FarmerPortalProps) {
  const [farmerName, setFarmerName] = useState('');
  const [commodity, setCommodity] = useState<CommodityType>('Cabai Merah');
  const [stockKg, setStockKg] = useState('900');
  const [expectedPricePerKg, setExpectedPricePerKg] = useState('32500');
  const [grade, setGrade] = useState<QualityGrade>('Grade A');
  const [locationLabel, setLocationLabel] = useState(FARM_LOCATION_PRESETS[0].label);
  const [coords, setCoords] = useState({
    lat: FARM_LOCATION_PRESETS[0].lat,
    lng: FARM_LOCATION_PRESETS[0].lng,
  });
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
        `Penawaran ${payload.commodity} (${formatNumber(payload.stockKg, 0)} kg) berhasil disimpan ke database aktif.`
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* FR-1.1 Input Penawaran Petani */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Input Penawaran Hasil Panen (FR-1.1)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Masukkan stok komoditas, harga jual harapan, grade panen, dan titik koordinat lahan.
            </p>
          </div>

          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
              {successMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="farmer-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nama Petani / Kelompok Tani
              </label>
              <input
                id="farmer-name"
                type="text"
                placeholder="Contoh: Pak Slamet (Poktan Dieng)"
                value={farmerName}
                onChange={(e) => setFarmerName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.farmerName && <p className="text-xs text-red-700 mt-1">{errors.farmerName}</p>}
            </div>

            <div>
              <label htmlFor="farmer-commodity" className="block text-xs font-medium text-slate-700 mb-1">
                Jenis Komoditas
              </label>
              <select
                id="farmer-commodity"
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
              <label htmlFor="farmer-grade" className="block text-xs font-medium text-slate-700 mb-1">
                Grade Kualitas Panen
              </label>
              <select
                id="farmer-grade"
                value={grade}
                onChange={(e) => setGrade(e.target.value as QualityGrade)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {QUALITY_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="farmer-stock" className="block text-xs font-medium text-slate-700 mb-1">
                Jumlah Stok Tersedia (kg)
              </label>
              <input
                id="farmer-stock"
                type="number"
                min="10"
                step="10"
                value={stockKg}
                onChange={(e) => setStockKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.stockKg && <p className="text-xs text-red-700 mt-1">{errors.stockKg}</p>}
            </div>

            <div>
              <label htmlFor="farmer-price" className="block text-xs font-medium text-slate-700 mb-1">
                Harga Jual Harapan (IDR / kg)
              </label>
              <input
                id="farmer-price"
                type="number"
                min="1000"
                step="500"
                value={expectedPricePerKg}
                onChange={(e) => setExpectedPricePerKg(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {errors.expectedPricePerKg && (
                <p className="text-xs text-red-700 mt-1">{errors.expectedPricePerKg}</p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="farmer-location-label" className="text-xs font-medium text-slate-700">
                Lokasi Lahan (Pilih Sentra atau Klik Peta)
              </label>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
              </span>
            </div>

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
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {errors.locationLabel && (
              <p className="text-xs text-red-700">{errors.locationLabel}</p>
            )}
            {errors.location && <p className="text-xs text-red-700">{errors.location}</p>}

            <LocationPickerMap value={coords} onChange={setCoords} pinColor="farmer" />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            {submitting ? 'Menyimpan Penawaran...' : 'Publikasikan Penawaran Stok'}
          </button>
        </form>

        {/* Active Inventory + Historical Reputation */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Inventaris Penawaran Petani</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Stok berkurang secara atomik saat kedua belah pihak menyetujui Rate Card (DEAL).
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Petani</th>
                    <th className="py-2.5 px-4">Komoditas</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Sisa / Awal</th>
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
                        <span className={o.status === 'ACTIVE' ? 'text-emerald-700' : 'text-slate-500'}>
                          {o.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Rekam Jejak Ulasan Kualitas Historis Petani
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Dipanggil oleh Agen AI melalui tool get_farmer_quality_history pada setiap pencocokan.
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {state.reviews.map((rev) => (
                <div key={rev.id} className="p-4 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{rev.farmerName}</span>
                    <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                      Rating {rev.rating}/5 · Susut {rev.weightShrinkagePercent}%
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {rev.commodity} ({rev.claimedGrade}) · Diulas oleh {rev.collectorName}
                  </p>
                  <p className="text-slate-700 leading-relaxed">{rev.conditionNotes}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <DualRateCardView
        transactions={state.transactions}
        reviews={state.reviews}
        viewMode="farmer"
        busyTxId={busyTxId}
        onDecision={onDecision}
        onAdvanceStatus={onAdvanceStatus}
        onSubmitReview={onSubmitReview}
      />
    </div>
  );
}
