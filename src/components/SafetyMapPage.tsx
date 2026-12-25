import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  Building2,
  Copy,
  ExternalLink,
  Flame,
  Hospital,
  LocateFixed,
  PhoneCall,
  Search,
  Shield,
  ThumbsUp,
} from 'lucide-react';
import {
  DISTRICTS,
  KARACHI_CENTER,
  KARACHI_DISTRICT_LATLON,
} from '../data/safetyData';
import { api } from '../lib/api';
import type {
  FacilityType,
  GeocodedPlace,
  IncidentReport,
  SafetyAlert,
  SafetyFacility,
} from '../types/safety';

interface SafetyMapPageProps {
  facilities: SafetyFacility[];
  reports: IncidentReport[];
  alerts: SafetyAlert[];
  userLocation: { lat: number; lon: number; label: string } | null;
  loadingLive: boolean;
  onSelectCoordinates: (lat: number, lon: number, labelHint?: string) => Promise<void>;
  onDetectGps: () => void;
  onToggleConfirmReport: (reportId: string) => Promise<void>;
  onStartReportAt: (district: string, location: string) => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

type LayerKey = FacilityType | 'hotspots' | 'alerts';

const LAYER_META: {
  key: LayerKey;
  label: string;
  color: string;
}[] = [
  { key: 'police', label: 'Police', color: '#1d4ed8' },
  { key: 'fire', label: 'Fire Stations', color: '#b91c1c' },
  { key: 'hospital', label: 'Hospitals', color: '#15803d' },
  { key: 'shelter', label: 'Shelters', color: '#6d28d9' },
  { key: 'hotspots', label: 'Incident Hotspots', color: '#b45309' },
  { key: 'alerts', label: 'Alert Zones', color: '#dc2626' },
];

const KARACHI_QUICK_AREAS = [
  'Saddar',
  'Clifton',
  'DHA',
  'PECHS',
  'Bahadurabad',
  'Gulshan-e-Iqbal',
  'Gulistan-e-Jauhar',
  'North Nazimabad',
  'Korangi',
  'Malir',
];

type SelectedMarker =
  | { kind: 'facility'; data: SafetyFacility }
  | { kind: 'incident'; data: IncidentReport }
  | { kind: 'alert'; data: SafetyAlert }
  | null;

function createPinIcon(letter: string, color: string, selected: boolean) {
  const size = selected ? 34 : 28;
  const bg = selected ? color : '#ffffff';
  const fg = selected ? '#ffffff' : color;
  const ring = selected ? `0 0 0 5px ${color}33` : '0 2px 6px rgba(15,23,42,0.22)';
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:${fg};border:2.5px solid ${color};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${selected ? 13 : 11}px;box-shadow:${ring};font-family:system-ui,sans-serif;">${letter}</div>`,
  });
}

