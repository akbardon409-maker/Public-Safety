import { useMemo, useState } from 'react';
import { Bookmark, Check, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { DISTRICTS } from '../data/safetyData';
import type {
  AlertCategory,
  AlertSeverity,
  AlertSubscription,
  SafetyAlert,
} from '../types/safety';

interface AlertsPageProps {
  alerts: SafetyAlert[];
  savedIds: string[];
  readIds: string[];
  subscription: AlertSubscription | null;
  onToggleSave: (id: string) => void;
  onMarkRead: (id: string) => void;
  onSaveSubscription: (sub: AlertSubscription) => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

const CATEGORIES: ('All' | AlertCategory)[] = [
  'All',
  'Weather',
  'Traffic',
  'Medical',
  'Crime',
  'Utility',
];

const SEVERITIES: ('All' | AlertSeverity)[] = ['All', 'Critical', 'Advisory', 'Notice'];

export function AlertsPage({
  alerts,
  savedIds,
  readIds,
  subscription,
  onToggleSave,
  onMarkRead,
  onSaveSubscription,
  onNotify,
}: AlertsPageProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | AlertCategory>('All');
  const [severityFilter, setSeverityFilter] = useState<'All' | AlertSeverity>('All');
  const [districtFilter, setDistrictFilter] = useState<string>('All Districts');
  const [savedOnly, setSavedOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(alerts[0]?.id ?? null);

  // Subscription form state
  const [email, setEmail] = useState(subscription?.email ?? '');
  const [phone, setPhone] = useState(subscription?.phone ?? '');
  const [subDistrict, setSubDistrict] = useState(subscription?.district ?? 'Central Civic');
  const [subCats, setSubCats] = useState<AlertCategory[]>(
    subscription?.categories ?? ['Weather', 'Crime', 'Traffic']
  );
  const [formError, setFormError] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const requestNotifications = async () => {
    if (typeof Notification === 'undefined') {
      onNotify('Browser notifications are not supported on this device.');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === 'granted') {
      onNotify('Live browser alerts enabled for new warnings.', 'success');
    } else {
      onNotify('Browser alert permission was not granted.');
    }
  };

  const filteredAlerts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return alerts.filter((alert) => {
      if (categoryFilter !== 'All' && alert.category !== categoryFilter) return false;
      if (severityFilter !== 'All' && alert.severity !== severityFilter) return false;
      if (districtFilter !== 'All Districts' && alert.district !== districtFilter) return false;
      if (savedOnly && !savedIds.includes(alert.id)) return false;
      if (
        q &&
        !alert.title.toLowerCase().includes(q) &&
        !alert.summary.toLowerCase().includes(q) &&
        !alert.district.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [alerts, categoryFilter, severityFilter, districtFilter, savedOnly, savedIds, query]);

  const toggleSubCat = (cat: AlertCategory) => {
    setSubCats((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubscribe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedEmail && !trimmedPhone) {
      setFormError('Enter an email address or mobile number to save alert preferences.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (subCats.length === 0) {
      setFormError('Select at least one alert category.');
      return;
    }
    setFormError('');
    const next: AlertSubscription = {
      email: trimmedEmail,
      phone: trimmedPhone,
      district: subDistrict,
      categories: subCats,
      smsEnabled: Boolean(trimmedPhone),
      emailEnabled: Boolean(trimmedEmail),
      updatedAt: new Date().toLocaleString(),
    };
    onSaveSubscription(next);
    onNotify('Alert subscription preferences saved to server.', 'success');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">Live Public Advisories</p>
          <h1 className="font-display mt-2 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Safety Alerts & Notices
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
            Filter active weather warnings, road closures, health advisories, and community
            patrol updates. New admin alerts stream here automatically.
          </p>
        </div>

        {notifPerm !== 'unsupported' && (
          <button
            type="button"
            onClick={() => void requestNotifications()}
            className={`shrink-0 cursor-pointer self-start whitespace-nowrap rounded-md border px-4 py-2 text-xs font-semibold transition-colors sm:self-auto ${
              notifPerm === 'granted'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {notifPerm === 'granted' ? 'Browser Alerts On' : 'Enable Browser Alerts'}
          </button>
        )}
      </div>

      {/* Filters Toolbar */}
      <div className="mt-6 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search alerts, streets, or districts"
              aria-label="Search safety alerts"
              className="w-full rounded-md border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={districtFilter}
              onChange={(e) => setDistrictFilter(e.target.value)}
              aria-label="Filter by district"
              className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-700 focus:outline-none"
            >
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSavedOnly((prev) => !prev)}
              className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                savedOnly
                  ? 'border-blue-700 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="h-4 w-4" />
              Saved ({savedIds.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  categoryFilter === cat
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {SEVERITIES.map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  severityFilter === sev
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Alerts List */}
        <div className="lg:col-span-8">
          <p className="mb-3 text-xs text-slate-500 tabular-nums">
            Showing {filteredAlerts.length} of {alerts.length} advisories
          </p>

          {filteredAlerts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
              <p className="text-base font-semibold text-slate-900">
                {alerts.length === 0
                  ? 'No active safety advisories published yet.'
                  : 'No alerts match your current filters.'}
              </p>
              {alerts.length === 0 ? (
                <p className="mt-1.5 text-sm text-slate-500">
                  New advisories published from the Admin Panel will appear here live.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('All');
                    setSeverityFilter('All');
                    setDistrictFilter('All Districts');
                    setSavedOnly(false);
                    setQuery('');
                  }}
                  className="mt-4 cursor-pointer text-sm font-semibold text-blue-700 hover:underline"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
              {filteredAlerts.map((alert) => {
                const isExpanded = expandedId === alert.id;
                const isSaved = savedIds.includes(alert.id);
                const isRead = readIds.includes(alert.id);
                const severityColor =
                  alert.severity === 'Critical'
                    ? 'text-red-700'
                    : alert.severity === 'Advisory'
                    ? 'text-amber-800'
                    : 'text-slate-700';

                return (
                  <article key={alert.id} className="p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-semibold ${severityColor}`}>{alert.severity}</span>
                        <span aria-hidden="true">·</span>
                        <span>{alert.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{alert.district}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{alert.issuedAt}</span>
                        {isRead && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-400">Read</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleSave(alert.id)}
                        className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap font-medium transition-colors ${
                          isSaved ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <Bookmark className="h-3.5 w-3.5" fill={isSaved ? 'currentColor' : 'none'} />
                        {isSaved ? 'Saved' : 'Save'}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const next = isExpanded ? null : alert.id;
                        setExpandedId(next);
                        if (next && !isRead) onMarkRead(alert.id);
                      }}
                      className="mt-2 flex w-full cursor-pointer items-start justify-between gap-4 text-left"
                    >
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        {alert.title}
                      </h2>
                      <span className="mt-1 shrink-0 text-slate-400">
                        {isExpanded ? (
                          <ChevronUp className="h-5 w-5" />
                        ) : (
                          <ChevronDown className="h-5 w-5" />
                        )}
                      </span>
                    </button>

                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{alert.summary}</p>

                    {isExpanded && (
                      <div className="mt-5 space-y-4 border-t border-slate-100 pt-5 text-sm">
                        <p className="leading-relaxed text-slate-700">{alert.details}</p>

                        <div>
                          <h3 className="text-xs font-semibold text-slate-900">
                            Recommended Actions
                          </h3>
                          <ul className="mt-2 space-y-2 text-slate-700">
                            {alert.guidance.map((step, i) => (
                              <li key={i} className="flex items-start gap-2.5">
                                <span className="mt-0.5 font-mono text-xs font-semibold text-slate-400 tabular-nums">
                                  0{i + 1}
                                </span>
                                <span className="leading-relaxed">{step}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500">
                          <span>Issued by {alert.authority}</span>
                          <span className="tabular-nums">Effective until {alert.expiresAt}</span>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Alert Subscription Sidebar */}
        <aside className="lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Alert Preferences
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              Save which districts and advisory types you want to follow. Stored locally in
              this frontend preview.
            </p>

            <form onSubmit={handleSubscribe} className="mt-5 space-y-4" noValidate>
              <div>
                <label htmlFor="sub-email" className="block text-xs font-semibold text-slate-700">
                  Email address
                </label>
                <input
                  id="sub-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="resident@example.com"
                  className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="sub-phone" className="block text-xs font-semibold text-slate-700">
                  Mobile number (optional)
                </label>
                <input
                  id="sub-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+92 300 1234567"
                  className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="sub-district" className="block text-xs font-semibold text-slate-700">
                  Home district
                </label>
                <select
                  id="sub-district"
                  value={subDistrict}
                  onChange={(e) => setSubDistrict(e.target.value)}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {DISTRICTS.filter((d) => d !== 'All Districts').map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  Alert categories
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(['Weather', 'Traffic', 'Medical', 'Crime', 'Utility'] as AlertCategory[]).map(
                    (cat) => {
                      const active = subCats.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => toggleSubCat(cat)}
                          className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium transition-colors ${
                            active
                              ? 'border-blue-700 bg-blue-50 text-blue-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <Check className={`h-3.5 w-3.5 ${active ? 'opacity-100' : 'opacity-20'}`} />
                          {cat}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {formError && (
                <p className="text-xs font-medium text-red-700" role="alert">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                className="w-full cursor-pointer rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                Save Preferences
              </button>

              {subscription && (
                <p className="text-xs text-slate-500">
                  Last updated {subscription.updatedAt} for {subscription.district}.
                </p>
              )}
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
