import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Copy,
  ExternalLink,
  Flame,
  Hospital,
  LocateFixed,
  Minus,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Shield,
} from 'lucide-react';
import { DISTRICTS } from '../data/safetyData';
import { api } from '../lib/api';
import type {
  FacilityType,
  GeocodedPlace,
  IncidentReport,
  SafetyFacility,
} from '../types/safety';

interface SafetyMapPageProps {
  facilities: SafetyFacility[];
  reports: IncidentReport[];
  userLocation: { lat: number; lon: number; label: string } | null;
  loadingLive: boolean;
  onSelectCoordinates: (lat: number, lon: number, labelHint?: string) => Promise<void>;
  onDetectGps: () => void;
  onStartReportAt: (district: string, location: string) => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

type LayerKey = FacilityType | 'incident';

const LAYER_META: {
  key: LayerKey;
  label: string;
  color: string;
  fill: string;
}[] = [
  { key: 'police', label: 'Police', color: '#1d4ed8', fill: '#eff6ff' },
  { key: 'fire', label: 'Fire Stations', color: '#b91c1c', fill: '#fef2f2' },
  { key: 'hospital', label: 'Hospitals', color: '#15803d', fill: '#f0fdf4' },
  { key: 'shelter', label: 'Shelters', color: '#6d28d9', fill: '#f5f3ff' },
  { key: 'incident', label: 'Reported Incidents', color: '#b45309', fill: '#fffbeb' },
];

type SelectedMarker =
  | { kind: 'facility'; data: SafetyFacility }
  | { kind: 'incident'; data: IncidentReport }
  | null;

export function SafetyMapPage({
  facilities,
  reports,
  userLocation,
  loadingLive,
  onSelectCoordinates,
  onDetectGps,
  onStartReportAt,
  onNotify,
}: SafetyMapPageProps) {
  const [activeLayers, setActiveLayers] = useState<LayerKey[]>([
    'police',
    'fire',
    'hospital',
    'shelter',
    'incident',
  ]);
  const [districtFilter, setDistrictFilter] = useState('All Districts');
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<SelectedMarker>(null);

  // Real city/area search via Nominatim proxy
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const [cityResults, setCityResults] = useState<GeocodedPlace[]>([]);

  const toggleLayer = (key: LayerKey) => {
    setActiveLayers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityQuery.trim();
    if (q.length < 2) {
      onNotify('Type a city or area name to search real nearby emergency stations.');
      return;
    }
    setSearchingCity(true);
    setCityResults([]);
    try {
      const res = await api.searchLocations(q);
      setCityResults(res.places);
      if (res.places.length === 0) {
        onNotify('No matching places found. Try a broader city name.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Location search failed.', 'urgent');
    } finally {
      setSearchingCity(false);
    }
  };

  const chooseCity = async (place: GeocodedPlace) => {
    setCityResults([]);
    setCityQuery(place.name.split(',').slice(0, 2).join(','));
    setSelected(null);
    await onSelectCoordinates(place.lat, place.lon, place.name.split(',').slice(0, 2).join(','));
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
        if (!activeLayers.includes('incident')) return false;
        if (districtFilter !== 'All Districts' && r.district !== districtFilter) return false;
        return true;
      }),
    [reports, activeLayers, districtFilter]
  );

  const activeSelected: SelectedMarker =
    selected ??
    (visibleFacilities[0]
      ? { kind: 'facility', data: visibleFacilities[0] }
      : visibleReports[0]
      ? { kind: 'incident', data: visibleReports[0] }
      : null);

  const findNearest = (type: FacilityType) => {
    if (!userLocation) {
      onDetectGps();
      return;
    }
    const candidates = facilities.filter((f) => f.type === type);
    if (candidates.length === 0) {
      onNotify(`No ${type} stations found within 8 km of your selected area.`);
      return;
    }
    const sorted = [...candidates].sort((a, b) => {
      const da = a.distanceKm ?? Math.hypot(a.x - 500, a.y - 300);
      const db = b.distanceKm ?? Math.hypot(b.x - 500, b.y - 300);
      return da - db;
    });
    const best = sorted[0];
    if (!activeLayers.includes(type)) {
      setActiveLayers((prev) => [...prev, type]);
    }
    setDistrictFilter('All Districts');
    setSelected({ kind: 'facility', data: best });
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

  const getMarkerStyle = (type: LayerKey) =>
    LAYER_META.find((l) => l.key === type) ?? LAYER_META[0];

  const renderDetailIcon = (type: LayerKey) => {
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
        return <AlertTriangle className={cls} />;
    }
  };

