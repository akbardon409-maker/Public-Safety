import { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  LocateFixed,
  Mic,
  Printer,
  Search,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import { DISTRICTS } from '../data/safetyData';
import { ApiError, api } from '../lib/api';
import type {
  AuthUser,
  IncidentCategory,
  IncidentReport,
  IncidentUrgency,
  Lang,
  RegionEmergencyProfile,
} from '../types/safety';

interface ReportPageProps {
  region: RegionEmergencyProfile;
  reports: IncidentReport[];
  authToken: string | null;
  currentUser: AuthUser | null;
  lang?: Lang;
  prefill?: { district?: string; location?: string } | null;
  onClearPrefill: () => void;
  onReportCreated: (report: IncidentReport) => void;
  onDeleteReport: (id: string) => void;
  onToggleConfirmReport?: (id: string) => Promise<void>;
  onOpenSos: () => void;
  onOpenAuth: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

const CATEGORIES: IncidentCategory[] = [
  'Road Hazard',
  'Suspicious Activity',
  'Fire or Smoke',
  'Medical Emergency',
  'Streetlight or Infrastructure',
  'Missing Person',
  'Lost Property',
];

const URGENCY_LEVELS: IncidentUrgency[] = ['Routine', 'Urgent', 'Emergency'];

export function ReportPage({
  region,
  reports,
  authToken,
  currentUser,
  lang = 'en',
  prefill,
  onClearPrefill,
  onReportCreated,
  onDeleteReport,
  onToggleConfirmReport,
  onOpenSos,
  onOpenAuth,
  onNotify,
}: ReportPageProps) {
  const [activeTab, setActiveTab] = useState<'new' | 'track' | 'history'>('new');

  // Form fields
  const [category, setCategory] = useState<IncidentCategory>('Road Hazard');
  const [urgency, setUrgency] = useState<IncidentUrgency>('Urgent');
  const [district, setDistrict] = useState(prefill?.district || 'Saddar');
  const [location, setLocation] = useState(prefill?.location || '');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [occurredAt, setOccurredAt] = useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });
  const [description, setDescription] = useState('');
  const [anonymous, setAnonymous] = useState(!currentUser);
  const [reporterName, setReporterName] = useState(currentUser?.name ?? '');
  const [reporterPhone, setReporterPhone] = useState(currentUser?.phone ?? '');
  const [reporterEmail, setReporterEmail] = useState(currentUser?.email ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] = useState<IncidentReport | null>(null);

  // Tracking lookup
  const [trackCode, setTrackCode] = useState('');
  const [trackResult, setTrackResult] = useState<IncidentReport | null>(null);
  const [trackError, setTrackError] = useState('');
  const [tracking, setTracking] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const userReports = reports.filter((r) => r.isUserSubmitted);

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as Record<string, unknown>;
    const SpeechRecCtor = (win.SpeechRecognition || win.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          continuous: boolean;
          onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
          onerror: (() => void) | null;
          onend: (() => void) | null;
          start: () => void;
          stop: () => void;
        })
      | undefined;

    if (!SpeechRecCtor) {
      onNotify('Voice dictation is not supported in this browser.', 'urgent');
      return;
    }
    try {
      const rec = new SpeechRecCtor();
      rec.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const lastIdx = ev.results.length - 1;
        const transcript = ev.results[lastIdx]?.[0]?.transcript?.trim();
        if (transcript) {
          setDescription((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        onNotify('Could not capture voice input. Check microphone permissions.');
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      onNotify('Unable to start microphone right now.');
    }
  };

  const handleLocate = () => {
    if (!navigator.geolocation) {
      onNotify('Geolocation is unavailable in this browser. Type your nearest landmark.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setLocation(
          `GPS ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`
        );
        onNotify('Exact GPS coordinates attached for Karachi hotspot map.', 'success');
      },
      () => {
        onNotify('Could not read GPS location. Enter the street name or landmark manually.');
      },
      { timeout: 6000 }
    );
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('Image must be smaller than 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoDataUrl(typeof reader.result === 'string' ? reader.result : undefined);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!location.trim()) {
      setError('Please enter a street address, intersection, or landmark.');
      return;
    }
    if (description.trim().length < 15) {
      setError('Please provide at least 15 characters describing what happened.');
      return;
    }
    if (!anonymous && (!reporterName.trim() || (!reporterPhone.trim() && !reporterEmail.trim()))) {
      setError('Provide your name and a phone or email, or enable Anonymous Reporting.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const res = await api.createReport(
        {
          category,
          urgency,
          district,
          location: location.trim(),
          occurredAt,
          description: description.trim(),
          anonymous,
          reporterName: anonymous ? undefined : reporterName.trim(),
          reporterPhone: anonymous ? undefined : reporterPhone.trim() || undefined,
          reporterEmail: anonymous ? undefined : reporterEmail.trim() || undefined,
          photoDataUrl,
          lat: gpsCoords?.lat,
          lon: gpsCoords?.lon,
        },
        authToken
      );
      onReportCreated(res.report);
      setSubmittedReceipt(res.report);
      setLocation('');
      setGpsCoords(null);
      setDescription('');
      setPhotoDataUrl(undefined);
      onClearPrefill();
      onNotify(`Report ${res.report.referenceCode} submitted to server.`, 'success');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to submit report right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackCode.trim();
    if (!cleaned) {
      setTrackError('Enter your incident reference code (e.g. from your submission receipt).');
      return;
    }
    setTrackError('');
    setTrackResult(null);
    setTracking(true);
    try {
      const res = await api.trackReport(cleaned);
      setTrackResult(res.report);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Report not found.');
    } finally {
      setTracking(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">Citizen Incident Desk</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Report & Track Incidents
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Submit hazards or safety issues directly to the Node.js dispatch server.
            Check live responder notes anytime with your reference code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 self-start rounded-lg bg-slate-100 p-1 sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'new'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            New Report
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('track')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'track'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Track Status
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === 'history'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Reports ({userReports.length})
          </button>
        </div>
      </div>

      {activeTab === 'new' && (
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-8">
            {submittedReceipt ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-6 sm:p-8">
                <div className="flex items-center gap-2 text-emerald-800">
                  <CheckCircle2 className="h-5 w-5" />
                  <span className="text-sm font-semibold">Report Saved to Server</span>
                </div>
                <h2 className="font-display mt-3 text-2xl font-bold text-slate-900">
                  Reference ID:{' '}
                  <span className="font-mono tabular-nums">{submittedReceipt.referenceCode}</span>
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  Your report is live on the Neighborhood Safety Map and queued for review in
                  the Admin Operations Panel.
                </p>

                <dl className="mt-6 divide-y divide-emerald-200/70 border-y border-emerald-200/70 text-sm">
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-600">Category</dt>
                    <dd className="font-medium text-slate-900">{submittedReceipt.category}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-600">Urgency</dt>
                    <dd className="font-medium text-slate-900">{submittedReceipt.urgency}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-600">Location</dt>
                    <dd className="font-medium text-slate-900">
                      {submittedReceipt.location} · {submittedReceipt.district}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-slate-600">Status</dt>
                    <dd className="font-semibold text-blue-700">{submittedReceipt.status}</dd>
                  </div>
                </dl>

                <div className="no-print mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Printer className="h-4 w-4" />
                    Print Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTrackCode(submittedReceipt.referenceCode);
                      setTrackResult(submittedReceipt);
                      setActiveTab('track');
                    }}
                    className="cursor-pointer rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                  >
                    Track This Report
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmittedReceipt(null)}
                    className="cursor-pointer px-3 py-2 text-sm font-semibold text-blue-700 hover:underline"
                  >
                    File Another Report
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                noValidate
                className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 sm:p-8"
              >
                {urgency === 'Emergency' && (
                  <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-red-900">
                      If there is an active threat to life, fire, or injury, call{' '}
                      <strong className="font-mono tabular-nums">
                        {region.quickStrip[0]?.number}
                      </strong>{' '}
                      immediately instead of waiting on a written report.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenSos}
                      className="shrink-0 cursor-pointer whitespace-nowrap rounded-md bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Open SOS
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rep-category"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Incident Category
                    </label>
                    <select
                      id="rep-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as IncidentCategory)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700">
                      Urgency Level
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                      {URGENCY_LEVELS.map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setUrgency(level)}
                          className={`cursor-pointer whitespace-nowrap rounded-md py-2 text-xs font-semibold transition-colors ${
                            urgency === level
                              ? level === 'Emergency'
                                ? 'bg-red-600 text-white shadow-sm'
                                : 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rep-district"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      District
                    </label>
                    <select
                      id="rep-district"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    >
                      {DISTRICTS.filter((d) => d !== 'All Districts').map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="rep-date"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Date & Approximate Time
                    </label>
                    <input
                      id="rep-date"
                      type="datetime-local"
                      value={occurredAt}
                      onChange={(e) => setOccurredAt(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="rep-location"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Street Address or Nearest Landmark
                    </label>
                    <button
                      type="button"
                      onClick={handleLocate}
                      className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs font-medium text-blue-700 hover:underline"
                    >
                      <LocateFixed className="h-3.5 w-3.5" />
                      Use My Location
                    </button>
                  </div>
                  <input
                    id="rep-location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g., Main Boulevard near City Park north gate"
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="rep-desc"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Description
                    </label>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={toggleVoiceInput}
                        className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          listening
                            ? 'border-red-300 bg-red-50 text-red-700'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Mic className="h-3.5 w-3.5" />
                        {listening ? 'Stop Dictation' : lang === 'ur' ? 'آواز سے لکھیں' : 'Voice Dictate'}
                      </button>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {description.length} chars
                      </span>
                    </div>
                  </div>
                  <textarea
                    id="rep-desc"
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe the hazard, safety issue, or activity clearly without putting yourself at risk."
                    className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Optional Evidence Photo
                  </label>
                  <div className="mt-2 flex flex-wrap items-center gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                      <Camera className="h-4 w-4" />
                      Choose Image
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoChange}
                        className="sr-only"
                      />
                    </label>
                    {photoDataUrl && (
                      <div className="flex items-center gap-3">
                        <img
                          src={photoDataUrl}
                          alt="Selected report evidence preview"
                          className="h-14 w-20 rounded-md border border-slate-200 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPhotoDataUrl(undefined)}
                          className="cursor-pointer text-xs font-medium text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-5">
                  <label className="flex cursor-pointer items-start gap-3">
                    <input
                      type="checkbox"
                      checked={anonymous}
                      onChange={(e) => setAnonymous(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
                    />
                    <div>
                      <span className="block text-sm font-semibold text-slate-900">
                        Submit anonymously
                      </span>
                      <span className="block text-xs text-slate-500">
                        Your name, phone number, and email will not be attached to this report.
                      </span>
                    </div>
                  </label>

                  {!anonymous && (
                    <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <input
                        type="text"
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                        placeholder="Full name *"
                        aria-label="Full name"
                        className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                      <input
                        type="tel"
                        value={reporterPhone}
                        onChange={(e) => setReporterPhone(e.target.value)}
                        placeholder="Phone number"
                        aria-label="Phone number"
                        className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                      <input
                        type="email"
                        value={reporterEmail}
                        onChange={(e) => setReporterEmail(e.target.value)}
                        placeholder="Email address"
                        aria-label="Email address"
                        className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {error && (
                  <p className="text-xs font-semibold text-red-700" role="alert">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
                  <span className="text-xs text-slate-500">
                    {currentUser
                      ? `Linked to your account (${currentUser.email}).`
                      : 'Sign in anytime to manage your submitted reports.'}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
                  >
                    {submitting ? 'Submitting...' : 'Submit Report'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <aside className="space-y-6 lg:col-span-4">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Before You Submit
              </h2>
              <ul className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
                <li>1. Ensure you are in a safe location before documenting an incident.</li>
                <li>2. Do not confront individuals or approach hazardous electrical lines or fires.</li>
                <li>3. Include clear landmarks, street names, and approximate timing.</li>
                <li>4. Save your reference ID to check live dispatch updates.</li>
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Direct Emergency Numbers
              </h2>
              <div className="mt-4 divide-y divide-slate-100">
                {region.quickStrip.slice(0, 3).map((item) => (
                  <div key={item.label} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-slate-600">{item.label}</span>
                    <a
                      href={`tel:${item.number.replace(/\s+/g, '')}`}
                      className="font-mono font-semibold text-red-700 tabular-nums hover:underline"
                    >
                      {item.number}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {activeTab === 'track' && (
        <div className="mt-8 max-w-2xl space-y-6">
          <form
            onSubmit={handleTrack}
            className="rounded-xl border border-slate-200 bg-white p-6"
          >
            <label htmlFor="track-ref" className="block text-sm font-semibold text-slate-900">
              Enter Incident Reference Code
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Use the reference code shown on your submitted report receipt to check live responder updates.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="track-ref"
                  type="text"
                  value={trackCode}
                  onChange={(e) => setTrackCode(e.target.value)}
                  placeholder="CS-2026-XXXX"
                  className="w-full rounded-md border border-slate-300 py-2.5 pr-3 pl-9 font-mono text-sm uppercase text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={tracking}
                className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {tracking ? 'Checking...' : 'Check Status'}
              </button>
            </div>
            {trackError && (
              <p className="mt-3 text-xs font-medium text-red-700" role="alert">
                {trackError}
              </p>
            )}
          </form>

          {trackResult && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {trackResult.referenceCode}
                </span>
                <span className="font-semibold text-blue-700">{trackResult.status}</span>
              </div>
              <h2 className="font-display mt-2 text-xl font-bold text-slate-900">
                {trackResult.category} — {trackResult.location}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {trackResult.description}
              </p>
              <dl className="mt-5 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">District</dt>
                  <dd className="font-medium text-slate-900">{trackResult.district}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Urgency</dt>
                  <dd className="font-medium text-slate-900">{trackResult.urgency}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-slate-500">Submitted</dt>
                  <dd className="text-slate-700 tabular-nums">{trackResult.createdAt}</dd>
                </div>
                {trackResult.adminNote && (
                  <div className="py-3">
                    <dt className="text-xs font-semibold text-slate-500">
                      Official Responder Note
                    </dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {trackResult.adminNote}
                    </dd>
                  </div>
                )}
              </dl>
              {onToggleConfirmReport && (
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {trackResult.confirmationsCount ?? 0} citizen(s) confirmed this report
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void onToggleConfirmReport(trackResult.id).then(async () => {
                        try {
                          const refreshed = await api.trackReport(trackResult.referenceCode);
                          setTrackResult(refreshed.report);
                        } catch {
                          // Keep previous view
                        }
                      });
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                      trackResult.userConfirmed
                        ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                        : 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                    {trackResult.userConfirmed ? 'Confirmed' : 'Confirm / Me Too'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="mt-8">
          {!currentUser && userReports.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
              <p className="text-base font-semibold text-slate-900">
                Sign in to view and manage your saved report history.
              </p>
              <p className="mt-1 text-sm text-slate-600">
                You can also check any report status anytime using the Track Status tab.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-5 cursor-pointer rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Sign In / Register
              </button>
            </div>
          ) : userReports.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-14 text-center">
              <p className="text-base font-semibold text-slate-900">
                You have not submitted any reports yet.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="mt-5 cursor-pointer rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Create First Report
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {userReports.map((report) => (
                <article
                  key={report.id}
                  className="flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-start"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {report.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-blue-700">{report.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>{report.urgency}</span>
                      <span aria-hidden="true">·</span>
                      <span>{report.district}</span>
                    </div>
                    <h3 className="font-display mt-2 text-lg font-bold text-slate-900">
                      {report.category} — {report.location}
                    </h3>
                    <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">
                      {report.description}
                    </p>
                    {report.adminNote && (
                      <p className="mt-2 text-xs font-medium text-slate-700">
                        Official update: {report.adminNote}
                      </p>
                    )}
                    {(report.photoUrl || report.photoDataUrl) && (
                      <img
                        src={report.photoUrl || report.photoDataUrl}
                        alt={`Attached photo for ${report.referenceCode}`}
                        className="mt-3 h-24 w-36 rounded-md border border-slate-200 object-cover"
                      />
                    )}
                  </div>

                  {authToken && (
                    <button
                      type="button"
                      onClick={() => onDeleteReport(report.id)}
                      aria-label={`Delete report ${report.referenceCode}`}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
