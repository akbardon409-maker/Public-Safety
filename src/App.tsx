import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { AlertsPage } from './components/AlertsPage';
import { AuthPage } from './components/AuthPage';
import { DirectoryPage, type DirectoryTab } from './components/DirectoryPage';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewPage } from './components/OverviewPage';
import { ReportPage } from './components/ReportPage';
import { SafetyMapPage } from './components/SafetyMapPage';
import { SosModal } from './components/SosModal';
import { Toast, type ToastMessage } from './components/Toast';
import {
  INITIAL_ALERTS,
  INITIAL_COMMUNITY_REPORTS,
  PREPAREDNESS_GUIDES,
  REGION_PROFILES,
  SAFETY_FACILITIES,
} from './data/safetyData';
import { api } from './lib/api';
import { t } from './lib/i18n';
import { storage } from './lib/storage';
import type {
  AlertSubscription,
  AuthUser,
  EmergencyContact,
  FamilySafetyCard,
  IncidentReport,
  Lang,
  PageRoute,
  RegionCode,
  SafetyAlert,
  SosLogEntry,
} from './types/safety';

export default function App() {
  const [route, setRoute] = useState<PageRoute>('overview');
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'admin'>('login');
  const [directoryTab, setDirectoryTab] = useState<DirectoryTab>('numbers');
  const [sosOpen, setSosOpen] = useState(false);

  // In-memory JWT session only (never stored in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  // Server-backed live data (seeded initially for instant paint, then hydrated from Node.js API)
  const [alerts, setAlerts] = useState<SafetyAlert[]>(INITIAL_ALERTS);
  const [reports, setReports] = useState<IncidentReport[]>(INITIAL_COMMUNITY_REPORTS);
  const [myReportIds, setMyReportIds] = useState<string[]>([]);

  // Local household preferences
  const [regionCode, setRegionCode] = useState<RegionCode>(() => storage.getRegion());
  const [savedAlertIds, setSavedAlertIds] = useState<string[]>(() =>
    storage.getSavedAlerts()
  );
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() =>
    storage.getReadAlerts()
  );
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>(() =>
    storage.getCheckedItems()
  );
  const [contacts, setContacts] = useState<EmergencyContact[]>(() =>
    storage.getContacts()
  );
  const [familyCard, setFamilyCard] = useState<FamilySafetyCard>(() =>
    storage.getFamilyCard()
  );
  const [subscription, setSubscription] = useState<AlertSubscription | null>(() =>
    storage.getSubscription()
  );
  const [sosLog, setSosLog] = useState<SosLogEntry[]>(() => storage.getSosLog());
  const [reportPrefill, setReportPrefill] = useState<{
    district?: string;
    location?: string;
  } | null>(null);

  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem('civicshield.lang') === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });
  const [textScale, setTextScale] = useState<'normal' | 'large'>(() => {
    try {
      return localStorage.getItem('civicshield.textScale') === 'large' ? 'large' : 'normal';
    } catch {
      return 'normal';
    }
  });
  const [adminRefreshKey, setAdminRefreshKey] = useState(0);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback(
    (text: string, tone: 'neutral' | 'success' | 'urgent' = 'neutral') => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: String(Date.now()), text, tone });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 3600);
    },
    []
  );

  const refreshAlerts = useCallback(async () => {
    try {
      const res = await api.getAlerts();
      setAlerts(res.alerts);
    } catch {
      // Keep current alerts on transient error
    }
  }, []);

  const refreshReports = useCallback(async () => {
    try {
      const res = await api.getReports();
      setReports(res.reports);
    } catch {
      // Keep current reports on transient error
    }
  }, []);

  useEffect(() => {
    void refreshAlerts();
    void refreshReports();
  }, [refreshAlerts, refreshReports]);

  // Apply language, RTL direction, and accessibility text scale
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('civicshield.lang', lang);
    } catch {
      // Ignore storage quota errors
    }
  }, [lang]);

  useEffect(() => {
    document.documentElement.dataset.textScale = textScale;
    try {
      localStorage.setItem('civicshield.textScale', textScale);
    } catch {
      // Ignore storage quota errors
    }
  }, [textScale]);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/events');

    const handleLive = (rawEvent: MessageEvent<string>) => {
      try {
        const data = JSON.parse(rawEvent.data) as {
          type?: string;
          title?: string;
          severity?: string;
        };
        if (
          data.type === 'alert_created' ||
          data.type === 'alert_updated' ||
          data.type === 'alert_deleted'
        ) {
          void refreshAlerts();
          setAdminRefreshKey((k) => k + 1);
          if (data.type === 'alert_created' && data.title) {
            notify(`New ${data.severity ?? ''} Alert: ${data.title}`, data.severity === 'Critical' ? 'urgent' : 'success');
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification(`CivicShield ${data.severity ?? 'Safety'} Alert`, {
                body: data.title,
                icon: '/pwa-192x192.png',
              });
            }
          }
        } else if (
          data.type === 'report_created' ||
          data.type === 'report_updated' ||
          data.type === 'report_deleted' ||
          data.type === 'sos_created'
        ) {
          if (data.type !== 'sos_created') {
            void refreshReports();
          }
          setAdminRefreshKey((k) => k + 1);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    source.addEventListener('alert_created', handleLive as EventListener);
    source.addEventListener('alert_updated', handleLive as EventListener);
    source.addEventListener('alert_deleted', handleLive as EventListener);
    source.addEventListener('report_created', handleLive as EventListener);
    source.addEventListener('report_updated', handleLive as EventListener);
    source.addEventListener('report_deleted', handleLive as EventListener);
    source.addEventListener('sos_created', handleLive as EventListener);
    source.onmessage = handleLive;

    return () => {
      source.close();
    };
  }, [refreshAlerts, refreshReports, notify]);

  useEffect(() => {
    if (!authToken) {
      setMyReportIds([]);
      return;
    }
    api
      .getMyReports(authToken)
      .then((res) => {
        setMyReportIds(res.reports.map((r) => r.id));
      })
      .catch(() => {
        // Ignore if session cleared
      });
  }, [authToken]);

  const navigate = useCallback((nextRoute: PageRoute) => {
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleOpenAuth = useCallback((mode: 'login' | 'register' | 'admin' = 'login') => {
    setAuthMode(mode);
    setRoute('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleAuthenticated = useCallback((token: string, user: AuthUser) => {
    setAuthToken(token);
    setCurrentUser(user);
  }, []);

  const handleSignOut = useCallback(() => {
    setAuthToken(null);
    setCurrentUser(null);
    setMyReportIds([]);
    if (route === 'admin') {
      setRoute('overview');
    }
    notify('You have been signed out.');
  }, [route, notify]);

  const handleOpenDirectoryTab = useCallback((tab: DirectoryTab) => {
    setDirectoryTab(tab);
    setRoute('directory');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleRegionChange = useCallback(
    (code: RegionCode) => {
      setRegionCode(code);
      storage.setRegion(code);
      notify(`Emergency numbers switched to ${REGION_PROFILES[code].shortLabel}.`, 'success');
    },
    [notify]
  );

  const handleReportCreated = useCallback((report: IncidentReport) => {
    setReports((prev) => [report, ...prev]);
    setMyReportIds((prev) => [report.id, ...prev]);
  }, []);

  const handleDeleteReport = useCallback(
    async (id: string) => {
      if (!authToken) {
        notify('Please sign in to delete your report.');
        return;
      }
      try {
        await api.deleteReport(id, authToken);
        setReports((prev) => prev.filter((r) => r.id !== id));
        setMyReportIds((prev) => prev.filter((rid) => rid !== id));
        notify('Report removed.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to delete report.', 'urgent');
      }
    },
    [authToken, notify]
  );

  const handleToggleSaveAlert = useCallback(
    (id: string) => {
      setSavedAlertIds((prev) => {
        const exists = prev.includes(id);
        const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
        storage.setSavedAlerts(next);
        notify(
          exists ? 'Removed from saved alerts.' : 'Advisory saved for quick reference.',
          'success'
        );
        return next;
      });
    },
    [notify]
  );

  const handleMarkAlertRead = useCallback((id: string) => {
    setReadAlertIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      storage.setReadAlerts(next);
      return next;
    });
  }, []);

  const handleSaveSubscription = useCallback(
    async (sub: AlertSubscription) => {
      setSubscription(sub);
      storage.setSubscription(sub);
      try {
        await api.saveSubscription({
          email: sub.email,
          phone: sub.phone,
          district: sub.district,
          categories: sub.categories,
        });
      } catch {
        // Already saved locally as fallback
      }
    },
    []
  );

  const handleToggleChecklistItem = useCallback((id: string) => {
    setCheckedItemIds((prev) => {
      const next = prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id];
      storage.setCheckedItems(next);
      return next;
    });
  }, []);

  const handleResetChecklist = useCallback(
    (ids: string[]) => {
      setCheckedItemIds((prev) => {
        const next = prev.filter((id) => !ids.includes(id));
        storage.setCheckedItems(next);
        return next;
      });
      notify('Checklist reset.');
    },
    [notify]
  );

  const handleAddContact = useCallback((contact: EmergencyContact) => {
    setContacts((prev) => {
      const next = [contact, ...prev];
      storage.setContacts(next);
      return next;
    });
  }, []);

  const handleDeleteContact = useCallback(
    (id: string) => {
      setContacts((prev) => {
        const next = prev.filter((c) => c.id !== id);
        storage.setContacts(next);
        return next;
      });
      notify('Contact removed.');
    },
    [notify]
  );

  const handleSaveFamilyCard = useCallback((card: FamilySafetyCard) => {
    setFamilyCard(card);
    storage.setFamilyCard(card);
  }, []);

  const handleLogSos = useCallback(
    (entry: SosLogEntry) => {
      setSosLog((prev) => {
        const next = [entry, ...prev];
        storage.setSosLog(next);
        return next;
      });
      void api
        .logSos(
          {
            regionCode: entry.regionCode,
            locationLabel: entry.locationLabel,
            note: entry.note,
          },
          authToken
        )
        .catch(() => {
          // Local log already recorded
        });
    },
    [authToken]
  );

  const handleStartReportAt = useCallback((district: string, location: string) => {
    setReportPrefill({ district, location });
    setRoute('report');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const enrichedReports = useMemo(
    () =>
      reports.map((r) => ({
        ...r,
        isUserSubmitted: r.isUserSubmitted || myReportIds.includes(r.id),
      })),
    [reports, myReportIds]
  );

  const totalChecklistCount = useMemo(
    () => PREPAREDNESS_GUIDES.reduce((acc, g) => acc + g.checklist.length, 0),
    []
  );

  const region = REGION_PROFILES[regionCode];

  return (
    <div className="flex min-h-screen flex-col bg-[#f8fafc] text-slate-900">
      <Header
        activeRoute={route}
        currentUser={currentUser}
        lang={lang}
        onNavigate={navigate}
        onOpenAuth={handleOpenAuth}
        onOpenSos={() => setSosOpen(true)}
      />

      <main className="flex-1">
        {route === 'overview' && (
          <OverviewPage
            region={region}
            alerts={alerts}
            reports={enrichedReports}
            checkedCount={checkedItemIds.length}
            totalChecklistCount={totalChecklistCount}
            lang={lang}
            onNavigate={navigate}
            onOpenDirectoryTab={handleOpenDirectoryTab}
            onNotify={notify}
          />
        )}

        {route === 'alerts' && (
          <AlertsPage
            alerts={alerts}
            savedIds={savedAlertIds}
            readIds={readAlertIds}
            subscription={subscription}
            onToggleSave={handleToggleSaveAlert}
            onMarkRead={handleMarkAlertRead}
            onSaveSubscription={handleSaveSubscription}
            onNotify={notify}
          />
        )}

        {route === 'map' && (
          <SafetyMapPage
            facilities={SAFETY_FACILITIES}
            reports={enrichedReports}
            onStartReportAt={handleStartReportAt}
            onNotify={notify}
          />
        )}

        {route === 'report' && (
          <ReportPage
            region={region}
            reports={enrichedReports}
            authToken={authToken}
            currentUser={currentUser}
            lang={lang}
            prefill={reportPrefill}
            onClearPrefill={() => setReportPrefill(null)}
            onReportCreated={handleReportCreated}
            onDeleteReport={(id) => void handleDeleteReport(id)}
            onOpenSos={() => setSosOpen(true)}
            onOpenAuth={() => handleOpenAuth('login')}
            onNotify={notify}
          />
        )}

        {route === 'directory' && (
          <DirectoryPage
            activeTab={directoryTab}
            onTabChange={setDirectoryTab}
            regionCode={regionCode}
            onRegionChange={handleRegionChange}
            checkedItemIds={checkedItemIds}
            onToggleChecklistItem={handleToggleChecklistItem}
            onResetChecklist={handleResetChecklist}
            contacts={contacts}
            onAddContact={handleAddContact}
            onDeleteContact={handleDeleteContact}
            familyCard={familyCard}
            onSaveFamilyCard={handleSaveFamilyCard}
            onNotify={notify}
          />
        )}

        {route === 'auth' && (
          <AuthPage
            initialMode={authMode}
            currentUser={currentUser}
            authToken={authToken}
            onAuthenticated={handleAuthenticated}
            onUserUpdated={(u) => setCurrentUser(u)}
            onSignOut={handleSignOut}
            onGoToAdmin={() => navigate('admin')}
            onGoHome={() => navigate('overview')}
            onNotify={notify}
          />
        )}

        {route === 'admin' &&
          (authToken && currentUser?.role === 'admin' ? (
            <AdminPanel
              token={authToken}
              user={currentUser}
              alerts={alerts}
              liveRefreshKey={adminRefreshKey}
              onUserUpdated={(u) => setCurrentUser(u)}
              onAlertsUpdated={refreshAlerts}
              onReportsUpdated={refreshReports}
              onSignOut={handleSignOut}
              onNotify={notify}
            />
          ) : (
            <AuthPage
              initialMode="admin"
              currentUser={currentUser}
              authToken={authToken}
              onAuthenticated={handleAuthenticated}
              onUserUpdated={(u) => setCurrentUser(u)}
              onSignOut={handleSignOut}
              onGoToAdmin={() => navigate('admin')}
              onGoHome={() => navigate('overview')}
              onNotify={notify}
            />
          ))}
      </main>

      <Footer
        region={region}
        lang={lang}
        textScale={textScale}
        onToggleLang={() => setLang((prev) => (prev === 'en' ? 'ur' : 'en'))}
        onToggleTextScale={() =>
          setTextScale((prev) => (prev === 'normal' ? 'large' : 'normal'))
        }
        onNavigate={navigate}
        onOpenAuth={handleOpenAuth}
        onOpenSos={() => setSosOpen(true)}
      />

      <SosModal
        open={sosOpen}
        onClose={() => setSosOpen(false)}
        regionCode={regionCode}
        onRegionChange={handleRegionChange}
        contacts={contacts}
        sosLog={sosLog}
        onLogSos={handleLogSos}
        onNotify={notify}
      />

      <OfflineIndicator message={t(lang).offlineBanner} />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
