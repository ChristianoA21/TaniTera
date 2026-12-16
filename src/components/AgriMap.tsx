import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { CollectorDemand, Coordinates, FarmerOffer, Transaction } from '../domain/types';
import { formatIDR, formatNumber } from '../domain/matchmaking';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const JAVA_CENTER = { lat: -7.05, lng: 108.9 };

/**
 * Decodes a Google encoded polyline string into LatLngLiteral array
 * so matched road routes can be rendered immediately without extra API quota.
 */
function decodePolyline(encoded: string): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

interface RouteOverlayProps {
  origin: Coordinates;
  destination: Coordinates;
  encodedPolyline?: string;
}

function MatchedRouteOverlay({ origin, destination, encodedPolyline }: RouteOverlayProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const polylineRef = useRef<{ setMap: (target: unknown) => void } | null>(null);

  const originKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
  const destKey = `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;
  const polyKey = encodedPolyline || '';

  useEffect(() => {
    if (!map || !mapsLib) return;

    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }

    const path = polyKey
      ? decodePolyline(polyKey)
      : [
          { lat: origin.lat, lng: origin.lng },
          { lat: destination.lat, lng: destination.lng },
        ];

    const line = new mapsLib.Polyline({
      path,
      geodesic: !polyKey,
      strokeColor: '#15803d',
      strokeOpacity: 0.9,
      strokeWeight: 4,
    });

    line.setMap(map);
    polylineRef.current = line;

    return () => {
      if (polylineRef.current) {
        polylineRef.current.setMap(null);
        polylineRef.current = null;
      }
    };
  }, [map, mapsLib, originKey, destKey, polyKey, origin.lat, origin.lng, destination.lat, destination.lng]);

  return null;
}

interface OverviewLogisticsMapProps {
  offers: FarmerOffer[];
  demands: CollectorDemand[];
  highlightedTransaction?: Transaction | null;
}

export function OverviewLogisticsMap({
  offers,
  demands,
  highlightedTransaction,
}: OverviewLogisticsMapProps) {
  const [selectedPin, setSelectedPin] = useState<{
    type: 'offer' | 'demand';
    title: string;
    subtitle: string;
    detail: string;
    position: { lat: number; lng: number };
  } | null>(null);

  const activeOffers = offers.filter((o) => o.status === 'ACTIVE' && o.remainingStockKg > 0);
  const activeDemands = demands.filter((d) => d.status === 'ACTIVE' && d.remainingNeededKg > 0);

  const matchedOffer = highlightedTransaction
    ? offers.find((o) => o.id === highlightedTransaction.offerId)
    : undefined;
  const matchedDemand = highlightedTransaction
    ? demands.find((d) => d.id === highlightedTransaction.demandId)
    : undefined;

  if (!MAPS_API_KEY || MAPS_API_KEY === 'MY_GOOGLE_MAPS_API_KEY') {
    return (
      <div className="h-[380px] w-full rounded-lg border border-slate-200 bg-slate-100 p-6 flex flex-col justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-900">Peta Logistik Sentra Panen & Gudang</p>
          <p className="text-xs text-slate-600 mt-1">
            Menampilkan {activeOffers.length} lahan aktif dan {activeDemands.length} gudang pengepul.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {activeOffers.slice(0, 3).map((o) => (
            <div key={o.id} className="bg-white border border-slate-200 rounded p-3">
              <div className="font-medium text-emerald-800">{o.farmerName}</div>
              <div className="text-slate-600 mt-0.5">{o.location.label}</div>
              <div className="font-mono text-slate-500 mt-1 tabular-nums">
                {o.location.lat.toFixed(4)}, {o.location.lng.toFixed(4)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="h-[380px] w-full rounded-lg overflow-hidden border border-slate-200 relative">
        <APIProvider apiKey={MAPS_API_KEY} language="id" region="ID">
          <GoogleMap
            defaultCenter={JAVA_CENTER}
            defaultZoom={7}
            mapId="DEMO_MAP_ID"
            gestureHandling="greedy"
            fullscreenControl={false}
            streetViewControl={false}
            mapTypeControl={false}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            {activeOffers.map((offer) => (
              <AdvancedMarker
                key={offer.id}
                position={{ lat: offer.location.lat, lng: offer.location.lng }}
                title={`Lahan: ${offer.farmerName}`}
                onClick={() =>
                  setSelectedPin({
                    type: 'offer',
                    title: offer.farmerName,
                    subtitle: `${offer.commodity} · ${offer.grade}`,
                    detail: `Stok ${formatNumber(offer.remainingStockKg, 0)} kg · Harapan ${formatIDR(offer.expectedPricePerKg)}/kg`,
                    position: { lat: offer.location.lat, lng: offer.location.lng },
                  })
                }
              >
                <Pin background="#15803d" borderColor="#14532d" glyphColor="#ffffff" />
              </AdvancedMarker>
            ))}

            {activeDemands.map((demand) => (
              <AdvancedMarker
                key={demand.id}
                position={{ lat: demand.location.lat, lng: demand.location.lng }}
                title={`Gudang: ${demand.collectorName}`}
                onClick={() =>
                  setSelectedPin({
                    type: 'demand',
                    title: demand.collectorName,
                    subtitle: `Cari ${demand.commodity} · Min. ${demand.minGrade}`,
                    detail: `Butuh ${formatNumber(demand.remainingNeededKg, 0)} kg · Maks. ${formatIDR(demand.maxPricePerKg)}/kg`,
                    position: { lat: demand.location.lat, lng: demand.location.lng },
                  })
                }
              >
                <Pin background="#d97706" borderColor="#92400e" glyphColor="#ffffff" />
              </AdvancedMarker>
            ))}

            {matchedOffer && matchedDemand && highlightedTransaction && (
              <MatchedRouteOverlay
                origin={matchedOffer.location}
                destination={matchedDemand.location}
                encodedPolyline={highlightedTransaction.routeFuel.encodedPolyline}
              />
            )}

            {selectedPin && (
              <InfoWindow
                position={selectedPin.position}
                onCloseClick={() => setSelectedPin(null)}
              >
                <div className="p-1 max-w-[230px]">
                  <div className="text-xs font-semibold text-slate-900">{selectedPin.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">{selectedPin.subtitle}</div>
                  <div className="text-xs font-mono text-slate-700 mt-1 tabular-nums">
                    {selectedPin.detail}
                  </div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </APIProvider>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span>Pin Hijau: Lokasi Lahan Petani ({activeOffers.length})</span>
          <span aria-hidden="true">·</span>
          <span>Pin Kuning: Gudang/Pasar Pengepul ({activeDemands.length})</span>
        </div>
        {highlightedTransaction && (
          <span className="font-mono text-emerald-800 tabular-nums">
            Rute Terpilih: {highlightedTransaction.routeFuel.oneWayDistanceKm} km (
            {highlightedTransaction.routeFuel.roundTripDistanceKm} km PP)
          </span>
        )}
      </div>
    </div>
  );
}

interface LocationPickerMapProps {
  value: { lat: number; lng: number };
  onChange: (coords: { lat: number; lng: number }) => void;
  pinColor?: 'farmer' | 'collector';
}

export function LocationPickerMap({
  value,
  onChange,
  pinColor = 'farmer',
}: LocationPickerMapProps) {
  if (!MAPS_API_KEY || MAPS_API_KEY === 'MY_GOOGLE_MAPS_API_KEY') {
    return (
      <div className="h-[220px] w-full rounded-lg border border-slate-200 bg-slate-50 p-4 flex items-center justify-center text-xs text-slate-600">
        Gunakan preset lokasi di atas atau masukkan koordinat GPS secara manual.
      </div>
    );
  }

  return (
    <div className="h-[220px] w-full rounded-lg overflow-hidden border border-slate-200">
      <APIProvider apiKey={MAPS_API_KEY} language="id" region="ID">
        <GoogleMap
          center={{ lat: value.lat, lng: value.lng }}
          defaultZoom={8}
          mapId="DEMO_MAP_ID"
          gestureHandling="greedy"
          fullscreenControl={false}
          streetViewControl={false}
          mapTypeControl={false}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
          onClick={(ev) => {
            const latLng = ev.detail.latLng;
            if (latLng) {
              onChange({
                lat: Math.round(latLng.lat * 10000) / 10000,
                lng: Math.round(latLng.lng * 10000) / 10000,
              });
            }
          }}
        >
          <AdvancedMarker position={{ lat: value.lat, lng: value.lng }}>
            <Pin
              background={pinColor === 'farmer' ? '#15803d' : '#d97706'}
              borderColor={pinColor === 'farmer' ? '#14532d' : '#92400e'}
              glyphColor="#ffffff"
            />
          </AdvancedMarker>
        </GoogleMap>
      </APIProvider>
    </div>
  );
}
