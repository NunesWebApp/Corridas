/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ExternalLink, MapPin, Sparkles, Tag, X } from 'lucide-react';
import {
  computeRouteBoundingBox,
  filterSponsorsNearRoute,
  type GeoSponsorPin,
  type NearbyGeoSponsor,
} from '../utils/gpsTracker';

interface RunRouteSponsorMapProps {
  routeCoords: Array<[number, number]>;
  isTrail?: boolean;
  runLabel?: string;
}

function isSafeLogoUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (
    /^\/[a-zA-Z0-9/_\-.]+$/.test(trimmed) &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('..')
  ) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isSafeActionUrl(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    );
  } catch {
    return false;
  }
}

function getSponsorInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'P';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

/**
 * Builds a Leaflet marker DOM node safely via DOM APIs (zero innerHTML interpolation)
 * to prevent any script/HTML injection from sponsor metadata.
 */
function createSafeSponsorPinElement(sponsor: NearbyGeoSponsor): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.style.width = '40px';
  wrapper.style.height = '40px';
  wrapper.style.borderRadius = '9999px';
  wrapper.style.background = '#ffffff';
  wrapper.style.border = '2.5px solid #2563eb';
  wrapper.style.boxShadow = '0 6px 14px rgba(15, 23, 42, 0.28)';
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.overflow = 'hidden';
  wrapper.style.cursor = 'pointer';
  wrapper.setAttribute('role', 'button');
  wrapper.setAttribute('aria-label', `Ver oferta de ${sponsor.nome}`);

  if (isSafeLogoUrl(sponsor.logoUrl)) {
    const img = document.createElement('img');
    img.src = sponsor.logoUrl;
    img.alt = sponsor.nome;
    img.style.width = '30px';
    img.style.height = '30px';
    img.style.objectFit = 'contain';
    img.style.borderRadius = '9999px';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      wrapper.textContent = '';
      const fallback = document.createElement('span');
      fallback.textContent = getSponsorInitials(sponsor.nome);
      fallback.style.fontSize = '11px';
      fallback.style.fontWeight = '800';
      fallback.style.color = '#1d4ed8';
      wrapper.appendChild(fallback);
    };
    wrapper.appendChild(img);
  } else {
    const span = document.createElement('span');
    span.textContent = getSponsorInitials(sponsor.nome);
    span.style.fontSize = '11px';
    span.style.fontWeight = '800';
    span.style.color = '#1d4ed8';
    wrapper.appendChild(span);
  }

  return wrapper;
}

