import {
  ArrowRight,
  CheckCircle2,
  CloudRain,
  Copy,
  LocateFixed,
  MapPin,
  PhoneCall,
} from 'lucide-react';
import { SAFETY_IMAGES } from '../data/safetyData';
import { t } from '../lib/i18n';
import type {
  IncidentReport,
  Lang,
  LiveWeatherData,
  PageRoute,
  RegionEmergencyProfile,
  SafetyAlert,
} from '../types/safety';
import { SafeImage } from './SafeImage';

interface OverviewPageProps {
  region: RegionEmergencyProfile;
  alerts: SafetyAlert[];
  reports: IncidentReport[];
  facilitiesCount: number;
  liveWeather: LiveWeatherData | null;
  weatherLoading: boolean;
  onDetectWeather: () => void;
  checkedCount: number;
  totalChecklistCount: number;
  lang?: Lang;
  onNavigate: (route: PageRoute) => void;
  onOpenDirectoryTab: (tab: 'numbers' | 'guides' | 'plan') => void;
  onOpenCheckIn?: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

export function OverviewPage({
  region,
  alerts,
  reports,
  facilitiesCount,
  liveWeather,
  weatherLoading,
  onDetectWeather,
  checkedCount,
  totalChecklistCount,
  lang = 'en',
  onNavigate,
  onOpenDirectoryTab,
  onOpenCheckIn,
  onNotify,
}: OverviewPageProps) {
  const tx = t(lang);
  const criticalAlert = alerts.find((a) => a.severity === 'Critical') ?? alerts[0];
  const activeCriticalCount = alerts.filter((a) => a.severity === 'Critical').length;

  const copyNumber = async (label: string, num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      onNotify(`${label} number (${num}) copied.`, 'success');
    } catch {
      onNotify(`Dial ${num} for ${label}.`);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      {/* Hero Split */}
      <section className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
        <div className="flex flex-col justify-between lg:col-span-5">
          <div>
            <p className="text-xs font-semibold text-blue-700">
              {tx.heroKicker} · {region.shortLabel}
            </p>
            <h1
              className="font-display mt-3 font-bold tracking-tight text-slate-900"
              style={{ fontSize: 'clamp(2.25rem, 3.6vw, 3.35rem)', lineHeight: 1.08 }}
            >
              {tx.heroTitle}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
              {tx.heroBody}
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('report')}
              className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              {tx.reportCta}
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="cursor-pointer whitespace-nowrap border-b border-slate-300 py-1 text-sm font-semibold text-slate-800 transition-colors hover:border-slate-900 hover:text-slate-950"
            >
              {tx.viewAlerts} ({alerts.length})
            </button>
            {onOpenCheckIn && (
              <button
                type="button"
                onClick={onOpenCheckIn}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                I&apos;m Safe Check-In
              </button>
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 lg:col-span-7">
          <SafeImage
            src={SAFETY_IMAGES.hero}
            alt="Modern civic center and public safety plaza illuminated at twilight"
            fallbackLabel="Civic Safety Operations Center"
            className="h-64 w-full object-cover sm:h-80 lg:h-full lg:min-h-[380px]"
          />
        </div>
      </section>

      {/* Full-Width 4-Column Quick Emergency Strip */}
      <section aria-label="Quick emergency numbers" className="mt-8">
        <div className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
          {region.quickStrip.map((item, index) => (
            <div
              key={item.label}
              className={`flex flex-col justify-between p-5 ${
                index > 0 ? 'sm:border-l sm:border-slate-200' : ''
              } ${index >= 2 ? 'sm:border-t sm:border-slate-200 lg:border-t-0' : ''}`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-slate-600">{item.label}</p>
                <button
                  type="button"
                  onClick={() => copyNumber(item.label, item.number)}
                  aria-label={`Copy ${item.label} number`}
                  className="cursor-pointer text-slate-400 transition-colors hover:text-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <a
                href={`tel:${item.number.replace(/\s+/g, '')}`}
                className="mt-2 inline-flex items-center gap-2 font-mono text-3xl font-semibold tracking-tight text-slate-900 tabular-nums transition-colors hover:text-red-700"
              >
                {item.number}
                <PhoneCall className="h-4 w-4 text-red-600" />
              </a>
              <p className="mt-1.5 text-xs text-slate-500">{item.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Live Local Weather & Safety Status (Open-Meteo) */}
      <section className="mt-8 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CloudRain className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />
            <div>
              {liveWeather ? (
                <>
                  <p className="text-xs font-semibold text-slate-900">
                    Live Conditions · {liveWeather.placeName}
                    <span className="ml-2 font-normal text-slate-500">
                      Updated {liveWeather.observedAt}
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm text-slate-700">
                    <span className="font-semibold tabular-nums">{liveWeather.temperatureC}°C</span>
                    {' · '}
                    {liveWeather.condition}
                    {' · Wind '}
                    <span className="tabular-nums">{liveWeather.windKmh} km/h</span>
                    {' · Rain '}
                    <span className="tabular-nums">{liveWeather.precipitationMm} mm</span>
                    {' — '}
                    <span
                      className={
                        liveWeather.riskLevel === 'Critical'
                          ? 'font-semibold text-red-700'
                          : liveWeather.riskLevel === 'Advisory'
                          ? 'font-semibold text-amber-800'
                          : 'text-slate-600'
                      }
                    >
                      {liveWeather.riskMessage}
                    </span>
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-slate-900">
                    Live Local Weather & Nearby Emergency Services
                  </p>
                  <p className="mt-0.5 text-sm text-slate-600">
                    Share your GPS location to load real weather conditions and nearby hospitals, police, and fire stations.
                  </p>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onDetectWeather}
            disabled={weatherLoading}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 self-start whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 sm:self-center"
          >
            <LocateFixed className="h-3.5 w-3.5 text-blue-700" />
            {weatherLoading
              ? 'Loading Live Data...'
              : liveWeather
              ? 'Refresh Live Data'
              : 'Use My Location'}
          </button>
        </div>
      </section>

      {/* Featured Critical Advisory */}
      {criticalAlert && (
        <section className="mt-8 rounded-xl border border-red-200 bg-red-50/55 p-6 sm:p-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-red-800">
                <span className="font-semibold">
                  {activeCriticalCount} Critical {activeCriticalCount === 1 ? 'Advisory' : 'Advisories'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{criticalAlert.district}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Issued {criticalAlert.issuedAt}</span>
              </div>
              <h2 className="font-display mt-2 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {criticalAlert.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {criticalAlert.summary}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="inline-flex shrink-0 cursor-pointer items-center gap-2 self-start whitespace-nowrap rounded-md border border-red-300 bg-white px-4 py-2.5 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 lg:self-center"
            >
              {tx.readGuidance}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Core Safety Capabilities — Asymmetric Editorial Grid */}
      <section className="mt-16">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              {tx.coreServices}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {tx.coreSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenDirectoryTab('numbers')}
            className="cursor-pointer self-start whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline sm:self-auto"
          >
            {tx.allNumbers}
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Primary Wide Card */}
          <article className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <SafeImage
              src={SAFETY_IMAGES.community}
              alt="Community safety officers and paramedic speaking with citizens in a public plaza"
              fallbackLabel="Neighborhood Safety & Response"
              className="h-60 w-full object-cover sm:h-72"
            />
            <div className="flex flex-1 flex-col justify-between p-6">
              <div>
                <p className="text-xs text-slate-500">
                  01 · Neighborhood Awareness · Interactive Zones
                </p>
                <h3 className="font-display mt-2 text-xl font-bold text-slate-900">
                  Interactive City Safety Map
                </h3>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
                  Locate nearby police precincts, fire stations, emergency hospitals, and
                  flood-safe shelters alongside active citizen-reported hazards across every
                  district.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4">
                <span className="text-xs text-slate-500 tabular-nums">
                  {facilitiesCount} facilities loaded · {reports.length} live reports
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('map')}
                  className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                >
                  <MapPin className="h-4 w-4" />
                  {tx.openMap}
                </button>
              </div>
            </div>
          </article>

          {/* Secondary Stacked Cards */}
          <div className="flex flex-col gap-6 lg:col-span-5">
            <article className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
              <SafeImage
                src={SAFETY_IMAGES.preparedness}
                alt="Organized household emergency preparedness kit with first aid supplies, flashlight, water, and radio"
                fallbackLabel="Emergency Preparedness Kit"
                className="h-44 w-full object-cover"
              />
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    02 · Preparedness · {checkedCount}/{totalChecklistCount} items ready
                  </p>
                  <h3 className="font-display mt-1.5 text-lg font-bold text-slate-900">
                    Checklists & Family Safety Plan
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Step-by-step guides for earthquakes, fires, floods, and a printable
                    household emergency card.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDirectoryTab('guides')}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 self-start whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                >
                  {tx.openChecklists}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </article>

            <article className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
              <SafeImage
                src={SAFETY_IMAGES.fireRescue}
                alt="Modern fire and rescue truck parked outside a contemporary civic fire station"
                fallbackLabel="Incident Reporting & Dispatch"
                className="h-44 w-full object-cover"
              />
              <div className="flex flex-1 flex-col justify-between p-5">
                <div>
                  <p className="text-xs text-slate-500">
                    03 · Citizen Reporting · Anonymous Option
                  </p>
                  <h3 className="font-display mt-1.5 text-lg font-bold text-slate-900">
                    Report Hazards & Track Status
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                    Submit road hazards, lighting outages, or suspicious activity with an
                    instant tracking reference.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('report')}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 self-start whitespace-nowrap text-sm font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                >
                  {tx.submitReport}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Latest Alerts + Community Reports Split */}
      <section className="mt-16 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="flex items-end justify-between border-b border-slate-200 pb-3">
            <h2 className="font-display text-xl font-bold text-slate-900">
              {tx.latestAdvisories}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="cursor-pointer whitespace-nowrap text-xs font-semibold text-blue-700 hover:underline"
            >
              {tx.seeAll}
            </button>
          </div>
          <div className="divide-y divide-slate-200">
            {alerts.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                No official advisories have been published yet. Admins can post live alerts from the Admin Panel.
              </p>
            ) : (
              alerts.slice(0, 4).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="group block w-full cursor-pointer py-4 text-left transition-colors hover:bg-slate-50/80"
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span
                      className={
                        alert.severity === 'Critical'
                          ? 'font-semibold text-red-700'
                          : alert.severity === 'Advisory'
                          ? 'font-semibold text-amber-800'
                          : 'font-semibold text-slate-700'
                      }
                    >
                      {alert.severity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{alert.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{alert.district}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{alert.issuedAt}</span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900 group-hover:text-blue-700">
                    {alert.title}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="flex items-end justify-between border-b border-slate-200 pb-3">
            <h2 className="font-display text-xl font-bold text-slate-900">
              {tx.recentReports}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('report')}
              className="cursor-pointer whitespace-nowrap text-xs font-semibold text-blue-700 hover:underline"
            >
              {tx.fileReport}
            </button>
          </div>
          <div className="divide-y divide-slate-200">
            {reports.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                No community incident reports submitted yet.
              </p>
            ) : (
              reports.slice(0, 4).map((report) => (
                <div key={report.id} className="py-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm font-semibold text-slate-900">{report.category}</p>
                    <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                      {report.referenceCode}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{report.location}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{report.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{report.district}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{report.createdAt}</span>
                    {report.isUserSubmitted && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-blue-700">Submitted by you</span>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
