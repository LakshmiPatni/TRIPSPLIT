'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Compass, ExternalLink, Layers, Maximize2 } from 'lucide-react';
import type { MemberLocationItem, WorkspaceStop } from './types';

interface LiveRouteMapProps {
  stops: WorkspaceStop[];
  memberLocations: MemberLocationItem[];
  activeStopId: string | null;
  onSelectStop: (stop: WorkspaceStop) => void;
  onClearFocus?: () => void;
}

type MapTheme = 'voyager' | 'minimal' | 'midnight';

const TILE_THEMES: Record<
  MapTheme,
  { label: string; url: string; attribution: string; routeColor: string; haloColor: string }
> = {
  voyager: {
    label: 'Modern',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &amp; OpenStreetMap contributors',
    routeColor: '#4f46e5',
    haloColor: '#818cf8',
  },
  minimal: {
    label: 'Minimal',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    routeColor: '#0d9488',
    haloColor: '#5eead4',
  },
  midnight: {
    label: 'Night',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    routeColor: '#818cf8',
    haloColor: '#6366f1',
  },
};

declare global {
  interface Window {
    google?: {
      maps?: {
        Map: new (
          el: HTMLElement,
          opts: { center: { lat: number; lng: number }; zoom: number },
        ) => unknown;
        Marker: new (opts: {
          position: { lat: number; lng: number };
          map: unknown;
          title?: string;
          label?: string;
        }) => { addListener: (ev: string, fn: () => void) => void };
        Polyline: new (opts: {
          path: { lat: number; lng: number }[];
          geodesic: boolean;
          strokeColor: string;
          strokeWeight: number;
          map: unknown;
        }) => unknown;
      };
    };
  }
}

