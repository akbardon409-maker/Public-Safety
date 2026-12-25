import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  LocateFixed,
  Share2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AuthUser, SafetyCheckIn } from '../types/safety';

interface SafetyCheckInModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: AuthUser | null;
  authToken: string | null;
  sharedCode?: string | null;
  onClearSharedCode?: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

export function SafetyCheckInModal({
  open,
  onClose,
  currentUser,
  authToken,
  sharedCode,
  onClearSharedCode,
  onNotify,
}: SafetyCheckInModalProps) {
  const [name, setName] = useState(currentUser?.name ?? '');
  const [status, setStatus] = useState<'safe' | 'need_help'>('safe');
  const [locationLabel, setLocationLabel] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [message, setMessage] = useState('I am safe in Karachi right now.');
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<SafetyCheckIn | null>(null);
  const [recent, setRecent] = useState<SafetyCheckIn[]>([]);
  const [sharedItem, setSharedItem] = useState<SafetyCheckIn | null>(null);

  useEffect(() => {
    if (currentUser?.name && !name) setName(currentUser.name);
  }, [currentUser, name]);

  useEffect(() => {
    if (!open) return;
    api
      .getSafetyCheckIns()
      .then((res) => setRecent(res.checkIns))
      .catch(() => {
        // Keep current list
      });
  }, [open]);

  useEffect(() => {
    if (!sharedCode) {
      setSharedItem(null);
      return;
    }
    api
      .getSafetyCheckInByCode(sharedCode)
      .then((res) => setSharedItem(res.checkIn))
      .catch(() => {
        onNotify('Shared safety check-in link was not found.', 'urgent');
      });
  }, [sharedCode, onNotify]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const detectGps = () => {
    if (!navigator.geolocation) {
      onNotify('GPS is unavailable in this browser. Type your Karachi area manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        setCoords({ lat, lon });
        setLocationLabel(`GPS ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
        try {
          const rev = await api.reverseGeocode(lat, lon);
          if (rev.placeName) setLocationLabel(rev.placeName);
        } catch {
          // Keep coords label
        }
        onNotify('Location attached to your safety check-in.', 'success');
      },
      () => {
        onNotify('Location permission declined. Type your area or landmark manually.');
      },
      { timeout: 6000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2 || locationLabel.trim().length < 2) {
      onNotify('Enter your name and area (or click Use GPS).', 'urgent');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createSafetyCheckIn(
        {
          displayName: name.trim(),
          status,
          locationLabel: locationLabel.trim(),
          lat: coords?.lat,
          lon: coords?.lon,
          message: message.trim(),
        },
        authToken
      );
      setCreated(res.checkIn);
      setRecent((prev) => [res.checkIn, ...prev]);
      onNotify(
        status === 'safe'
          ? 'Your "I\'m Safe" status is ready to share!'
          : 'Urgent help status recorded and ready to share.',
        status === 'safe' ? 'success' : 'urgent'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save check-in.', 'urgent');
    } finally {
      setSubmitting(false);
    }
  };

  const shareUrl = (code: string) =>
    `${window.location.origin}${window.location.pathname}?safe=${encodeURIComponent(code)}`;

  const buildShareText = (item: SafetyCheckIn) => {
    const label = item.status === 'safe' ? "I'M SAFE" : 'NEED HELP';
    const mapPart =
      typeof item.lat === 'number' && typeof item.lon === 'number'
        ? `\nMap: https://www.google.com/maps?q=${item.lat},${item.lon}`
        : '';
    return `[CivicShield ${label}] ${item.displayName}\nLocation: ${item.locationLabel}\nNote: ${item.message}${mapPart}\nLive Link: ${shareUrl(item.shareCode)}`;
  };

  const copyLink = async (item: SafetyCheckIn) => {
    try {
      await navigator.clipboard.writeText(buildShareText(item));
      onNotify('Safety status message & share link copied.', 'success');
    } catch {
      onNotify(shareUrl(item.shareCode));
    }
  };

  const nativeShare = async (item: SafetyCheckIn) => {
    const text = buildShareText(item);
    if (navigator.share) {
      try {
        await navigator.share({ title: 'CivicShield Safety Check-In', text });
        return;
      } catch {
        // Fall through to copy
      }
    }
    await copyLink(item);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="I'm Safe check-in and family share"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-semibold text-emerald-700">Family Live Check-In</p>
            <h2 className="font-display mt-1 text-2xl font-bold text-slate-900">
              &ldquo;I&apos;m Safe&rdquo; &amp; Live Share
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety check-in"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 px-6 py-6">
          {/* Shared incoming check-in view */}
          {sharedItem && (
            <div
              className={`rounded-lg border p-4 ${
                sharedItem.status === 'safe'
                  ? 'border-emerald-200 bg-emerald-50'
                  : 'border-red-200 bg-red-50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Shared Check-In · {sharedItem.shareCode}
                  </p>
                  <p className="mt-1 text-base font-bold text-slate-900">
                    {sharedItem.displayName} —{' '}
                    {sharedItem.status === 'safe' ? 'Marked SAFE' : 'Requested HELP'}
                  </p>
                  <p className="mt-1 text-sm text-slate-700">{sharedItem.locationLabel}</p>
                  <p className="mt-1 text-xs text-slate-600">{sharedItem.message}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{sharedItem.createdAt}</p>
                </div>
                {onClearSharedCode && (
                  <button
                    type="button"
                    onClick={onClearSharedCode}
                    className="cursor-pointer text-xs font-semibold text-slate-600 hover:underline"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Share confirmation card after creating */}
          {created ? (
            <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="h-5 w-5" />
                <p className="text-sm font-bold">
                  Status Saved · Share Code: <span className="font-mono">{created.shareCode}</span>
                </p>
              </div>
              <p className="text-xs leading-relaxed text-slate-700">
                Share this live link with family on WhatsApp or SMS so they can verify your status
                and location immediately.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void nativeShare(created)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share Status
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(buildShareText(created))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#16a34a] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15803d]"
                >
                  Send via WhatsApp
                </a>
                <a
                  href={`sms:?body=${encodeURIComponent(buildShareText(created))}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Send via SMS
                </a>
                <button
                  type="button"
                  onClick={() => void copyLink(created)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </button>
              </div>
              <button
                type="button"
                onClick={() => setCreated(null)}
                className="cursor-pointer text-xs font-semibold text-emerald-800 hover:underline"
              >
                Post another update
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setStatus('safe');
                    setMessage('I am safe in Karachi right now.');
                  }}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 py-3 text-sm font-bold transition-colors ${
                    status === 'safe'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  I&apos;m Safe
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStatus('need_help');
                    setMessage('Need assistance at my current location. Please call me.');
                  }}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 py-3 text-sm font-bold transition-colors ${
                    status === 'need_help'
                      ? 'border-red-600 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  Need Help
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="chk-name" className="text-xs font-semibold text-slate-700">
                    Your Name
                  </label>
                  <input
                    id="chk-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Ayesha Khan"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="chk-loc" className="text-xs font-semibold text-slate-700">
                      Current Area / Location
                    </label>
                    <button
                      type="button"
                      onClick={detectGps}
                      className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                    >
                      <LocateFixed className="h-3 w-3" />
                      Use GPS
                    </button>
                  </div>
                  <input
                    id="chk-loc"
                    type="text"
                    value={locationLabel}
                    onChange={(e) => setLocationLabel(e.target.value)}
                    placeholder="e.g. Clifton Block 4, Karachi"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="chk-msg" className="text-xs font-semibold text-slate-700">
                  Short Message for Family
                </label>
                <input
                  id="chk-msg"
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className={`w-full cursor-pointer rounded-md py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 ${
                  status === 'safe'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {submitting ? 'Saving Check-In...' : 'Generate Live Family Share Link'}
              </button>
            </form>
          )}

          {/* Recent check-in feed */}
          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-xs font-semibold text-slate-900">
              Recent Community Check-Ins ({recent.length})
            </h3>
            {recent.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No check-ins posted yet. Use the form above during emergencies to reassure family.
              </p>
            ) : (
              <ul className="mt-2 max-h-40 divide-y divide-slate-100 overflow-y-auto">
                {recent.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {item.displayName}{' '}
                        <span
                          className={
                            item.status === 'safe' ? 'text-emerald-700' : 'text-red-700'
                          }
                        >
                          ({item.status === 'safe' ? 'Safe' : 'Needs Help'})
                        </span>
                      </p>
                      <p className="truncate text-slate-500">
                        {item.locationLabel} · {item.createdAt}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyLink(item)}
                      className="shrink-0 cursor-pointer font-semibold text-blue-700 hover:underline"
                    >
                      Copy
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
