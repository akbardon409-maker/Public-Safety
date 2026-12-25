import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Copy,
  ExternalLink,
  Flame,
  Hospital,
  Minus,
  PhoneCall,
  Plus,
  RotateCcw,
  Shield,
} from 'lucide-react';
import { DISTRICTS } from '../data/safetyData';
import type {
  FacilityType,
  IncidentReport,
  SafetyFacility,
} from '../types/safety';

interface SafetyMapPageProps {
  facilities: SafetyFacility[];
  reports: IncidentReport[];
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
  | { kind: 'incident'; data: IncidentReport };

export function SafetyMapPage({
  facilities,
  reports,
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
  const [userPos, setUserPos] = useState<{ x: number; y: number; label: string } | null>(
    null
  );
  const [selected, setSelected] = useState<SelectedMarker>({
    kind: 'facility',
    data: facilities[0],
  });

  const toggleLayer = (key: LayerKey) => {
    setActiveLayers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const findNearest = (type: FacilityType) => {
    const origin = userPos ?? { x: 485, y: 295, label: 'Central Civic (Demo Origin)' };
    if (!userPos) setUserPos(origin);
    const candidates = facilities.filter((f) => f.type === type);
    if (candidates.length === 0) return;
    let best = candidates[0];
    let bestDist = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.x - origin.x, c.y - origin.y);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (!activeLayers.includes(type)) {
      setActiveLayers((prev) => [...prev, type]);
    }
    setDistrictFilter('All Districts');
    setSelected({ kind: 'facility', data: best });
    onNotify(`Nearest ${type}: ${best.name} (~${Math.max(0.3, bestDist / 90).toFixed(1)} km)`, 'success');
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setUserPos({ x: 485, y: 295, label: 'Central Civic (Demo Origin)' });
      onNotify('GPS unavailable — centered at Central Civic.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Map coordinates deterministically inside city schematic bounds for display
        const x = Math.round(200 + (Math.abs(pos.coords.longitude * 1000) % 600));
        const y = Math.round(120 + (Math.abs(pos.coords.latitude * 1000) % 360));
        setUserPos({
          x,
          y,
          label: `GPS ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
        });
        onNotify('Your location pin has been placed on the map.', 'success');
      },
      () => {
        setUserPos({ x: 485, y: 295, label: 'Central Civic (Demo Origin)' });
        onNotify('GPS permission declined — using Central Civic as reference point.');
      },
      { timeout: 5000 }
    );
  };

  const visibleFacilities = useMemo(
    () =>
      facilities.filter((f) => {
        if (!activeLayers.includes(f.type)) return false;
        if (districtFilter !== 'All Districts' && f.district !== districtFilter) return false;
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

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">Interactive City Zones</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Neighborhood Safety Map
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Locate nearest police precincts, fire stations, hospitals, and shelters with
            one-tap routing and directions.
          </p>
        </div>
        <select
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          aria-label="Filter map by district"
          className="self-start rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none sm:self-auto"
        >
          {DISTRICTS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>

      {/* Nearest Help Quick Row */}
      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <span className="px-2 text-xs font-semibold text-slate-600">Find Nearest:</span>
        <button
          type="button"
          onClick={useMyLocation}
          className="cursor-pointer whitespace-nowrap rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100"
        >
          {userPos ? 'Update My GPS' : 'Use My GPS'}
        </button>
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
        {userPos && (
          <span className="ml-auto px-2 text-xs text-slate-500">{userPos.label}</span>
        )}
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
          {visibleFacilities.length} facilities · {visibleReports.length} incidents shown
        </span>
      </div>

      {/* Map + Details Split */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <span className="text-xs font-medium text-slate-600">
              Civic Schematic Zone Map · Click any marker for details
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
                aria-label="Interactive city safety map displaying stations, hospitals, shelters, and reported incidents"
                className="h-full w-full select-none"
              >
                {/* Land base */}
                <rect width="1000" height="600" fill="#eef2f6" />

                {/* Subtle grid blocks */}
                <g stroke="#e2e8f0" strokeWidth="1">
                  {Array.from({ length: 19 }).map((_, i) => (
                    <line key={`v-${i}`} x1={(i + 1) * 50} y1="0" x2={(i + 1) * 50} y2="600" />
                  ))}
                  {Array.from({ length: 11 }).map((_, i) => (
                    <line key={`h-${i}`} x1="0" y1={(i + 1) * 50} x2="1000" y2={(i + 1) * 50} />
                  ))}
                </g>

                {/* Parks / green zones */}
                <rect x="90" y="90" width="130" height="90" rx="12" fill="#dcfce7" />
                <rect x="640" y="135" width="110" height="95" rx="12" fill="#dcfce7" />
                <rect x="370" y="210" width="90" height="65" rx="10" fill="#dcfce7" />

                {/* Riverfront Canal */}
                <path
                  d="M 0 510 C 180 480, 320 535, 500 505 C 680 475, 830 520, 1000 470 L 1000 555 C 830 595, 680 550, 500 578 C 320 602, 180 545, 0 575 Z"
                  fill="#bfdbfe"
                  opacity="0.8"
                />

                {/* North Harbor Waterline */}
                <path
                  d="M 380 0 L 1000 0 L 1000 72 C 850 65, 720 82, 580 62 C 470 46, 420 26, 380 0 Z"
                  fill="#bfdbfe"
                  opacity="0.8"
                />

                {/* Major Arterial Roads */}
                <g stroke="#ffffff" strokeWidth="14" strokeLinecap="round" fill="none">
                  <path d="M 0 285 L 1000 285" />
                  <path d="M 485 0 L 485 600" />
                  <path d="M 225 0 L 225 600" />
                  <path d="M 760 65 L 760 600" />
                  <path d="M 0 150 Q 500 185 1000 150" />
                  <path d="M 0 420 Q 485 450 1000 400" />
                </g>
                <g stroke="#cbd5e1" strokeWidth="1.5" strokeDasharray="8 8" fill="none">
                  <path d="M 0 285 L 1000 285" />
                  <path d="M 485 0 L 485 600" />
                </g>

                {/* District Labels */}
                <g
                  fill="#64748b"
                  fontSize="12"
                  fontWeight="600"
                  letterSpacing="0.06em"
                  fontFamily="Public Sans, system-ui, sans-serif"
                >
                  <text x="115" y="132">UNIVERSITY QUARTER</text>
                  <text x="530" y="92">NORTH HARBOR</text>
                  <text x="85" y="340">WESTBRIDGE</text>
                  <text x="415" y="380">CENTRAL CIVIC</text>
                  <text x="815" y="340">EASTGATE</text>
                  <text x="415" y="542" fill="#1e3a8a">RIVERFRONT CANAL</text>
                </g>

                {/* Flood Watch Highlight */}
                <rect
                  x="335"
                  y="430"
                  width="270"
                  height="88"
                  rx="14"
                  fill="#ef4444"
                  fillOpacity="0.09"
                  stroke="#dc2626"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x="470"
                  y="448"
                  textAnchor="middle"
                  fill="#b91c1c"
                  fontSize="11"
                  fontWeight="600"
                >
                  Flood Advisory Zone
                </text>

                {/* Active Route Line + Distance Label */}
                {userPos && selected.kind === 'facility' && (() => {
                  const fx = selected.data.x;
                  const fy = selected.data.y;
                  const mx = (userPos.x + fx) / 2;
                  const my = (userPos.y + fy) / 2;
                  const approxKm = Math.max(0.3, Math.hypot(fx - userPos.x, fy - userPos.y) / 90).toFixed(1);
                  return (
                    <g>
                      <line
                        x1={userPos.x}
                        y1={userPos.y}
                        x2={fx}
                        y2={fy}
                        stroke="#1d4ed8"
                        strokeWidth="3"
                        strokeDasharray="8 6"
                        strokeLinecap="round"
                      />
                      <rect
                        x={mx - 34}
                        y={my - 11}
                        width="68"
                        height="20"
                        rx="4"
                        fill="#1e3a8a"
                      />
                      <text
                        x={mx}
                        y={my + 3}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="10"
                        fontWeight="600"
                      >
                        ~{approxKm} km
                      </text>
                    </g>
                  );
                })()}

                {/* User GPS Origin Pin */}
                {userPos && (
                  <g transform={`translate(${userPos.x}, ${userPos.y})`}>
                    <circle r="16" fill="#2563eb" opacity="0.2" />
                    <circle r="8" fill="#2563eb" stroke="#ffffff" strokeWidth="2.5" />
                    <rect
                      x="-32"
                      y="14"
                      width="64"
                      height="16"
                      rx="4"
                      fill="#1d4ed8"
                    />
                    <text
                      y="25.5"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="600"
                      fill="#ffffff"
                    >
                      You
                    </text>
                  </g>
                )}

                {/* Facility Markers */}
                {visibleFacilities.map((facility) => {
                  const style = getMarkerStyle(facility.type);
                  const isSelected =
                    selected.kind === 'facility' && selected.data.id === facility.id;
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
                      {isSelected && (
                        <circle r="22" fill={style.color} opacity="0.18" />
                      )}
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
                        x="-48"
                        y="18"
                        width="96"
                        height="18"
                        rx="4"
                        fill="#ffffff"
                        fillOpacity="0.92"
                        stroke="#cbd5e1"
                        strokeWidth="0.75"
                      />
                      <text
                        y="30"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill="#1e293b"
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}

                {/* Incident Markers */}
                {visibleReports.map((report) => {
                  const isSelected =
                    selected.kind === 'incident' && selected.data.id === report.id;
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
                      {isSelected && (
                        <circle r="21" fill="#d97706" opacity="0.22" />
                      )}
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
              </svg>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <span><strong>P</strong> Police</span>
            <span><strong>F</strong> Fire & Rescue</span>
            <span><strong>H</strong> Hospital</span>
            <span><strong>S</strong> Shelter</span>
            <span><strong>!</strong> Reported Incident</span>
          </div>
        </div>

        {/* Side Inspector Panel */}
        <aside className="flex flex-col gap-5 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            {selected.kind === 'facility' ? (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
                  {renderDetailIcon(selected.data.type)}
                  <span className="capitalize">{selected.data.type} Facility</span>
                </div>
                <h2 className="font-display mt-3 text-xl font-bold text-slate-900">
                  {selected.data.name}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selected.data.district} · {selected.data.hours}
                </p>

                <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Address</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{selected.data.address}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Direct Phone</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                      <a
                        href={`tel:${selected.data.phone.replace(/[^+\d]/g, '')}`}
                        className="inline-flex items-center gap-1.5 hover:text-blue-700"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        {selected.data.phone}
                      </a>
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Services & Readiness</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {selected.data.capacityNote}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-2.5">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                      `${selected.data.name}, ${selected.data.address}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open Directions
                  </a>
                  <button
                    type="button"
                    onClick={() => copyAddress(`${selected.data.name}, ${selected.data.address}`)}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Address
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onStartReportAt(selected.data.district, `Near ${selected.data.name}`)
                    }
                    className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Report Nearby Issue
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                  {renderDetailIcon('incident')}
                  <span>Reported Incident · {selected.data.status}</span>
                </div>
                <h2 className="font-display mt-3 text-xl font-bold text-slate-900">
                  {selected.data.category}
                </h2>
                <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                  {selected.data.referenceCode} · {selected.data.createdAt}
                </p>

                <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100 text-sm">
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Location</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">
                      {selected.data.location} ({selected.data.district})
                    </dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Urgency</dt>
                    <dd className="mt-0.5 font-medium text-slate-900">{selected.data.urgency}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs text-slate-500">Details</dt>
                    <dd className="mt-0.5 leading-relaxed text-slate-700">
                      {selected.data.description}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => copyAddress(selected.data.location)}
                    className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copy Location
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick Directory List */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-xs font-semibold text-slate-900">Stations in View</h3>
            <ul className="mt-3 max-h-56 divide-y divide-slate-100 overflow-y-auto pr-1">
              {visibleFacilities.map((f) => {
                const isSel = selected.kind === 'facility' && selected.data.id === f.id;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      onClick={() => setSelected({ kind: 'facility', data: f })}
                      className={`flex w-full cursor-pointer items-center justify-between py-2.5 text-left text-xs transition-colors ${
                        isSel ? 'font-semibold text-blue-700' : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      <span className="truncate pr-2">{f.name}</span>
                      <span className="shrink-0 capitalize text-slate-400">{f.type}</span>
                    </button>
                  </li>
                );
              })}
              {visibleFacilities.length === 0 && (
                <li className="py-3 text-xs text-slate-500">
                  No facilities match the active filter.
                </li>
              )}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
