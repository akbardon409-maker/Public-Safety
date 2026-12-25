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
import { SafetyCheckInModal } from './components/SafetyCheckInModal';
import { SafetyMapPage } from './components/SafetyMapPage';
import { SosModal } from './components/SosModal';
import { Toast, type ToastMessage } from './components/Toast';
import {
  KARACHI_CENTER,
  PREPAREDNESS_GUIDES,
  REGION_PROFILES,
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
  LiveWeatherData,
  PageRoute,
  RegionCode,
  SafetyAlert,
  SafetyFacility,
  SosLogEntry,
} from './types/safety';

export default function App() {
  const [route, setRoute] = useState<PageRoute>('overview');
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'admin'>('login');
  const [directoryTab, setDirectoryTab] = useState<DirectoryTab>('numbers');
  const [sosOpen, setSosOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [incomingSafeCode, setIncomingSafeCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('safe')?.trim() || null;
    } catch {
      return null;
    }
  });

  // In-memory JWT session only (never stored in localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);

  // Real server-backed live data (no hardcoded fake entries)
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [reports, setReports] = useState<IncidentReport[]>([]);
  const [dbFacilities, setDbFacilities] = useState<SafetyFacility[]>([]);
  const [liveFacilities, setLiveFacilities] = useState<SafetyFacility[]>([]);
  const [liveWeather, setLiveWeather] = useState<LiveWeatherData | null>(null);
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lon: number;
    label: string;
  } | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);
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

  const refreshFacilities = useCallback(async () => {
    try {
      const res = await api.getFacilities();
      setDbFacilities(res.facilities);
    } catch {
      // Keep current facilities on transient error
    }
  }, []);

  const loadLiveArea = useCallback(
    async (lat: number, lon: number, labelHint?: string, silent = false) => {
      setLoadingLive(true);
      setUserLocation({
        lat,
        lon,
        label: labelHint || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      });
      try {
        const [wxResult, facResult] = await Promise.allSettled([
          api.getLiveWeather(lat, lon),
          api.getLiveNearbyFacilities(lat, lon),
        ]);
        let resolvedLabel = labelHint;
        if (wxResult.status === 'fulfilled') {
          setLiveWeather(wxResult.value.weather);
          resolvedLabel = wxResult.value.weather.placeName;
        }
        if (facResult.status === 'fulfilled') {
          setLiveFacilities(facResult.value.facilities);
          if (!resolvedLabel) resolvedLabel = facResult.value.placeName;
          if (!silent) {
            notify(
              `Loaded ${facResult.value.facilities.length} real nearby facilities.`,
              'success'
            );
          }
        } else if (!silent) {
          notify('Weather loaded, but nearby station lookup timed out. Try again.', 'urgent');
        }
        if (resolvedLabel) {
          setUserLocation({ lat, lon, label: resolvedLabel });
        }
      } finally {
        setLoadingLive(false);
      }
    },
    [notify]
  );

  const detectGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      notify('GPS is unavailable in this browser. Search your city on the Safety Map.', 'urgent');
      return;
    }
    setLoadingLive(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void loadLiveArea(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setLoadingLive(false);
        notify('Location permission declined. Search your city on the Safety Map instead.');
      },
      { timeout: 7000 }
    );
  }, [loadLiveArea, notify]);

  useEffect(() => {
    void refreshAlerts();
    void refreshReports();
    void refreshFacilities();
    // Auto-load Karachi live weather & nearby OpenStreetMap stations as default base
    void loadLiveArea(KARACHI_CENTER.lat, KARACHI_CENTER.lon, KARACHI_CENTER.label, true);
    if (incomingSafeCode) {
      setCheckInOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshAlerts, refreshReports, refreshFacilities]);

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
        } else if (data.type === 'facility_updated') {
          void refreshFacilities();
          setAdminRefreshKey((k) => k + 1);
        } else if (
          data.type === 'report_created' ||
          data.type === 'report_updated' ||
          data.type === 'report_deleted' ||
          data.type === 'sos_created' ||
          data.type === 'checkin_created'
        ) {
          if (data.type !== 'sos_created' && data.type !== 'checkin_created') {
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
    source.addEventListener('facility_updated', handleLive as EventListener);
    source.addEventListener('report_created', handleLive as EventListener);
    source.addEventListener('report_updated', handleLive as EventListener);
    source.addEventListener('report_deleted', handleLive as EventListener);
    source.addEventListener('sos_created', handleLive as EventListener);
    source.addEventListener('checkin_created', handleLive as EventListener);
    source.onmessage = handleLive;

    return () => {
      source.close();
    };
  }, [refreshAlerts, refreshReports, refreshFacilities, notify]);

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

  const handleToggleConfirmReport = useCallback(
    async (id: string) => {
      try {
        const res = await api.toggleReportConfirm(id, authToken);
        setReports((prev) =>
          prev.map((r) =>
            r.id === id
              ? {
                  ...r,
                  confirmationsCount: res.confirmationsCount,
                  userConfirmed: res.userConfirmed,
                }
              : r
          )
        );
        notify(
          res.userConfirmed
            ? `Report confirmed (${res.confirmationsCount} total).`
            : 'Confirmation removed.',
          res.userConfirmed ? 'success' : 'neutral'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not update confirmation.', 'urgent');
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

  const allFacilities = useMemo(
    () => [...dbFacilities, ...liveFacilities],
    [dbFacilities, liveFacilities]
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
            facilitiesCount={allFacilities.length}
            liveWeather={liveWeather}
            weatherLoading={loadingLive}
            onDetectWeather={detectGpsLocation}
            checkedCount={checkedItemIds.length}
            totalChecklistCount={totalChecklistCount}
            lang={lang}
            onNavigate={navigate}
            onOpenDirectoryTab={handleOpenDirectoryTab}
            onOpenCheckIn={() => setCheckInOpen(true)}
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
            facilities={allFacilities}
            reports={enrichedReports}
            alerts={alerts}
            userLocation={userLocation}
            loadingLive={loadingLive}
            onSelectCoordinates={loadLiveArea}
            onDetectGps={detectGpsLocation}
            onToggleConfirmReport={handleToggleConfirmReport}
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
            onToggleConfirmReport={handleToggleConfirmReport}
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
        onOpenCheckIn={() => setCheckInOpen(true)}
        onNotify={notify}
      />

      <SafetyCheckInModal
        open={checkInOpen}
        onClose={() => setCheckInOpen(false)}
        currentUser={currentUser}
        authToken={authToken}
        sharedCode={incomingSafeCode}
        onClearSharedCode={() => {
          setIncomingSafeCode(null);
          try {
            window.history.replaceState({}, '', window.location.pathname);
          } catch {
            // Ignore history error
          }
        }}
        onNotify={notify}
      />

      <OfflineIndicator message={t(lang).offlineBanner} />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
