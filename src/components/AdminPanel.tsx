import { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Download,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { DEPARTMENT_LABELS, DISTRICTS } from '../data/safetyData';
import { ApiError, api } from '../lib/api';
import { downloadCsv } from '../lib/csv';
import type {
  AdminDepartment,
  AdminOverviewData,
  AdminSosLogEntry,
  AlertCategory,
  AlertSeverity,
  AuditLogEntry,
  AuthUser,
  FacilityType,
  IncidentReport,
  NotificationConfigStatus,
  NotificationLogEntry,
  ReportStatus,
  SafetyAlert,
  SafetyFacility,
  StoredSubscriptionRecord,
  UserRole,
} from '../types/safety';

type AdminTab =
  | 'overview'
  | 'reports'
  | 'alerts'
  | 'facilities'
  | 'users'
  | 'delivery'
  | 'sos'
  | 'audit'
  | 'security';

interface AdminPanelProps {
  token: string;
  user: AuthUser;
  alerts: SafetyAlert[];
  liveRefreshKey?: number;
  onUserUpdated: (user: AuthUser) => void;
  onAlertsUpdated: () => Promise<void>;
  onReportsUpdated: () => Promise<void>;
  onSignOut: () => void;
  onNotify: (text: string, tone?: 'neutral' | 'success' | 'urgent') => void;
}

const REPORT_STATUSES: ReportStatus[] = [
  'Submitted',
  'Under Review',
  'Dispatched',
  'Resolved',
];

export function AdminPanel({
  token,
  user,
  alerts,
  liveRefreshKey = 0,
  onUserUpdated,
  onAlertsUpdated,
  onReportsUpdated,
  onSignOut,
  onNotify,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [reports, setReports] = useState<IncidentReport[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [subscriptions, setSubscriptions] = useState<StoredSubscriptionRecord[]>([]);
  const [sosLogs, setSosLogs] = useState<AdminSosLogEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [facilities, setFacilities] = useState<SafetyFacility[]>([]);
  const [notifConfig, setNotifConfig] = useState<NotificationConfigStatus | null>(null);
  const [notifLogs, setNotifLogs] = useState<NotificationLogEntry[]>([]);
  const [testChannel, setTestChannel] = useState<'email' | 'sms'>('email');
  const [testRecipient, setTestRecipient] = useState('');
  const [testSending, setTestSending] = useState(false);

  const isSuperAdmin = (user.department ?? 'all') === 'all';

  const [reportFilter, setReportFilter] = useState<'All' | ReportStatus>('All');
  const [reportSearch, setReportSearch] = useState('');
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<ReportStatus>('Submitted');
  const [draftNote, setDraftNote] = useState('');

  // Create alert form
  const [showAlertForm, setShowAlertForm] = useState(false);
  const [alertTitle, setAlertTitle] = useState('');
  const [alertCategory, setAlertCategory] = useState<AlertCategory>('Weather');
  const [alertSeverity, setAlertSeverity] = useState<AlertSeverity>('Advisory');
  const [alertDistrict, setAlertDistrict] = useState('Saddar');
  const [alertExpires, setAlertExpires] = useState('Tomorrow, 18:00');
  const [alertSummary, setAlertSummary] = useState('');
  const [alertDetails, setAlertDetails] = useState('');
  const [alertGuidance, setAlertGuidance] = useState('');
  const [alertAuthority, setAlertAuthority] = useState('CivicShield Karachi Operations Desk');
  const [alertError, setAlertError] = useState('');

  // Create real facility form
  const [facName, setFacName] = useState('');
  const [facType, setFacType] = useState<FacilityType>('hospital');
  const [facDistrict, setFacDistrict] = useState('Saddar');
  const [facAddress, setFacAddress] = useState('');
  const [facPhone, setFacPhone] = useState('');
  const [facHours, setFacHours] = useState('Open 24 hours');
  const [facNote, setFacNote] = useState('');
  const [facError, setFacError] = useState('');

  // 2FA setup state
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupUri, setSetupUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePass, setDisablePass] = useState('');
  const [secError, setSecError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, reps, usrs, subs, sos, aud, facs, notifs] = await Promise.all([
        api.adminOverview(token),
        api.adminReports(token),
        api.adminUsers(token),
        api.adminSubscriptions(token),
        api.adminSosLogs(token),
        api.adminAuditLogs(token),
        api.getFacilities(),
        api.adminNotifications(token),
      ]);
      setOverview(ov);
      setReports(reps.reports);
      setUsers(usrs.users);
      setSubscriptions(subs.subscriptions);
      setSosLogs(sos.sosLogs);
      setAuditLogs(aud.auditLogs);
      setFacilities(facs.facilities);
      setNotifConfig(notifs.config);
      setNotifLogs(notifs.logs);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        onNotify('Admin session expired. Please sign in again.', 'urgent');
        onSignOut();
      } else {
        onNotify('Failed to load admin records.');
      }
    } finally {
      setLoading(false);
    }
  }, [token, onNotify, onSignOut]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, liveRefreshKey]);

  const handleSaveReportUpdate = async (id: string) => {
    try {
      await api.adminUpdateReport(
        id,
        { status: draftStatus, adminNote: draftNote.trim() },
        token
      );
      setEditingReportId(null);
      await Promise.all([loadAll(), onReportsUpdated()]);
      onNotify(`Report status updated to ${draftStatus}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'urgent');
    }
  };

  const handleDeleteReport = async (id: string, refCode: string) => {
    try {
      await api.deleteReport(id, token);
      await Promise.all([loadAll(), onReportsUpdated()]);
      onNotify(`Deleted report ${refCode}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'urgent');
    }
  };

  const handlePublishAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertError('');
    const guidanceLines = alertGuidance
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (guidanceLines.length === 0) {
      setAlertError('Add at least one recommended action step.');
      return;
    }
    try {
      await api.adminCreateAlert(
        {
          title: alertTitle.trim(),
          category: alertCategory,
          severity: alertSeverity,
          district: alertDistrict,
          expiresAt: alertExpires.trim(),
          summary: alertSummary.trim(),
          details: alertDetails.trim(),
          guidance: guidanceLines,
          authority: alertAuthority.trim(),
        },
        token
      );
      setAlertTitle('');
      setAlertSummary('');
      setAlertDetails('');
      setAlertGuidance('');
      setShowAlertForm(false);
      await Promise.all([loadAll(), onAlertsUpdated()]);
      onNotify('Public safety alert published live to all connected clients.', 'success');
    } catch (err) {
      setAlertError(err instanceof Error ? err.message : 'Could not publish alert.');
    }
  };

  const handleDeleteAlert = async (id: string) => {
    try {
      await api.adminDeleteAlert(id, token);
      await Promise.all([loadAll(), onAlertsUpdated()]);
      onNotify('Safety alert removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete alert.', 'urgent');
    }
  };

  const handleToggleUserStatus = async (target: AuthUser) => {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    try {
      await api.adminSetUserStatus(target.id, nextStatus, token);
      await loadAll();
      onNotify(`${target.email} is now ${nextStatus}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'urgent');
    }
  };

  const handleAssignUserRole = async (
    target: AuthUser,
    nextRole: UserRole,
    nextDept: AdminDepartment
  ) => {
    try {
      await api.adminSetUserRole(target.id, nextRole, nextDept, token);
      await loadAll();
      onNotify(
        `${target.email} assigned to ${nextRole === 'admin' ? DEPARTMENT_LABELS[nextDept] : 'Citizen'}.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Role update failed.', 'urgent');
    }
  };

  const handleSendTestDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testRecipient.trim()) {
      onNotify('Enter a recipient email or phone number.', 'urgent');
      return;
    }
    setTestSending(true);
    try {
      const res = await api.adminSendTestNotification(
        { channel: testChannel, recipient: testRecipient.trim() },
        token
      );
      await loadAll();
      if (res.result.status === 'sent') {
        onNotify(`Test ${testChannel.toUpperCase()} sent via ${res.result.provider}!`, 'success');
      } else {
        onNotify(
          res.result.errorMessage || `Status: ${res.result.status}`,
          'neutral'
        );
      }
      setTestRecipient('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Test send failed.', 'urgent');
    } finally {
      setTestSending(false);
    }
  };

  const handleStart2fa = async () => {
    setSecError('');
    try {
      const res = await api.adminStart2fa(token);
      setSetupSecret(res.secret);
      setSetupUri(res.otpauthUri);
      onNotify('Add the secret key to Google Authenticator or Authy.', 'success');
    } catch (err) {
      setSecError(err instanceof Error ? err.message : 'Could not start 2FA setup.');
    }
  };

  const handleConfirm2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecError('');
    try {
      const res = await api.adminConfirm2fa(totpCode.trim(), token);
      onUserUpdated(res.user);
      setSetupSecret(null);
      setSetupUri(null);
      setTotpCode('');
      await loadAll();
      onNotify('Two-factor authentication is now enabled.', 'success');
    } catch (err) {
      setSecError(err instanceof Error ? err.message : 'Verification code mismatch.');
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecError('');
    try {
      const res = await api.adminDisable2fa(disablePass, token);
      onUserUpdated(res.user);
      setDisablePass('');
      await loadAll();
      onNotify('Two-factor authentication disabled.');
    } catch (err) {
      setSecError(err instanceof Error ? err.message : 'Could not disable 2FA.');
    }
  };

  const handleAddFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    setFacError('');
    try {
      await api.adminCreateFacility(
        {
          name: facName.trim(),
          type: facType,
          district: facDistrict,
          address: facAddress.trim(),
          phone: facPhone.trim(),
          hours: facHours.trim() || 'Open 24 hours',
          capacityNote: facNote.trim(),
        },
        token
      );
      setFacName('');
      setFacAddress('');
      setFacPhone('');
      setFacNote('');
      await loadAll();
      onNotify('Real safety facility saved to database.', 'success');
    } catch (err) {
      setFacError(err instanceof Error ? err.message : 'Unable to save facility.');
    }
  };

  const handleDeleteFacility = async (id: string) => {
    try {
      await api.adminDeleteFacility(id, token);
      await loadAll();
      onNotify('Facility deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'urgent');
    }
  };

  const exportReportsCsv = () => {
    downloadCsv(
      'civicshield-reports.csv',
      ['Reference', 'Category', 'Urgency', 'Status', 'District', 'Location', 'Reporter', 'Created', 'Admin Note'],
      reports.map((r) => [
        r.referenceCode,
        r.category,
        r.urgency,
        r.status,
        r.district,
        r.location,
        r.anonymous ? 'Anonymous' : r.reporterName || '',
        r.createdAt,
        r.adminNote || '',
      ])
    );
    onNotify('Reports CSV downloaded.', 'success');
  };

  const exportUsersCsv = () => {
    downloadCsv(
      'civicshield-users.csv',
      ['Name', 'Email', 'Role', 'District', 'Status', 'Verified', 'Created'],
      users.map((u) => [
        u.name,
        u.email,
        u.role,
        u.district,
        u.status,
        u.emailVerified ? 'Yes' : 'No',
        u.createdAt,
      ])
    );
    onNotify('Users CSV downloaded.', 'success');
  };

  const exportAuditCsv = () => {
    downloadCsv(
      'civicshield-audit-log.csv',
      ['Timestamp', 'Administrator', 'Action', 'Target'],
      auditLogs.map((a) => [a.createdAt, a.actorEmail, a.action, a.target])
    );
    onNotify('Audit log CSV downloaded.', 'success');
  };

  const filteredReports = reports.filter((r) => {
    if (reportFilter !== 'All' && r.status !== reportFilter) return false;
    const q = reportSearch.trim().toLowerCase();
    if (
      q &&
      !r.referenceCode.toLowerCase().includes(q) &&
      !r.category.toLowerCase().includes(q) &&
      !r.location.toLowerCase().includes(q) &&
      !r.district.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'Overview & Analytics' },
    { id: 'reports', label: `Reports (${reports.length})` },
    { id: 'alerts', label: `Alerts (${alerts.length})` },
    { id: 'facilities', label: `Facilities (${facilities.length})` },
    { id: 'users', label: `Users & Roles (${users.length})` },
    { id: 'delivery', label: `Email/SMS (${notifLogs.length})` },
    { id: 'sos', label: 'SOS & Subs' },
    { id: 'audit', label: 'Audit Log' },
    { id: 'security', label: 'Security (2FA)' },
  ];

  const districtEntries = overview
    ? Object.entries(overview.reportsByDistrict).sort((a, b) => b[1] - a[1])
    : [];
  const maxDistrictCount = Math.max(1, ...districtEntries.map(([, c]) => c));

  const categoryEntries = overview
    ? Object.entries(overview.reportsByCategory).sort((a, b) => b[1] - a[1])
    : [];
  const maxCategoryCount = Math.max(1, ...categoryEntries.map(([, c]) => c));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold text-blue-700">
            Admin Console · {user.email} ·{' '}
            <span className="text-slate-700">
              {DEPARTMENT_LABELS[user.department ?? 'all']}
            </span>
          </p>
          <h1 className="font-display mt-1.5 text-3xl font-bold tracking-tight text-slate-900">
            Operations & Dispatch Panel
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === t.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Overview & Analytics Tab */}
      {tab === 'overview' && overview && (
        <div className="mt-8 space-y-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">Active Safety Alerts</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {overview.stats.activeAlerts}
              </p>
              <p className="mt-1 text-xs text-red-700 tabular-nums">
                {overview.stats.criticalAlerts} critical warnings
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">Open Citizen Reports</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {overview.stats.openReports}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {overview.stats.totalReports} total in SQLite DB
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">Registered Citizens</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {overview.stats.citizensCount}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {overview.stats.subscriptionsCount} alert subscribers
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">SOS Check-In Events</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {overview.stats.sosLogsCount}
              </p>
              <p className="mt-1 text-xs text-slate-500">Includes Safe-Walk expiries</p>
            </div>
          </div>

          {/* Analytics Charts Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">
                District Incident Hotspots
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Total reports grouped by neighborhood district
              </p>
              <div className="mt-5 space-y-3.5">
                {districtEntries.map(([district, count]) => (
                  <div key={district}>
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>{district}</span>
                      <span className="font-mono tabular-nums">{count}</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-700 transition-all"
                        style={{ width: `${Math.round((count / maxDistrictCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
                {districtEntries.length === 0 && (
                  <p className="text-xs text-slate-500">No incident data yet.</p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Incidents by Category
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Distribution across reported hazard categories
              </p>
              <div className="mt-5 space-y-3.5">
                {categoryEntries.map(([cat, count]) => (
                  <div key={cat}>
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>{cat}</span>
                      <span className="font-mono tabular-nums">{count}</span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-slate-900 transition-all"
                        style={{ width: `${Math.round((count / maxCategoryCount) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
                {categoryEntries.length === 0 && (
                  <p className="text-xs text-slate-500">No category data yet.</p>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Reports Awaiting Resolution
              </h2>
              <div className="mt-4 divide-y divide-slate-100">
                {overview.recentUrgentReports.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {r.category} — {r.location}
                      </p>
                      <p className="text-xs text-slate-500">
                        <span className="font-mono tabular-nums">{r.referenceCode}</span> ·{' '}
                        {r.district} · {r.urgency}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('reports');
                        setEditingReportId(r.id);
                        setDraftStatus(r.status);
                        setDraftNote(r.adminNote ?? '');
                      }}
                      className="shrink-0 cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
                    >
                      Manage
                    </button>
                  </div>
                ))}
                {overview.recentUrgentReports.length === 0 && (
                  <p className="py-6 text-sm text-slate-500">All reports are resolved.</p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Status Breakdown
              </h2>
              <div className="mt-4 space-y-3">
                {REPORT_STATUSES.map((status) => {
                  const count = overview.reportsByStatus[status] ?? 0;
                  const pct =
                    overview.stats.totalReports > 0
                      ? Math.round((count / overview.stats.totalReports) * 100)
                      : 0;
                  return (
                    <div key={status}>
                      <div className="flex justify-between text-xs font-medium text-slate-700">
                        <span>{status}</span>
                        <span className="font-mono tabular-nums">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-emerald-700 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reports Management Tab */}
      {tab === 'reports' && (
        <div className="mt-8 space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder="Search code, category, or street"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={exportReportsCsv}
                className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['All', ...REPORT_STATUSES] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReportFilter(st)}
                  className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium ${
                    reportFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {filteredReports.map((r) => {
              const isEditing = editingReportId === r.id;
              const imgSrc = r.photoUrl || r.photoDataUrl;
              return (
                <article key={r.id} className="p-5 sm:p-6">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {r.referenceCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-blue-700">{r.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>{r.urgency}</span>
                        <span aria-hidden="true">·</span>
                        <span>{r.district}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700 tabular-nums">
                          {r.confirmationsCount ?? 0} confirmed
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{r.createdAt}</span>
                      </div>
                      <h3 className="font-display mt-1.5 text-lg font-bold text-slate-900">
                        {r.category} — {r.location}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                        {r.description}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Reporter:{' '}
                        {r.anonymous
                          ? 'Anonymous'
                          : `${r.reporterName || 'Named'} ${r.reporterPhone ? `· ${r.reporterPhone}` : ''} ${r.reporterEmail ? `· ${r.reporterEmail}` : ''}`}
                      </p>
                      {r.adminNote && !isEditing && (
                        <p className="mt-2 text-xs font-medium text-slate-700">
                          Official note: {r.adminNote}
                        </p>
                      )}
                      {imgSrc && (
                        <img
                          src={imgSrc}
                          alt={`Evidence for ${r.referenceCode}`}
                          className="mt-3 h-24 w-36 rounded-md border border-slate-200 object-cover"
                        />
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            setEditingReportId(null);
                          } else {
                            setEditingReportId(r.id);
                            setDraftStatus(r.status);
                            setDraftNote(r.adminNote ?? '');
                          }
                        }}
                        className="cursor-pointer whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        {isEditing ? 'Cancel' : 'Update Status'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteReport(r.id, r.referenceCode)}
                        aria-label={`Delete report ${r.referenceCode}`}
                        className="cursor-pointer rounded-md border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <select
                          value={draftStatus}
                          onChange={(e) => setDraftStatus(e.target.value as ReportStatus)}
                          aria-label="Report status"
                          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                        >
                          {REPORT_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          placeholder="Responder / dispatch note visible to citizen tracker"
                          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none sm:col-span-2"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleSaveReportUpdate(r.id)}
                        className="cursor-pointer rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Save Update
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
            {filteredReports.length === 0 && (
              <p className="px-6 py-10 text-center text-sm text-slate-500">
                No reports match this filter.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Alerts Management Tab */}
      {tab === 'alerts' && (
        <div className="mt-8 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-slate-900">
              Published Safety Advisories
            </h2>
            <button
              type="button"
              onClick={() => setShowAlertForm((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              {showAlertForm ? 'Close Form' : 'Publish New Alert'}
            </button>
          </div>

          {showAlertForm && (
            <form
              onSubmit={handlePublishAlert}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"
              noValidate
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <input
                  type="text"
                  value={alertTitle}
                  onChange={(e) => setAlertTitle(e.target.value)}
                  placeholder="Advisory headline *"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none sm:col-span-2"
                />
                <select
                  value={alertSeverity}
                  onChange={(e) => setAlertSeverity(e.target.value as AlertSeverity)}
                  aria-label="Severity"
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="Critical">Critical</option>
                  <option value="Advisory">Advisory</option>
                  <option value="Notice">Notice</option>
                </select>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <select
                  value={alertCategory}
                  onChange={(e) => setAlertCategory(e.target.value as AlertCategory)}
                  aria-label="Category"
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="Weather">Weather</option>
                  <option value="Traffic">Traffic</option>
                  <option value="Medical">Medical</option>
                  <option value="Crime">Crime</option>
                  <option value="Utility">Utility</option>
                </select>
                <select
                  value={alertDistrict}
                  onChange={(e) => setAlertDistrict(e.target.value)}
                  aria-label="District"
                  className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {DISTRICTS.filter((d) => d !== 'All Districts').map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={alertExpires}
                  onChange={(e) => setAlertExpires(e.target.value)}
                  placeholder="Effective until"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <input
                type="text"
                value={alertSummary}
                onChange={(e) => setAlertSummary(e.target.value)}
                placeholder="Short summary for alert feed *"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <textarea
                rows={3}
                value={alertDetails}
                onChange={(e) => setAlertDetails(e.target.value)}
                placeholder="Full official details *"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <textarea
                rows={3}
                value={alertGuidance}
                onChange={(e) => setAlertGuidance(e.target.value)}
                placeholder="Recommended actions (one step per line) *"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                type="text"
                value={alertAuthority}
                onChange={(e) => setAlertAuthority(e.target.value)}
                placeholder="Issuing authority"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              {alertError && (
                <p className="text-xs font-medium text-red-700" role="alert">
                  {alertError}
                </p>
              )}
              <button
                type="submit"
                className="cursor-pointer rounded-md bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700"
              >
                Publish Alert Live
              </button>
            </form>
          )}

          <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-4 p-5">
                <div>
                  <p className="text-xs text-slate-500">
                    <span
                      className={
                        a.severity === 'Critical'
                          ? 'font-semibold text-red-700'
                          : 'font-semibold text-slate-700'
                      }
                    >
                      {a.severity}
                    </span>{' '}
                    · {a.category} · {a.district} · {a.issuedAt}
                  </p>
                  <p className="font-display mt-1 text-base font-bold text-slate-900">
                    {a.title}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{a.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteAlert(a.id)}
                  aria-label={`Delete alert ${a.title}`}
                  className="shrink-0 cursor-pointer rounded-md border border-slate-200 p-2 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Users & Multi-Agency RBAC Tab */}
      {tab === 'users' && (
        <div className="mt-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              {isSuperAdmin
                ? 'Super Admin can assign Police, Fire, Medical, or Municipal desk roles.'
                : `Viewing accounts as ${DEPARTMENT_LABELS[user.department ?? 'all']} (read-only).`}
            </p>
            <button
              type="button"
              onClick={exportUsersCsv}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Users CSV
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Account</th>
                  <th className="px-5 py-3.5">Role &amp; Department</th>
                  <th className="px-5 py-3.5">District</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const deptValue = u.role === 'admin' ? `admin:${u.department ?? 'all'}` : 'citizen';
                  return (
                    <tr key={u.id}>
                      <td className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{u.name}</p>
                        <p className="text-xs text-slate-500">
                          {u.email} · {u.emailVerified ? 'Verified' : 'Unverified'}
                        </p>
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-700">
                        {isSuperAdmin && u.id !== user.id ? (
                          <select
                            aria-label={`Assign role for ${u.email}`}
                            value={deptValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'citizen') {
                                void handleAssignUserRole(u, 'citizen', 'all');
                              } else {
                                const dept = val.replace('admin:', '') as AdminDepartment;
                                void handleAssignUserRole(u, 'admin', dept);
                              }
                            }}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                          >
                            <option value="citizen">Citizen</option>
                            <option value="admin:police">Police Desk Admin</option>
                            <option value="admin:fire">Fire &amp; Rescue Admin</option>
                            <option value="admin:medical">Medical Desk Admin</option>
                            <option value="admin:municipal">Municipal Admin</option>
                            <option value="admin:all">Super Admin (All)</option>
                          </select>
                        ) : (
                          <span className="font-medium capitalize">
                            {u.role === 'admin'
                              ? DEPARTMENT_LABELS[u.department ?? 'all']
                              : 'Citizen'}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-xs text-slate-600">{u.district}</td>
                      <td className="px-5 py-4 text-xs font-semibold capitalize">
                        <span className={u.status === 'active' ? 'text-emerald-700' : 'text-red-700'}>
                          {u.status}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isSuperAdmin && (u.role !== 'admin' || (u.department ?? 'all') !== 'all') ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleUserStatus(u)}
                            className="cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
                          >
                            {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                      No registered accounts yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Email / SMS Delivery Tab */}
      {tab === 'delivery' && (
        <div className="mt-8 space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">Email Delivery (SMTP / Resend)</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900">
                {notifConfig?.emailConfigured
                  ? `Ready (${notifConfig.emailProvider.toUpperCase()})`
                  : 'Not Configured'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {notifConfig?.emailConfigured
                  ? 'Alerts & password resets dispatch live emails.'
                  : 'Set SMTP_HOST / SMTP_USER / SMTP_PASS or RESEND_API_KEY in server environment.'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-semibold text-slate-500">SMS Delivery (Twilio)</p>
              <p className="mt-1.5 text-lg font-bold text-slate-900">
                {notifConfig?.smsConfigured ? 'Ready (TWILIO)' : 'Not Configured'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {notifConfig?.smsConfigured
                  ? 'Critical alerts dispatch live SMS to matching subscribers.'
                  : 'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN & TWILIO_FROM_NUMBER on server.'}
              </p>
            </div>
          </div>

          {isSuperAdmin && (
            <form
              onSubmit={(e) => void handleSendTestDelivery(e)}
              className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-end"
            >
              <div>
                <label className="text-xs font-semibold text-slate-700">Channel</label>
                <select
                  value={testChannel}
                  onChange={(e) => setTestChannel(e.target.value as 'email' | 'sms')}
                  className="mt-1 block rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                </select>
              </div>
              <div className="flex-1">
                <label className="text-xs font-semibold text-slate-700">
                  {testChannel === 'email' ? 'Recipient Email' : 'Recipient Phone (+92...)'}
                </label>
                <input
                  type="text"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder={testChannel === 'email' ? 'ops@example.com' : '+923001234567'}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={testSending}
                className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {testSending ? 'Sending...' : 'Send Test'}
              </button>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Recipient</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {notifLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 text-slate-500 tabular-nums">{log.createdAt}</td>
                    <td className="px-4 py-3 font-semibold uppercase text-slate-800">
                      {log.channel}
                    </td>
                    <td className="px-4 py-3 text-slate-800">{log.recipient}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          log.status === 'sent'
                            ? 'text-emerald-700'
                            : log.status === 'failed'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {log.errorMessage || log.subject}
                    </td>
                  </tr>
                ))}
                {notifLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No delivery logs yet. Publish an alert or send a test above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SOS & Subscriptions Tab */}
      {tab === 'sos' && (
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Recent SOS Check-Ins ({sosLogs.length})
            </h2>
            <ul className="mt-4 divide-y divide-slate-100">
              {sosLogs.map((entry) => (
                <li key={entry.id} className="py-3 text-sm">
                  <p className="font-semibold text-slate-900">{entry.locationLabel}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{entry.note}</p>
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">
                    {entry.regionCode} · {entry.triggeredAt}
                    {entry.userEmail ? ` · ${entry.userEmail}` : ''}
                  </p>
                </li>
              ))}
              {sosLogs.length === 0 && (
                <li className="py-6 text-xs text-slate-500">No SOS check-ins logged yet.</li>
              )}
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Alert Subscribers ({subscriptions.length})
            </h2>
            <ul className="mt-4 divide-y divide-slate-100">
              {subscriptions.map((sub) => (
                <li key={sub.id} className="py-3 text-sm">
                  <p className="font-semibold text-slate-900">{sub.email || sub.phone}</p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {sub.district} · {sub.categories.join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">
                    Updated {sub.updatedAt}
                  </p>
                </li>
              ))}
              {subscriptions.length === 0 && (
                <li className="py-6 text-xs text-slate-500">No subscriptions saved yet.</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {/* Audit Log Tab */}
      {tab === 'audit' && (
        <div className="mt-8 space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={exportAuditCsv}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Audit CSV
            </button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-5 py-3.5">Timestamp</th>
                  <th className="px-5 py-3.5">Administrator</th>
                  <th className="px-5 py-3.5">Action</th>
                  <th className="px-5 py-3.5">Target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-3.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {log.createdAt}
                    </td>
                    <td className="px-5 py-3.5 font-medium text-slate-900">{log.actorEmail}</td>
                    <td className="px-5 py-3.5 text-slate-700">{log.action}</td>
                    <td className="px-5 py-3.5 text-slate-500">{log.target}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-10 text-center text-sm text-slate-500">
                      No admin actions recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin Security & 2FA Tab */}
      {tab === 'security' && (
        <div className="mt-8 max-w-2xl">
          <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex items-center gap-2 text-blue-700">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="font-display text-xl font-bold text-slate-900">
                Two-Factor Authentication (TOTP)
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Protect your separate administrator account with a time-based 6-digit code
              from Google Authenticator, Authy, or 1Password.
            </p>

            {secError && (
              <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-900">
                {secError}
              </p>
            )}

            <div className="mt-6 border-t border-slate-200 pt-6">
              {user.totpEnabled ? (
                <form onSubmit={handleDisable2fa} className="space-y-4">
                  <p className="text-sm font-semibold text-emerald-700">
                    Two-factor authentication is currently enabled.
                  </p>
                  <div>
                    <label
                      htmlFor="disable-2fa-pass"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Confirm administrator password to disable 2FA
                    </label>
                    <input
                      id="disable-2fa-pass"
                      type="password"
                      value={disablePass}
                      onChange={(e) => setDisablePass(e.target.value)}
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="cursor-pointer rounded-md border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100"
                  >
                    Disable 2FA
                  </button>
                </form>
              ) : setupSecret ? (
                <form onSubmit={handleConfirm2fa} className="space-y-4">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                    <p className="font-semibold text-slate-900">
                      1. Add this manual secret key to your authenticator app:
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2 rounded border border-slate-300 bg-white px-3 py-2">
                      <code className="font-mono text-sm font-semibold text-slate-900 break-all">
                        {setupSecret}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(setupSecret);
                          onNotify('2FA secret copied.', 'success');
                        }}
                        aria-label="Copy 2FA secret key"
                        className="shrink-0 cursor-pointer text-slate-500 hover:text-slate-900"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                    </div>
                    {setupUri && (
                      <p className="mt-2 break-all text-[11px] text-slate-500">
                        URI: {setupUri}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="confirm-2fa-code"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      2. Enter the 6-digit code shown in your app
                    </label>
                    <input
                      id="confirm-2fa-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="mt-1.5 w-full rounded-md border border-slate-300 px-3 py-2.5 text-center font-mono text-xl tracking-[0.35em] text-slate-900"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="submit"
                      disabled={totpCode.length !== 6}
                      className="cursor-pointer rounded-md bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      Confirm & Enable 2FA
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSetupSecret(null);
                        setSetupUri(null);
                      }}
                      className="cursor-pointer rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStart2fa()}
                  className="cursor-pointer rounded-md bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Enable Two-Factor Authentication
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'facilities' && (
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleAddFacility(e)}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5"
          >
            <h2 className="font-display text-lg font-bold text-slate-900">
              Add Verified Local Facility
            </h2>
            <p className="text-xs text-slate-500">
              Save real police stations, hospitals, fire stations, or shelters into SQLite. They appear alongside live OpenStreetMap listings.
            </p>
            <input
              type="text"
              required
              value={facName}
              onChange={(e) => setFacName(e.target.value)}
              placeholder="Official station / hospital name"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={facType}
                onChange={(e) => setFacType(e.target.value as FacilityType)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="hospital">Hospital</option>
                <option value="police">Police</option>
                <option value="fire">Fire Station</option>
                <option value="shelter">Shelter</option>
              </select>
              <select
                value={facDistrict}
                onChange={(e) => setFacDistrict(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {DISTRICTS.filter((d) => d !== 'All Districts').map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={facAddress}
              onChange={(e) => setFacAddress(e.target.value)}
              placeholder="Real street address"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="tel"
                value={facPhone}
                onChange={(e) => setFacPhone(e.target.value)}
                placeholder="Direct phone"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                type="text"
                value={facHours}
                onChange={(e) => setFacHours(e.target.value)}
                placeholder="Hours (e.g. Open 24 hours)"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <input
              type="text"
              value={facNote}
              onChange={(e) => setFacNote(e.target.value)}
              placeholder="Services / readiness note (optional)"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
            {facError && (
              <p className="text-xs font-semibold text-red-700" role="alert">
                {facError}
              </p>
            )}
            <button
              type="submit"
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Save Facility
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
            <div className="border-b border-slate-200 px-6 py-4">
              <h2 className="font-display text-lg font-bold text-slate-900">
                Saved Database Facilities ({facilities.length})
              </h2>
            </div>
            {facilities.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-slate-500">
                No custom facilities added yet. Users can still discover real nearby stations live from OpenStreetMap on the Safety Map.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {facilities.map((fac) => (
                  <li key={fac.id} className="flex items-start justify-between gap-4 px-6 py-4">
                    <div>
                      <p className="text-xs font-semibold capitalize text-blue-700">
                        {fac.type} · {fac.district}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-slate-900">{fac.name}</p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {fac.address}
                        {fac.phone ? ` · ${fac.phone}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteFacility(fac.id)}
                      aria-label={`Delete ${fac.name}`}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