export default function RunRouteSponsorMap({
  routeCoords,
  isTrail = false,
  runLabel,
}: RunRouteSponsorMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const sponsorLayerRef = useRef<L.LayerGroup | null>(null);

  const [rawSponsors, setRawSponsors] = useState<GeoSponsorPin[]>([]);
  const [selectedSponsor, setSelectedSponsor] = useState<NearbyGeoSponsor | null>(null);

  const bbox = useMemo(() => computeRouteBoundingBox(routeCoords), [routeCoords]);

  const nearbySponsors = useMemo(
    () => filterSponsorsNearRoute(rawSponsors, routeCoords),
    [rawSponsors, routeCoords]
  );

  // Fetch active geolocated sponsors silently — failures never block map rendering
  useEffect(() => {
    if (!bbox) {
      setRawSponsors([]);
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      minLat: bbox.minLat.toFixed(6),
      maxLat: bbox.maxLat.toFixed(6),
      minLng: bbox.minLng.toFixed(6),
      maxLng: bbox.maxLng.toFixed(6),
      paddingMeters: '2500',
    });

    void (async () => {
      try {
        const res = await fetch(`/api/sponsors/geo?${params.toString()}`, {
          method: 'GET',
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok?: boolean; sponsors?: GeoSponsorPin[] };
        if (Array.isArray(data?.sponsors)) {
          setRawSponsors(data.sponsors);
        }
      } catch {
        // Silent fallback: keep rendering the route map normally with no sponsors
      }
    })();

    return () => {
      controller.abort();
    };
  }, [bbox]);

  // Initialize Leaflet street map + route polyline
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || routeCoords.length < 2) return;

    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
    });
    mapInstanceRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const routeColor = isTrail ? '#059669' : '#f97316';

    // Crisp white casing under main polyline for legibility over street labels
    L.polyline(routeCoords, {
      color: '#ffffff',
      weight: 7,
      opacity: 0.85,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    const mainLine = L.polyline(routeCoords, {
      color: routeColor,
      weight: 4,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    // Start (emerald) & Finish (navy/amber) markers
    L.circleMarker(routeCoords[0], {
      radius: 6,
      fillColor: '#10b981',
      color: '#ffffff',
      weight: 2.5,
      fillOpacity: 1,
    })
      .bindTooltip('Largada', { direction: 'top', offset: [0, -6] })
      .addTo(map);

    L.circleMarker(routeCoords[routeCoords.length - 1], {
      radius: 6,
      fillColor: '#0f172a',
      color: '#f59e0b',
      weight: 2.5,
      fillOpacity: 1,
    })
      .bindTooltip('Chegada', { direction: 'top', offset: [0, -6] })
      .addTo(map);

    sponsorLayerRef.current = L.layerGroup().addTo(map);

    const bounds = mainLine.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16 });
    }

    // Ensure proper tile sizing inside animated modal
    const resizeTimer = window.setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        // Ignore if unmounted
      }
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      sponsorLayerRef.current = null;
      mapInstanceRef.current = null;
      map.remove();
    };
  }, [routeCoords, isTrail]);

  // Render Haversine-filtered sponsor logo pins onto the Leaflet layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layer = sponsorLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (nearbySponsors.length === 0) return;

    for (const sponsor of nearbySponsors) {
      const iconEl = createSafeSponsorPinElement(sponsor);
      const customIcon = L.divIcon({
        html: iconEl,
        className: 'geo-sponsor-leaflet-pin',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });

      const marker = L.marker([sponsor.lat, sponsor.lng], {
        icon: customIcon,
        title: sponsor.nome,
      });

      marker.on('click', () => {
        setSelectedSponsor(sponsor);
      });

      marker.addTo(layer);
    }
  }, [nearbySponsors]);

  if (routeCoords.length < 2) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-600 inline-flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 text-sky-600" />
          Mapa do Percurso
        </span>
        {nearbySponsors.length > 0 && (
          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1">
            <Tag className="w-3 h-3" />
            {nearbySponsors.length}{' '}
            {nearbySponsors.length === 1 ? 'parceiro no trajeto' : 'parceiros no trajeto'}
          </span>
        )}
      </div>

      <div className="relative rounded-2xl overflow-hidden border border-slate-200 shadow-xs bg-slate-100">
        <div
          ref={mapContainerRef}
          className="w-full h-52 z-0"
          aria-label="Mapa interativo do percurso registrado"
        />
      </div>

      {nearbySponsors.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {nearbySponsors.map((sponsor) => (
            <button
              key={sponsor.id}
              type="button"
              onClick={() => setSelectedSponsor(sponsor)}
              className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-50/90 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold text-blue-900 transition-colors cursor-pointer"
            >
              {isSafeLogoUrl(sponsor.logoUrl) ? (
                <img
                  src={sponsor.logoUrl}
                  alt={sponsor.nome}
                  className="w-4 h-4 rounded-full object-contain bg-white border border-blue-100"
                />
              ) : (
                <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-extrabold inline-flex items-center justify-center">
                  {getSponsorInitials(sponsor.nome)}
                </span>
              )}
              <span className="truncate max-w-[140px]">{sponsor.nome}</span>
              <span className="text-[9.5px] font-semibold text-blue-600">
                ({sponsor.closestDistanceMeters}m)
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Sponsor Offer Modal opened when clicking a map pin */}
      {selectedSponsor && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="geo-sponsor-offer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedSponsor(null);
          }}
        >
          <div className="bg-white w-full max-w-sm rounded-3xl border border-slate-200 shadow-2xl p-5 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {isSafeLogoUrl(selectedSponsor.logoUrl) ? (
                  <div className="w-12 h-12 rounded-2xl border border-slate-200 bg-white p-1.5 flex items-center justify-center shrink-0 shadow-xs">
                    <img
                      src={selectedSponsor.logoUrl}
                      alt={selectedSponsor.nome}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white font-black text-sm flex items-center justify-center shrink-0 shadow-xs">
                    {getSponsorInitials(selectedSponsor.nome)}
                  </div>
                )}
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-blue-600">
                    <Sparkles className="w-3 h-3" />
                    Benefício do Trajeto
                  </span>
                  <h3
                    id="geo-sponsor-offer-title"
                    className="text-sm font-black text-slate-900 truncate"
                  >
                    {selectedSponsor.nome}
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-500">
                    A {selectedSponsor.closestDistanceMeters} m da sua rota
                    {runLabel ? ` • ${runLabel}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSponsor(null)}
                aria-label="Fechar oferta do patrocinador"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-blue-50/80 border border-blue-200/80 p-3.5 space-y-1.5">
              <div className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>{selectedSponsor.tituloOferta}</span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {selectedSponsor.descricaoOferta}
              </p>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSelectedSponsor(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
              >
                Fechar
              </button>
              {isSafeActionUrl(selectedSponsor.linkAcao) && (
                <a
                  href={selectedSponsor.linkAcao}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  <span>Aproveitar Oferta</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