function buildGoogleMapsDirectionsUrl(stops: WorkspaceStop[]): string | null {
  if (stops.length < 2) return null;
  const origin = encodeURIComponent(stops[0].name);
  const destination = encodeURIComponent(stops[stops.length - 1].name);
  const waypoints = stops
    .slice(1, -1)
    .map((s) => encodeURIComponent(s.name))
    .join('|');
  const base = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}`;
  return waypoints ? `${base}&waypoints=${waypoints}` : base;
}

export default function LiveRouteMap({
  stops,
  memberLocations,
  activeStopId,
  onSelectStop,
  onClearFocus,
}: LiveRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  const lastRouteSigRef = useRef<string>('');
  const onSelectStopRef = useRef(onSelectStop);
  onSelectStopRef.current = onSelectStop;

  const [theme, setTheme] = useState<MapTheme>(() =>
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'midnight'
      : 'voyager',
  );

  useEffect(() => {
    const onAppTheme = (e: Event) => {
      const next = (e as CustomEvent<'light' | 'dark'>).detail;
      setTheme(next === 'dark' ? 'midnight' : 'voyager');
    };
    window.addEventListener('tripsplit-theme', onAppTheme);
    return () => window.removeEventListener('tripsplit-theme', onAppTheme);
  }, []);

  const googleKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || '';

  const mappedStops = useMemo(
    () => stops.filter((s) => s.latitude !== null && s.longitude !== null),
    [stops],
  );
  const hasMapContent = mappedStops.length > 0 || memberLocations.length > 0;

  // Google Maps optional path
  useEffect(() => {
    if (!googleKey || !containerRef.current) return;
    let cancelled = false;

    const renderGoogleMap = () => {
      if (cancelled || !containerRef.current || !window.google?.maps) return;
      const gm = window.google.maps;
      const focused = activeStopId
        ? mappedStops.find((s) => s.id === activeStopId) ?? null
        : null;
      const anchor = focused ?? mappedStops[0] ?? null;
      const center =
        anchor && anchor.latitude !== null && anchor.longitude !== null
          ? { lat: anchor.latitude, lng: anchor.longitude }
          : { lat: 20.5937, lng: 78.9629 };
      const map = new gm.Map(containerRef.current, {
        center,
        zoom: focused ? 10 : 6,
      });

      const path = mappedStops.map((s) => ({
        lat: s.latitude!,
        lng: s.longitude!,
      }));
      if (path.length >= 2) {
        new gm.Polyline({
          path,
          geodesic: true,
          strokeColor: '#4f46e5',
          strokeWeight: 4,
          map,
        });
      }
      mappedStops.forEach((s, idx) => {
        const marker = new gm.Marker({
          position: { lat: s.latitude!, lng: s.longitude! },
          map,
          title: s.name,
          label: String(idx + 1),
        });
        marker.addListener('click', () => onSelectStopRef.current(s));
      });
      memberLocations.forEach((loc) => {
        new gm.Marker({
          position: { lat: loc.latitude, lng: loc.longitude },
          map,
          title: `${loc.displayName}: ${loc.statusNote}`,
        });
      });
    };

    if (window.google?.maps) {
      renderGoogleMap();
    } else {
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(googleKey)}`;
      script.async = true;
      script.onload = renderGoogleMap;
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
    };
  }, [googleKey, mappedStops, memberLocations, activeStopId]);

  // 1. Initialize Leaflet map instance once (prevents map teardown & zoom snap-back on stop selection)
  useEffect(() => {
    if (googleKey || !hasMapContent) return;
    const el = containerRef.current;
    if (!el) return;

    if (leafletMapRef.current) {
      leafletMapRef.current.remove();
      leafletMapRef.current = null;
    }

    const map = L.map(el, {
      center: [26.5, 75.2],
      zoom: 6,
      scrollWheelZoom: false,
      zoomControl: true,
    });
    leafletMapRef.current = map;
    overlayLayerRef.current = L.layerGroup().addTo(map);
    lastRouteSigRef.current = '';

    return () => {
      map.remove();
      leafletMapRef.current = null;
      tileLayerRef.current = null;
      overlayLayerRef.current = null;
      lastRouteSigRef.current = '';
    };
  }, [googleKey, hasMapContent]);

  // 2. Swap tile layer cleanly when theme changes
  useEffect(() => {
    if (googleKey || !hasMapContent) return;
    const map = leafletMapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const activeTheme = TILE_THEMES[theme];
    tileLayerRef.current = L.tileLayer(activeTheme.url, {
      attribution: activeTheme.attribution,
      maxZoom: 18,
    }).addTo(map);
  }, [googleKey, theme, hasMapContent]);

  // 3. Draw route polyline, stop markers, and live member pins without resetting zoom on activeStopId changes
  useEffect(() => {
    if (googleKey) return;
    const map = leafletMapRef.current;
    const overlay = overlayLayerRef.current;
    if (!map || !overlay) return;

    overlay.clearLayers();
    const activeTheme = TILE_THEMES[theme];
    const boundsPoints: [number, number][] = [];

    if (mappedStops.length >= 2) {
      const latlngs = mappedStops.map(
        (s) => [s.latitude!, s.longitude!] as [number, number],
      );
      L.polyline(latlngs, {
        color: activeTheme.haloColor,
        weight: 10,
        opacity: 0.25,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(overlay);

      L.polyline(latlngs, {
        color: activeTheme.routeColor,
        weight: 3.5,
        opacity: 0.95,
        dashArray: '8 8',
        lineCap: 'round',
      }).addTo(overlay);
    }

    mappedStops.forEach((stop, idx) => {
      const pos: [number, number] = [stop.latitude!, stop.longitude!];
      boundsPoints.push(pos);
      const isActive = stop.id === activeStopId;
      const isDimmed = Boolean(activeStopId) && !isActive;
      const isOrigin = idx === 0;
      const isFinal = idx === mappedStops.length - 1 && mappedStops.length > 1;
      const badgeBg = isActive
        ? '#4f46e5'
        : isOrigin
          ? '#0d9488'
          : isFinal
            ? '#0284c7'
            : '#6366f1';

      const closeToPrev = mappedStops.slice(0, idx).some((prev) => {
        const dLat = Math.abs((prev.latitude ?? 0) - pos[0]);
        const dLng = Math.abs((prev.longitude ?? 0) - pos[1]);
        return dLat < 0.5 && dLng < 0.5;
      });
      const labelTranslate = closeToPrev
        ? 'translate(-112%, 22%)'
        : 'translate(10px, -50%)';

      const icon = L.divIcon({
        className: 'custom-stop-pill',
        html: `<div style="position:relative;width:0;height:0;opacity:${isDimmed ? 0.55 : 1};transition:opacity 0.2s ease;">
          <span class="${isActive ? 'map-pin-active' : ''}" style="position:absolute;left:-7px;top:-7px;width:14px;height:14px;border-radius:999px;background:${badgeBg};border:2.5px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.35);"></span>
          <div style="position:absolute;left:0;top:0;transform:${labelTranslate};display:inline-flex;align-items:center;gap:5px;padding:3px 9px 3px 4px;border-radius:999px;background:${
            theme === 'midnight' ? 'rgba(17,24,39,0.94)' : 'rgba(255,255,255,0.96)'
          };border:${isActive ? '2px' : '1.5px'} solid ${badgeBg};box-shadow:0 4px 12px rgba(15,23,42,${
            isActive ? '0.28' : '0.16'
          });white-space:nowrap;cursor:pointer;">
            <span style="width:18px;height:18px;border-radius:999px;background:${badgeBg};color:#fff;font-weight:800;font-size:10px;display:inline-flex;align-items:center;justify-content:center;">${
              idx + 1
            }</span>
            <span style="font-weight:700;font-size:11px;color:${
              theme === 'midnight' ? '#f8fafc' : '#0f172a'
            };">${stop.name}</span>
          </div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker(pos, {
        icon,
        zIndexOffset: isActive ? 900 : 100 + idx,
      }).addTo(overlay);

      marker.bindPopup(
        `<div style="min-width:160px;">
          <div style="font-weight:800;font-size:0.95rem;margin-bottom:4px;">${idx + 1}. ${stop.name}</div>
          <div style="color:var(--text-muted);font-size:0.8rem;">${
            stop.travelModeToNext
              ? `Next leg: <strong>${stop.travelModeToNext}</strong>`
              : 'Final destination'
          }</div>
          ${
            stop.notes
              ? `<div style="margin-top:6px;font-size:0.78rem;opacity:0.88;">${stop.notes.slice(0, 90)}${
                  stop.notes.length > 90 ? '…' : ''
                }</div>`
              : ''
          }
        </div>`,
      );
      marker.on('click', () => {
        onSelectStopRef.current(stop);
      });
    });

    memberLocations.forEach((loc, idx) => {
      const pos: [number, number] = [loc.latitude, loc.longitude];
      boundsPoints.push(pos);
      const initials = loc.displayName
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

      const yOffset = -26 - idx * 24;
      const icon = L.divIcon({
        className: 'custom-member-pin',
        html: `<div style="position:relative;width:0;height:0;">
          <div style="position:absolute;left:0;top:${yOffset}px;transform:translate(-50%,0);display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:#0f172a;color:#fff;font-weight:700;font-size:10.5px;white-space:nowrap;border:1.5px solid #14b8a6;box-shadow:0 4px 12px rgba(15,23,42,0.35);">
            <span style="width:6px;height:6px;border-radius:999px;background:#14b8a6;display:inline-block;"></span>
            <span>${initials}</span>
            ${loc.etaMinutes !== null ? `<span style="color:#5eead4;">• ${loc.etaMinutes}m</span>` : ''}
          </div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker(pos, { icon, zIndexOffset: 500 + idx }).addTo(overlay);
      marker.bindPopup(
        `<div><strong>${loc.displayName}</strong><div style="margin-top:3px;color:var(--text-muted);">${
          loc.statusNote
        }</div>${
          loc.etaMinutes !== null
            ? `<div style="margin-top:4px;color:var(--accent);font-weight:700;">ETA: ${
                loc.etaMinutes === 0 ? 'Arrived' : `${loc.etaMinutes} mins away`
              }</div>`
            : ''
        }</div>`,
      );
    });

    if (boundsPoints.length >= 2) {
      boundsRef.current = L.latLngBounds(boundsPoints);
    } else {
      boundsRef.current = null;
    }

    const routeSig = mappedStops.map((s) => `${s.id}:${s.latitude}:${s.longitude}`).join('|');
    if (routeSig !== lastRouteSigRef.current) {
      lastRouteSigRef.current = routeSig;
      if (boundsRef.current) {
        map.fitBounds(boundsRef.current, { padding: [55, 55] });
      } else if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 10);
      }
    }
  }, [googleKey, theme, mappedStops, memberLocations, activeStopId]);

  // 4. Smoothly fly to selected stop (or back to full route when cleared)
  useEffect(() => {
    if (googleKey) return;
    const map = leafletMapRef.current;
    if (!map) return;

    if (activeStopId) {
      const target = mappedStops.find((s) => s.id === activeStopId);
      if (target && target.latitude !== null && target.longitude !== null) {
        map.flyTo([target.latitude, target.longitude], 10, { duration: 0.55 });
      }
    } else if (boundsRef.current) {
      map.flyToBounds(boundsRef.current, { padding: [55, 55], duration: 0.55 });
    }
  }, [googleKey, activeStopId, mappedStops]);

  function focusStopOnMap(stop: WorkspaceStop) {
    onSelectStop(stop);
    if (leafletMapRef.current && stop.latitude !== null && stop.longitude !== null) {
      leafletMapRef.current.flyTo([stop.latitude, stop.longitude], 10, { duration: 0.55 });
    }
  }

  function fitFullRoute() {
    onClearFocus?.();
    if (leafletMapRef.current && boundsRef.current) {
      leafletMapRef.current.flyToBounds(boundsRef.current, { padding: [55, 55], duration: 0.55 });
    }
  }

  const activeStop = activeStopId
    ? mappedStops.find((s) => s.id === activeStopId) ?? null
    : null;
  const googleMapsUrl = buildGoogleMapsDirectionsUrl(stops);

  return (
    <div className="card stack" style={{ gap: 12, padding: 16 }}>
      {/* Map Header & Theme Switcher */}
      <div className="between" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              background: 'linear-gradient(135deg, #4f46e5, #0d9488)',
              color: '#fff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Compass size={16} />
          </span>
          <div>
            <strong style={{ fontSize: '1rem' }}>
              Live Interactive Route Map{activeStop ? ` — ${activeStop.name}` : ''}
            </strong>
            <div className="soft" style={{ fontSize: '0.76rem' }}>
              {activeStop
                ? `Focused on ${activeStop.name} • ${memberLocations.length} live check-in${
                    memberLocations.length === 1 ? '' : 's'
                  } here`
                : `${mappedStops.length} plotted stops • ${Math.max(0, mappedStops.length - 1)} legs${
                    memberLocations.length > 0 ? ` • ${memberLocations.length} live squad pins` : ''
                  }`}
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: 6 }}>
          {!googleKey && (
            <div className="row" style={{ gap: 4 }}>
              <Layers size={14} color="var(--text-soft)" />
              {(['voyager', 'minimal', 'midnight'] as MapTheme[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`btn btn-sm ${theme === t ? 'btn-primary' : ''}`}
                  style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                  onClick={() => setTheme(t)}
                >
                  {TILE_THEMES[t].label}
                </button>
              ))}
            </div>
          )}

          {mappedStops.length >= 2 && !googleKey && (
            <button type="button" className="btn btn-sm" onClick={fitFullRoute}>
              <Maximize2 size={13} /> Fit Route
            </button>
          )}

          {googleMapsUrl && (
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-sm btn-accent"
            >
              Google Maps <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>

      {/* Quick Stop Jump Pills */}
      {mappedStops.length > 0 && (
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${activeStopId === null ? 'btn-primary' : ''}`}
            style={{ borderRadius: 999, padding: '4px 11px', fontSize: '0.78rem' }}
            onClick={fitFullRoute}
          >
            All Stops
          </button>
          {mappedStops.map((s, idx) => {
            const active = s.id === activeStopId;
            return (
              <button
                key={s.id}
                type="button"
                className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                style={{ borderRadius: 999, padding: '4px 11px', fontSize: '0.78rem' }}
                onClick={() => focusStopOnMap(s)}
              >
                {idx + 1}. {s.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Map Canvas */}
      {!hasMapContent ? (
        <div className="card-subtle" style={{ textAlign: 'center', padding: 32 }}>
          <p className="muted" style={{ margin: 0 }}>
            Add stops with city names (e.g. Jaipur, Pushkar, Goa, Manali) to see them plotted on
            the live map.
          </p>
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`map-theme-${theme}`}
          style={{
            width: '100%',
            height: 390,
            borderRadius: 16,
            overflow: 'hidden',
            border: '1px solid var(--border)',
            boxShadow: 'inset 0 0 0 1px rgba(15, 23, 42, 0.04)',
            zIndex: 1,
          }}
        />
      )}
    </div>
  );
}