  const directionsHref = (f: SafetyFacility) => {
    const destination =
      typeof f.lat === 'number' && typeof f.lon === 'number'
        ? `${f.lat},${f.lon}`
        : `${f.name}, ${f.address}`;
    const origin = userLocation ? `&origin=${userLocation.lat},${userLocation.lon}` : '';
    return `https://www.google.com/maps/dir/?api=1${origin}&destination=${encodeURIComponent(
      destination
    )}`;
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">Live OpenStreetMap Directory</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Nearby Safety Map
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Use your real GPS location or search any city to discover actual hospitals,
            police stations, fire brigades, and shelters within 8 km — plus live submitted incidents.
          </p>
        </div>
        <select
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          aria-label="Filter incidents by district"
          className="self-start rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none sm:self-auto"
        >
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Real Location Search + GPS + Nearest Quick Row */}
      <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <form onSubmit={(e) => void handleCitySearch(e)} className="relative flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                placeholder="Search real city or area (e.g., Lahore, Karachi, London)"
                aria-label="Search city or area"
                className="w-full rounded-md border border-slate-300 py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
              {cityResults.length > 0 && (
                <ul className="absolute right-0 left-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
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
          {visibleFacilities.length} real facilities · {visibleReports.length} incidents shown
        </span>
      </div>

      {/* Map + Details Split */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <span className="text-xs font-medium text-slate-600">
              Live Relative Radar Map (8 km radius around selected coordinates)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.9, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out map"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-12 text-center font-mono text-xs text-slate-600 tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in map"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Reset map zoom"
                className="ml-1 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="relative h-[420px] w-full overflow-auto bg-[#f1f5f9] sm:h-[520px]">
            <div
              className="origin-top-left transition-transform duration-150"
              style={{ width: `${zoom * 100}%`, minWidth: '640px', height: `${zoom * 100}%` }}
            >
              <svg
                viewBox="0 0 1000 600"
                role="img"
                aria-label="Interactive nearby safety map displaying real OpenStreetMap stations and reported incidents"
                className="h-full w-full select-none"
              >
                <rect width="1000" height="600" fill="#f1f5f9" />

                {/* Subtle grid lines */}
                <g stroke="#e2e8f0" strokeWidth="1">
                  {Array.from({ length: 19 }).map((_, i) => (
                    <line key={`v-${i}`} x1={(i + 1) * 50} y1="0" x2={(i + 1) * 50} y2="600" />
                  ))}
                  {Array.from({ length: 11 }).map((_, i) => (
                    <line key={`h-${i}`} x1="0" y1={(i + 1) * 50} x2="1000" y2={(i + 1) * 50} />
                  ))}
                </g>

                {/* Compass Axes & Distance Rings centered at (500, 300) */}
                <g fill="none" stroke="#cbd5e1" strokeWidth="1.25" strokeDasharray="6 6">
                  <circle cx="500" cy="300" r="105" />
                  <circle cx="500" cy="300" r="210" />
                  <circle cx="500" cy="300" r="320" />
                </g>
                <g stroke="#cbd5e1" strokeWidth="1">
                  <line x1="500" y1="24" x2="500" y2="576" />
                  <line x1="30" y1="300" x2="970" y2="300" />
                </g>
                <g fill="#64748b" fontSize="11" fontWeight="600" textAnchor="middle">
                  <text x="500" y="18">NORTH</text>
                  <text x="500" y="592">SOUTH</text>
                  <text x="975" y="294" textAnchor="end">EAST</text>
                  <text x="25" y="294" textAnchor="start">WEST</text>
                </g>

                {/* Active Route Line + Distance Label */}
                {userLocation && activeSelected?.kind === 'facility' && (() => {
                  const fx = activeSelected.data.x;
                  const fy = activeSelected.data.y;
                  const mx = (500 + fx) / 2;
                  const my = (300 + fy) / 2;
                  const label =
                    activeSelected.data.distanceKm !== undefined
                      ? `${activeSelected.data.distanceKm} km`
                      : 'Saved';
                  return (
                    <g>
                      <line
                        x1="500"
                        y1="300"
                        x2={fx}
                        y2={fy}
                        stroke="#1d4ed8"
                        strokeWidth="3"
                        strokeDasharray="8 6"
                        strokeLinecap="round"
                      />
                      <rect x={mx - 32} y={my - 11} width="64" height="20" rx="4" fill="#1e3a8a" />
                      <text x={mx} y={my + 3} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="600">
                        {label}
                      </text>
                    </g>
                  );
                })()}

                {/* User Real GPS Origin Pin */}
                {userLocation && (
                  <g transform="translate(500, 300)">
                    <circle r="16" fill="#2563eb" opacity="0.2" />
                    <circle r="8" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
                    <rect x="-26" y="14" width="52" height="16" rx="4" fill="#1d4ed8" />
                    <text y="25.5" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#ffffff">
                      You
                    </text>
                  </g>
                )}

                {/* Facility Markers */}
                {visibleFacilities.map((facility) => {
                  const style = getMarkerStyle(facility.type);
                  const isSelected =
                    activeSelected?.kind === 'facility' && activeSelected.data.id === facility.id;
                  const labelText = facility.name.split(' ').slice(0, 2).join(' ');
                  return (
                    <g
                      key={facility.id}
                      transform={`translate(${facility.x}, ${facility.y})`}
                      onClick={() => setSelected({ kind: 'facility', data: facility })}
                      style={{ cursor: 'pointer' }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${facility.name}, ${facility.type}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected({ kind: 'facility', data: facility });
                        }
                      }}
                    >
                      {isSelected && <circle r="22" fill={style.color} opacity="0.18" />}
                      <circle
                        r="14"
                        fill={isSelected ? style.color : '#ffffff'}
                        stroke={style.color}
                        strokeWidth="2.5"
                      />
                      <text
                        y="4.5"
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={isSelected ? '#ffffff' : style.color}
                      >
                        {facility.type === 'police'
                          ? 'P'
                          : facility.type === 'fire'
                          ? 'F'
                          : facility.type === 'hospital'
                          ? 'H'
                          : 'S'}
                      </text>
                      <rect
                        x="-50"
                        y="18"
                        width="100"
                        height="18"
                        rx="4"
                        fill="#ffffff"
                        fillOpacity="0.94"
                        stroke="#cbd5e1"
                        strokeWidth="0.75"
                      />
                      <text y="30" textAnchor="middle" fontSize="10" fontWeight="600" fill="#1e293b">
                        {labelText}
                      </text>
                    </g>
                  );
                })}

                {/* Real Incident Markers */}
                {visibleReports.map((report) => {
                  const isSelected =
                    activeSelected?.kind === 'incident' && activeSelected.data.id === report.id;
                  return (
                    <g
                      key={report.id}
                      transform={`translate(${report.mapX}, ${report.mapY})`}
                      onClick={() => setSelected({ kind: 'incident', data: report })}
                      style={{ cursor: 'pointer' }}
                      role="button"
                      tabIndex={0}
                      aria-label={`Incident: ${report.category} at ${report.location}`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelected({ kind: 'incident', data: report });
                        }
                      }}
                    >
                      {isSelected && <circle r="21" fill="#d97706" opacity="0.22" />}
                      <polygon
                        points="0,-14 14,10 -14,10"
                        fill={isSelected ? '#b45309' : '#fef3c7'}
                        stroke="#b45309"
                        strokeWidth="2"
                      />
                      <text
                        y="6"
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={isSelected ? '#ffffff' : '#92400e'}
                      >
                        !
                      </text>
                    </g>
                  );
                })}