function safeTooltipNode(text: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

function getFacilityLatLon(f: SafetyFacility): { lat: number; lon: number } | null {
  if (typeof f.lat === 'number' && typeof f.lon === 'number') {
    return { lat: f.lat, lon: f.lon };
  }
  const distCenter = KARACHI_DISTRICT_LATLON[f.district];
  return distCenter ?? null;
}

function getReportLatLon(r: IncidentReport): { lat: number; lon: number } {
  if (typeof r.lat === 'number' && typeof r.lon === 'number') {
    return { lat: r.lat, lon: r.lon };
  }
  return KARACHI_DISTRICT_LATLON[r.district] ?? { lat: KARACHI_CENTER.lat, lon: KARACHI_CENTER.lon };
}

export function SafetyMapPage({
  facilities,
  reports,
  alerts,
  userLocation,
  loadingLive,
  onSelectCoordinates,
  onDetectGps,
  onToggleConfirmReport,
  onStartReportAt,
  onNotify,
}: SafetyMapPageProps) {
  const [activeLayers, setActiveLayers] = useState<LayerKey[]>([
    'police',
    'fire',
    'hospital',
    'shelter',
    'hotspots',
    'alerts',
  ]);
  const [districtFilter, setDistrictFilter] = useState('All Districts');
  const [selected, setSelected] = useState<SelectedMarker>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  // Real city/area search via Nominatim proxy
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const [cityResults, setCityResults] = useState<GeocodedPlace[]>([]);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);

  const centerLat = userLocation?.lat ?? KARACHI_CENTER.lat;
  const centerLon = userLocation?.lon ?? KARACHI_CENTER.lon;

  const toggleLayer = (key: LayerKey) => {
    setActiveLayers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityQuery.trim();
    if (q.length < 2) {
      onNotify('Type a Karachi area or city name to search real nearby emergency stations.');
      return;
    }
    setSearchingCity(true);
    setCityResults([]);
    try {
      const res = await api.searchLocations(q);
      setCityResults(res.places);
      if (res.places.length === 0) {
        onNotify('No matching places found. Try another area or street name.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Location search failed.', 'urgent');
    } finally {
      setSearchingCity(false);
    }
  };

  const chooseCity = async (place: GeocodedPlace) => {
    setCityResults([]);
    const shortLabel = place.name.split(',').slice(0, 2).join(',');
    setCityQuery(shortLabel);
    setSelected(null);
    await onSelectCoordinates(place.lat, place.lon, shortLabel);
  };

  const jumpToKarachiArea = async (area: string) => {
    const coords = KARACHI_DISTRICT_LATLON[area];
    if (!coords) return;
    setDistrictFilter(area);
    setCityQuery(`${area}, Karachi`);
    setSelected(null);
    mapRef.current?.flyTo([coords.lat, coords.lon], 14, { duration: 0.7 });
    await onSelectCoordinates(coords.lat, coords.lon, `${area}, Karachi`);
  };

  const visibleFacilities = useMemo(
    () =>
      facilities.filter((f) => {
        if (!activeLayers.includes(f.type)) return false;
        if (
          districtFilter !== 'All Districts' &&
          f.source === 'db' &&
          f.district !== districtFilter
        ) {
          return false;
        }
        return true;
      }),
    [facilities, activeLayers, districtFilter]
  );

  const visibleReports = useMemo(
    () =>
      reports.filter((r) => {
        if (!activeLayers.includes('hotspots')) return false;
        if (districtFilter !== 'All Districts' && r.district !== districtFilter) return false;
        return true;
      }),
    [reports, activeLayers, districtFilter]
  );

  const visibleAlerts = useMemo(
    () =>
      alerts.filter((a) => {
        if (!activeLayers.includes('alerts')) return false;
        if (
          districtFilter !== 'All Districts' &&
          a.district !== 'All Districts' &&
          a.district !== districtFilter
        ) {
          return false;
        }
        return true;
      }),
    [alerts, activeLayers, districtFilter]
  );

  // Sync activeSelected if an incident's confirmation count updates
  const activeSelected: SelectedMarker = useMemo(() => {
    if (selected?.kind === 'incident') {
      const fresh = reports.find((r) => r.id === selected.data.id);
      return fresh ? { kind: 'incident', data: fresh } : selected;
    }
    if (selected) return selected;
    if (visibleFacilities[0]) return { kind: 'facility', data: visibleFacilities[0] };
    if (visibleReports[0]) return { kind: 'incident', data: visibleReports[0] };
    if (visibleAlerts[0]) return { kind: 'alert', data: visibleAlerts[0] };
    return null;
  }, [selected, reports, visibleFacilities, visibleReports, visibleAlerts]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [centerLat, centerLon],
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    overlayLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      overlayLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter smoothly when userLocation changes
  useEffect(() => {
    if (!mapRef.current || !userLocation) return;
    mapRef.current.flyTo([userLocation.lat, userLocation.lon], 13, { duration: 0.7 });
  }, [userLocation?.lat, userLocation?.lon]);

  // Render dynamic layers safely
  useEffect(() => {
    const group = overlayLayerRef.current;
    if (!group) return;
    group.clearLayers();

    // User location marker + 8 km radius hint
    if (userLocation) {
      L.circle([userLocation.lat, userLocation.lon], {
        radius: 8000,
        color: '#2563eb',
        weight: 1,
        dashArray: '6 6',
        fillColor: '#3b82f6',
        fillOpacity: 0.04,
      }).addTo(group);

      const userPin = L.circleMarker([userLocation.lat, userLocation.lon], {
        radius: 8,
        fillColor: '#2563eb',
        color: '#ffffff',
        weight: 3,
        fillOpacity: 1,
      }).addTo(group);
      userPin.bindTooltip(safeTooltipNode(userLocation.label), { direction: 'top' });
    }

    // Active Alert Zones
    for (const alert of visibleAlerts) {
      const zone =
        KARACHI_DISTRICT_LATLON[alert.district] ?? {
          lat: KARACHI_CENTER.lat,
          lon: KARACHI_CENTER.lon,
        };
      const isCritical = alert.severity === 'Critical';
      const circle = L.circle([zone.lat, zone.lon], {
        radius: alert.district === 'All Districts' ? 6500 : 1800,
        color: isCritical ? '#dc2626' : '#d97706',
        weight: 2,
        dashArray: isCritical ? undefined : '6 5',
        fillColor: isCritical ? '#ef4444' : '#f59e0b',
        fillOpacity: isCritical ? 0.16 : 0.11,
      }).addTo(group);
      circle.bindTooltip(safeTooltipNode(`${alert.severity}: ${alert.title}`), {
        direction: 'center',
      });
      circle.on('click', () => setSelected({ kind: 'alert', data: alert }));
    }

    // Reported Incident Hotspots & Pins
    for (const report of visibleReports) {
      const coords = getReportLatLon(report);
      const count = report.confirmationsCount ?? 0;
      const isUrgent = report.urgency === 'Emergency';
      const color = isUrgent ? '#b91c1c' : '#b45309';

      // Hotspot circle scaled by urgency + community confirmation count
      L.circle([coords.lat, coords.lon], {
        radius: 260 + Math.min(900, count * 110) + (isUrgent ? 220 : 0),
        color,
        weight: 1.5,
        fillColor: isUrgent ? '#ef4444' : '#f59e0b',
        fillOpacity: Math.min(0.42, 0.16 + count * 0.04),
      }).addTo(group);

      const isSelected =
        activeSelected?.kind === 'incident' && activeSelected.data.id === report.id;
      const marker = L.marker([coords.lat, coords.lon], {
        icon: createPinIcon('!', color, isSelected),
      }).addTo(group);
      marker.bindTooltip(
        safeTooltipNode(
          `${report.category} · ${count > 0 ? `${count} confirmed` : report.urgency}`
        ),
        { direction: 'top' }
      );
      marker.on('click', () => setSelected({ kind: 'incident', data: report }));
    }

    // Real Emergency Facilities
    for (const facility of visibleFacilities) {
      const coords = getFacilityLatLon(facility);
      if (!coords) continue;
      const meta = LAYER_META.find((l) => l.key === facility.type) ?? LAYER_META[0];
      const letter =
        facility.type === 'police'
          ? 'P'
          : facility.type === 'fire'
          ? 'F'
          : facility.type === 'hospital'
          ? 'H'
          : 'S';
      const isSelected =
        activeSelected?.kind === 'facility' && activeSelected.data.id === facility.id;

      const marker = L.marker([coords.lat, coords.lon], {
        icon: createPinIcon(letter, meta.color, isSelected),
      }).addTo(group);
      marker.bindTooltip(
        safeTooltipNode(
          `${facility.name}${facility.distanceKm !== undefined ? ` (${facility.distanceKm} km)` : ''}`
        ),
        { direction: 'top' }
      );
      marker.on('click', () => setSelected({ kind: 'facility', data: facility }));
    }

    // Dashed Route Line to selected facility
    if (userLocation && activeSelected?.kind === 'facility') {
      const dest = getFacilityLatLon(activeSelected.data);
      if (dest) {
        L.polyline(
          [
            [userLocation.lat, userLocation.lon],
            [dest.lat, dest.lon],
          ],
          {
            color: '#1d4ed8',
            weight: 3,
            dashArray: '8 6',
            opacity: 0.9,
          }
        ).addTo(group);
      }
    }
  }, [
    visibleFacilities,
    visibleReports,
    visibleAlerts,
    userLocation,
    activeSelected,
  ]);

  const findNearest = (type: FacilityType) => {
    if (!userLocation) {
      onDetectGps();
      return;
    }
    const candidates = facilities.filter((f) => f.type === type);
    if (candidates.length === 0) {
      onNotify(`No ${type} stations found within 8 km of the selected Karachi area.`);
      return;
    }
    const sorted = [...candidates].sort((a, b) => {
      const da = a.distanceKm ?? 999;
      const db = b.distanceKm ?? 999;
      return da - db;
    });
    const best = sorted[0];
    if (!activeLayers.includes(type)) {
      setActiveLayers((prev) => [...prev, type]);
    }
    setDistrictFilter('All Districts');
    setSelected({ kind: 'facility', data: best });
    const coords = getFacilityLatLon(best);
    if (coords && mapRef.current) {
      mapRef.current.flyTo([coords.lat, coords.lon], 14, { duration: 0.6 });
    }
    onNotify(
      `Nearest ${type}: ${best.name}${best.distanceKm !== undefined ? ` (${best.distanceKm} km)` : ''}`,
      'success'
    );
  };

  const copyAddress = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Location copied to clipboard.', 'success');
    } catch {
      onNotify(text);
    }
  };

  const handleConfirm = async (reportId: string) => {
    setConfirmingId(reportId);
    try {
      await onToggleConfirmReport(reportId);
    } finally {
      setConfirmingId(null);
    }
  };

  const renderDetailIcon = (type: FacilityType | 'incident' | 'alert') => {
    const cls = 'h-5 w-5';
    switch (type) {
      case 'police':
        return <Shield className={cls} />;
      case 'fire':
        return <Flame className={cls} />;
      case 'hospital':
        return <Hospital className={cls} />;
      case 'shelter':
        return <Building2 className={cls} />;
      case 'incident':
      case 'alert':
        return <AlertTriangle className={cls} />;
    }
  };

  const directionsHref = (f: SafetyFacility) => {
    const destination =
      typeof f.lat === 'number' && typeof f.lon === 'number'
        ? `${f.lat},${f.lon}`
        : `${f.name}, ${f.address}, Karachi`;
    const origin = userLocation ? `&origin=${userLocation.lat},${userLocation.lon}` : '';
    return `https://www.google.com/maps/dir/?api=1${origin}&destination=${encodeURIComponent(
      destination
    )}`;
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">
            Karachi Live Street Map · OpenStreetMap Tiles
          </p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Karachi Safety & Hotspot Map
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Interactive zoom-and-pan street map of Karachi showing live hospitals, police
            stations, fire brigades, shelters, active alert zones, and verified incident hotspots.
          </p>
        </div>
        <select
          value={districtFilter}
          onChange={(e) => {
            const next = e.target.value;
            setDistrictFilter(next);
            if (next !== 'All Districts' && KARACHI_DISTRICT_LATLON[next]) {
              const c = KARACHI_DISTRICT_LATLON[next];
              mapRef.current?.flyTo([c.lat, c.lon], 13, { duration: 0.6 });
            } else {
              mapRef.current?.flyTo([KARACHI_CENTER.lat, KARACHI_CENTER.lon], 12, {
                duration: 0.6,
              });
            }
          }}
          aria-label="Filter by Karachi area"
          className="self-start rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none sm:self-auto"
        >
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Karachi Search + Quick Areas + GPS */}
      <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <form onSubmit={(e) => void handleCitySearch(e)} className="relative flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                placeholder="Search Karachi area or street (e.g., Clifton Block 5, Saddar, Shahrah-e-Faisal)"
                aria-label="Search Karachi area or city"
                className="w-full rounded-md border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
              {cityResults.length > 0 && (
                <ul className="absolute right-0 left-0 z-[1000] mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {cityResults.map((place) => (
                    <li key={`${place.lat}-${place.lon}`}>
                      <button
                        type="button"
                        onClick={() => void chooseCity(place)}
                        className="w-full cursor-pointer border-b border-slate-100 px-3.5 py-2.5 text-left text-xs text-slate-800 hover:bg-slate-50 last:border-b-0"
                      >
                        {place.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button
              type="submit"
              disabled={searchingCity}
              className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {searchingCity ? 'Searching...' : 'Search Area'}
            </button>
          </form>

          <button
            type="button"
            onClick={onDetectGps}
            disabled={loadingLive}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {loadingLive ? 'Loading Nearby...' : 'Use My GPS'}
          </button>
        </div>

        {/* Karachi quick area buttons */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <span className="px-1 text-xs font-semibold text-slate-600">Karachi Areas:</span>
          {KARACHI_QUICK_AREAS.map((area) => (
            <button
              key={area}
              type="button"
              onClick={() => void jumpToKarachiArea(area)}
              className={`cursor-pointer whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                districtFilter === area
                  ? 'border-blue-700 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {area}
            </button>
          ))}
        </div>

        {/* Nearest quick actions */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="px-1 text-xs font-semibold text-slate-600">Find Nearest:</span>
          {(['hospital', 'police', 'fire', 'shelter'] as FacilityType[]).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => findNearest(type)}
              className="cursor-pointer whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium capitalize text-slate-800 hover:bg-slate-100"
            >
              Nearest {type}
            </button>
          ))}
          {userLocation && (
            <span className="ml-auto truncate px-2 text-xs text-slate-500">
              Center: {userLocation.label}
            </span>
          )}
        </div>
      </div>

      {/* Layer Toggles */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {LAYER_META.map((layer) => {
            const active = activeLayers.includes(layer.key);
            return (
              <button
                key={layer.key}
                type="button"
                onClick={() => toggleLayer(layer.key)}
                className={`inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: active ? '#ffffff' : layer.color }}
                />
                {layer.label}
              </button>
            );
          })}
        </div>

        <span className="text-xs text-slate-500 tabular-nums">
          {visibleFacilities.length} facilities · {visibleReports.length} hotspots ·{' '}
          {visibleAlerts.length} alert zones
        </span>
      </div>

      {/* Map + Inspector Split */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <span className="text-xs font-medium text-slate-600">
              Live Interactive Street Map (Zoom, pan & click pins or hotspots)
            </span>
            <button
              type="button"
              onClick={() => {
                setDistrictFilter('All Districts');
                mapRef.current?.flyTo([KARACHI_CENTER.lat, KARACHI_CENTER.lon], 12, {
                  duration: 0.6,
                });
              }}
              className="cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
            >
              Reset Karachi View
            </button>
          </div>

          <div
            ref={mapContainerRef}
            className="relative z-0 h-[440px] w-full bg-slate-100 sm:h-[540px]"
            aria-label="Interactive Karachi street map with emergency stations and incident hotspots"
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <span><strong>P</strong> Police</span>
            <span><strong>F</strong> Fire & Rescue</span>
            <span><strong>H</strong> Hospital</span>
            <span><strong>S</strong> Shelter</span>
            <span><strong>!</strong> Incident Hotspot</span>
            <span className="ml-auto text-[11px] text-slate-500">
              Tiles & data © OpenStreetMap contributors
            </span>
          </div>
        </div>

        {/* Side Inspector Panel */}
        <aside className="flex flex-col gap-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            {activeSelected?.kind === 'facility' ? (
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-blue-700">
                  <span className="inline-flex items-center gap-2">
                    {renderDetailIcon(activeSelected.data.type)}
                    <span className="capitalize">{activeSelected.data.type} Facility</span>
                  </span>
                  {activeSelected.data.distanceKm !== undefined && (
                    <span className="font-mono text-slate-700 tabular-nums">
                      {activeSelected.data.distanceKm} km
                    </span>
                  )}
                </div>
                <h2 className="font-display mt-3 text-xl font-bold text-slate-900">
                  {activeSelected.data.name}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {activeSelected.data.district} · {activeSelected.data.hours}
                </p>

                <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Address / Coordinates</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {activeSelected.data.address}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Direct Phone</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                      {activeSelected.data.phone ? (
                        <a
                          href={`tel:${activeSelected.data.phone.replace(/[^+\d]/g, '')}`}
                          className="inline-flex items-center gap-1.5 hover:text-blue-700"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          {activeSelected.data.phone}
                        </a>
                      ) : (
                        <span className="font-sans text-xs font-normal text-slate-500">
                          Not listed in OpenStreetMap — dial 15 / 1122 / 16 in emergencies.
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Source & Notes</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {activeSelected.data.capacityNote ||
                        (activeSelected.data.source === 'db'
                          ? 'Verified record saved by administrator'
                          : 'Live OpenStreetMap station')}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-2.5">
                  <a
                    href={directionsHref(activeSelected.data)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Directions
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      copyAddress(`${activeSelected.data.name}, ${activeSelected.data.address}`)
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Address
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onStartReportAt(
                        KARACHI_DISTRICT_LATLON[activeSelected.data.district]
                          ? activeSelected.data.district
                          : 'Saddar',
                        `Near ${activeSelected.data.name}`
                      )
                    }
                    className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Report Nearby Issue
                  </button>
                </div>
              </div>
            ) : activeSelected?.kind === 'incident' ? (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                  {renderDetailIcon('incident')}
                  <span>Incident Hotspot · {activeSelected.data.status}</span>
                </div>
                <h2 className="font-display mt-3 text-xl font-bold text-slate-900">
                  {activeSelected.data.category}
                </h2>
                <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                  {activeSelected.data.referenceCode} · {activeSelected.data.createdAt}
                </p>

                <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Location</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {activeSelected.data.location} ({activeSelected.data.district})
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Urgency & Community Verification</dt>
                    <dd className="mt-0.5 flex items-center justify-between gap-2 font-medium text-slate-900">
                      <span>{activeSelected.data.urgency}</span>
                      <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                        {activeSelected.data.confirmationsCount ?? 0} confirmed
                      </span>
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Details</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {activeSelected.data.description}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={confirmingId === activeSelected.data.id}
                    onClick={() => void handleConfirm(activeSelected.data.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                      activeSelected.data.userConfirmed
                        ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                        : 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    {activeSelected.data.userConfirmed ? 'Confirmed' : 'Confirm / Me Too'}
                    <span className="font-mono tabular-nums">
                      ({activeSelected.data.confirmationsCount ?? 0})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyAddress(activeSelected.data.location)}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Location
                  </button>
                </div>
              </div>
            ) : activeSelected?.kind === 'alert' ? (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-red-700">
                  {renderDetailIcon('alert')}
                  <span>{activeSelected.data.severity} Alert Zone</span>
                </div>
                <h2 className="font-display mt-3 text-xl font-bold text-slate-900">
                  {activeSelected.data.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {activeSelected.data.district} · {activeSelected.data.category}
                </p>
                <p className="mt-4 text-sm leading-relaxed text-slate-700">
                  {activeSelected.data.summary}
                </p>
              </div>
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm font-semibold text-slate-900">Explore Karachi Map</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Select a Karachi area button above or click <strong>Use My GPS</strong> to load
                  real hospitals, police stations, fire brigades, and shelters.
                </p>
              </div>
            )}
          </div>

          {/* Stations list */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-xs font-semibold text-slate-900">
              Stations in View ({visibleFacilities.length})
            </h3>
            <ul className="mt-3 max-h-56 divide-y divide-slate-100 overflow-y-auto pr-1">
              {visibleFacilities.map((f) => {
                const isSel =
                  activeSelected?.kind === 'facility' && activeSelected.data.id === f.id;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected({ kind: 'facility', data: f });
                        const c = getFacilityLatLon(f);
                        if (c && mapRef.current) {
                          mapRef.current.flyTo([c.lat, c.lon], 15, { duration: 0.5 });
                        }
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors ${
                        isSel ? 'font-semibold text-blue-700' : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <span className="truncate">{f.name}</span>
                      <span className="shrink-0 capitalize text-slate-400 tabular-nums">
                        {f.distanceKm !== undefined ? `${f.distanceKm} km` : f.type}
                      </span>
                    </button>
                  </li>
                );
              })}
              {visibleFacilities.length === 0 && (
                <li className="py-3 text-xs text-slate-500">
                  Click any Karachi area button or <strong>Use My GPS</strong> to fetch nearby
                  services.
                </li>
              )}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
