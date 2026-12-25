import { useEffect, useRef, useState } from 'react';
import { Copy, LocateFixed, PhoneCall, ShieldAlert, X } from 'lucide-react';
import { REGION_PROFILES } from '../data/safetyData';
import { api } from '../lib/api';
import type {
  EmergencyContact,
  RegionCode,
  SosLogEntry,
} from '../types/safety';

interface SosModalProps {
  open: boolean;
  onClose: () => void;
  regionCode: RegionCode;
  onRegionChange: (code: RegionCode) => void;
  contacts: EmergencyContact[];
  sosLog: SosLogEntry[];
  onLogSos: (entry: SosLogEntry) => void;
  onOpenCheckIn?: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

export function SosModal({
  open,
  onClose,
  regionCode,
  onRegionChange,
  contacts,
  sosLog,
  onLogSos,
  onOpenCheckIn,
  onNotify,
}: SosModalProps) {
  const [holdProgress, setHoldProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [locationText, setLocationText] = useState('');
  const [sosNote, setSosNote] = useState('Need immediate assistance. Please call me right away.');
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number | null>(null);
  const [timerPresetMin, setTimerPresetMin] = useState(15);
  const intervalRef = useRef<number | null>(null);
  const region = REGION_PROFILES[regionCode];

  useEffect(() => {
    if (timerSecondsLeft === null) return;
    if (timerSecondsLeft <= 0) {
      setTimerSecondsLeft(null);
      const entry: SosLogEntry = {
        id: `sos-timer-${Date.now()}`,
        triggeredAt: new Date().toLocaleString(),
        regionCode,
        locationLabel: locationText,
        note: `Safe-Walk Timer Expired — missed check-in after ${timerPresetMin} min.`,
      };
      onLogSos(entry);
      onNotify('Safe-Walk timer expired! Urgent check-in logged to server.', 'urgent');
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('CivicShield Safe-Walk Expired', {
          body: `Missed check-in at ${locationText}. Call emergency services if needed.`,
        });
      }
      return;
    }
    const id = window.setTimeout(() => setTimerSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => window.clearTimeout(id);
  }, [timerSecondsLeft, timerPresetMin, regionCode, locationText, onLogSos, onNotify]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  useEffect(() => {
    if (!open) {
      setHoldProgress(0);
      setHolding(false);
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const stopHold = () => {
    setHolding(false);
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setHoldProgress(0);
  };

  const triggerSosLog = () => {
    const entry: SosLogEntry = {
      id: `sos-${Date.now()}`,
      triggeredAt: new Date().toLocaleString(),
      regionCode,
      locationLabel: locationText.trim() || 'Location not specified',
      note: sosNote.trim() || 'Emergency check-in triggered.',
    };
    onLogSos(entry);
    onNotify('SOS check-in recorded on server. Call emergency services if in danger.', 'urgent');
    stopHold();
  };

  const startHold = () => {
    if (holding) return;
    setHolding(true);
    const started = Date.now();
    const duration = 1600;
    intervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - started;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setHoldProgress(pct);
      if (pct >= 100) {
        triggerSosLog();
      }
    }, 30);
  };

  const detectLocation = () => {
    if (!navigator.geolocation) {
      onNotify('Location access is not available in this browser. Enter your address manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setLocationText(`GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
        onNotify('Coordinates attached to your emergency share message.', 'success');
        try {
          const res = await api.reverseGeocode(lat, lng);
          if (res.placeName) {
            setLocationText(`${res.placeName} (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
          }
        } catch {
          // Keep raw GPS coordinates
        }
      },
      () => {
        onNotify('Location permission declined. You can type a landmark or street address.');
      },
      { timeout: 6000 }
    );
  };

  const copyShareMessage = async () => {
    const msg = `EMERGENCY CHECK-IN — ${sosNote}\nLocation: ${locationText}\nTime: ${new Date().toLocaleString()}`;
    try {
      await navigator.clipboard.writeText(msg);
      onNotify('Emergency share message copied to clipboard.', 'success');
    } catch {
      onNotify('Unable to copy automatically. Please select and copy the location text.');
    }
  };

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-semibold text-red-700">Immediate Assistance Panel</p>
            <h2
              id="sos-modal-title"
              className="font-display mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              Emergency SOS
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emergency panel"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 px-6 py-6">
          {/* Region selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-600">Emergency Region</span>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(Object.keys(REGION_PROFILES) as RegionCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => onRegionChange(code)}
                  className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    regionCode === code
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {REGION_PROFILES[code].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Direct Emergency Dial Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {region.quickStrip.map((item) => (
              <a
                key={item.label}
                href={`tel:${item.number.replace(/\s+/g, '')}`}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 transition-colors hover:border-red-300 hover:bg-red-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{item.label}</p>
                  <p className="truncate text-xs text-slate-500">{item.note}</p>
                </div>
                <span className="ml-3 flex shrink-0 items-center gap-1.5 font-mono text-lg font-bold text-red-700 tabular-nums">
                  <PhoneCall className="h-4 w-4" />
                  {item.number}
                </span>
              </a>
            ))}
          </div>

          {/* Hold-to-Trigger SOS */}
          <div className="rounded-lg border border-red-200 bg-red-50/60 p-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="max-w-sm">
                <p className="flex items-center gap-2 text-sm font-semibold text-red-950">
                  <ShieldAlert className="h-4 w-4 text-red-700" />
                  Hold to log SOS check-in
                </p>
                <p className="mt-1 text-xs leading-relaxed text-red-900/80">
                  Press and hold to record a live SOS check-in visible in the Admin Dispatch
                  Panel.
                </p>
              </div>
              <button
                type="button"
                onMouseDown={startHold}
                onMouseUp={stopHold}
                onMouseLeave={stopHold}
                onTouchStart={startHold}
                onTouchEnd={stopHold}
                className="relative shrink-0 cursor-pointer overflow-hidden whitespace-nowrap rounded-md bg-red-600 px-5 py-3 text-sm font-semibold text-white select-none hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 bg-red-900/45 transition-all duration-75"
                  style={{ width: `${holdProgress}%` }}
                />
                <span className="relative z-10">
                  {holding ? `Holding ${holdProgress}%` : 'Hold for SOS Log'}
                </span>
              </button>
            </div>
          </div>

          {/* Safe-Walk Check-In Timer */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900">Safe-Walk Check-In Timer</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Auto-logs a missed check-in alert if you do not tap &ldquo;I&apos;m Safe&rdquo; in time.
                </p>
              </div>
              {timerSecondsLeft !== null ? (
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xl font-bold text-red-700 tabular-nums">
                    {formatTimer(timerSecondsLeft)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerSecondsLeft(null);
                      onNotify('Safe-Walk check-in confirmed. Glad you are safe.', 'success');
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-md bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    I&apos;m Safe
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <select
                    value={timerPresetMin}
                    onChange={(e) => setTimerPresetMin(Number(e.target.value))}
                    aria-label="Safe-walk timer duration"
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900"
                  >
                    <option value={5}>5 min</option>
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={60}>60 min</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setTimerSecondsLeft(timerPresetMin * 60);
                      onNotify(`Safe-Walk timer started (${timerPresetMin} min).`);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Start Timer
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Location Share Composer */}
          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="sos-location" className="text-sm font-semibold text-slate-900">
                Quick Location Share Message
              </label>
              <button
                type="button"
                onClick={detectLocation}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs font-medium text-blue-700 hover:text-blue-800 hover:underline"
              >
                <LocateFixed className="h-3.5 w-3.5" />
                Use GPS
              </button>
            </div>
            <input
              id="sos-location"
              type="text"
              value={locationText}
              onChange={(e) => setLocationText(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              placeholder="Street address or landmark"
            />
            <textarea
              rows={2}
              value={sosNote}
              onChange={(e) => setSosNote(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              placeholder="Short message to share with trusted contacts"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Ready to paste into SMS or messaging apps
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {onOpenCheckIn && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCheckIn();
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-md border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                  >
                    I&apos;m Safe / Family Share Link
                  </button>
                )}
                <button
                  type="button"
                  onClick={copyShareMessage}
                  className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Emergency Text
                </button>
              </div>
            </div>
          </div>

          {/* Trusted Contacts & Recent Log */}
          <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 sm:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">Your Saved Contacts</h3>
              {contacts.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No contacts saved yet. Add them in Directory → Family Safety Plan.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100">
                  {contacts.slice(0, 3).map((contact) => (
                    <li
                      key={contact.id}
                      className="flex items-center justify-between py-2 text-sm"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-medium text-slate-900">{contact.name}</p>
                        <p className="truncate text-xs text-slate-500">{contact.relationship}</p>
                      </div>
                      <a
                        href={`tel:${contact.phone.replace(/\s+/g, '')}`}
                        className="shrink-0 font-mono text-xs font-semibold text-blue-700 tabular-nums hover:underline"
                      >
                        {contact.phone}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-900">Recent Local SOS Logs</h3>
              {sosLog.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  No check-ins logged on this device.
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100">
                  {sosLog.slice(0, 3).map((entry) => (
                    <li key={entry.id} className="py-2 text-xs">
                      <p className="font-medium text-slate-900">{entry.locationLabel}</p>
                      <p className="mt-0.5 text-slate-500 tabular-nums">{entry.triggeredAt}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