                {/* Empty overlay hint */}
                {!userLocation && visibleFacilities.length === 0 && visibleReports.length === 0 && (
                  <text x="500" y="304" textAnchor="middle" fill="#64748b" fontSize="14" fontWeight="600">
                    Search a city or click &ldquo;Use My GPS&rdquo; to load real nearby stations
                  </text>
                )}
              </svg>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <span><strong>P</strong> Police</span>
            <span><strong>F</strong> Fire & Rescue</span>
            <span><strong>H</strong> Hospital</span>
            <span><strong>S</strong> Shelter</span>
            <span><strong>!</strong> Reported Incident</span>
            <span className="ml-auto text-[11px] text-slate-500">Data © OpenStreetMap contributors</span>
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
                          Not listed in OpenStreetMap — use Emergency SOS numbers.
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Source & Notes</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {activeSelected.data.capacityNote ||
                        (activeSelected.data.source === 'db'
                          ? 'Verified municipal record saved by administrator'
                          : 'Live OpenStreetMap record')}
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
                        activeSelected.data.district,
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
                  <span>Reported Incident · {activeSelected.data.status}</span>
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
                    <dt className="text-xs text-slate-500">Urgency</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {activeSelected.data.urgency}
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Details</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {activeSelected.data.description}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-3">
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
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm font-semibold text-slate-900">No location selected yet</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Click <strong>Use My GPS</strong> or search your city above to fetch real nearby hospitals, police precincts, fire stations, and shelters.
                </p>
              </div>
            )}
          </div>

          {/* Quick Directory List */}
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
                      onClick={() => setSelected({ kind: 'facility', data: f })}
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
                  No stations loaded yet. Search a city or use GPS to find real nearby services.
                </li>
              )}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
