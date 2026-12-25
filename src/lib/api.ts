import type {
  AdminDepartment,
  AdminOverviewData,
  AdminSosLogEntry,
  AlertCategory,
  AlertSeverity,
  AuditLogEntry,
  AuthStatus,
  AuthUser,
  FacilityType,
  GeocodedPlace,
  IncidentCategory,
  IncidentReport,
  IncidentUrgency,
  LiveWeatherData,
  NotificationConfigStatus,
  NotificationLogEntry,
  RegionCode,
  ReportStatus,
  SafetyAlert,
  SafetyCheckIn,
  SafetyFacility,
  StoredSubscriptionRecord,
  UserRole,
  UserStatus,
} from '../types/safety';

export class ApiError extends Error {
  status: number;
  fieldErrors?: Record<string, string>;

  constructor(message: string, status: number, fieldErrors?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const res = await fetch(path, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
  });

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.fieldErrors
    );
  }

  return data as T;
}

export const api = {
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),

  getMe: (token: string) => request<{ user: AuthUser }>('/api/auth/me', { token }),

  register: (body: {
    name: string;
    email: string;
    phone?: string;
    district?: string;
    password: string;
  }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminSetup: (body: { name: string; email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/admin/setup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminLogin: (body: { email: string; password: string }) =>
    request<{
      token?: string;
      user?: AuthUser;
      requiresTwoFactor?: boolean;
      challengeToken?: string;
    }>('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminVerify2fa: (body: { challengeToken: string; code: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/admin/verify-2fa', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminStart2fa: (token: string) =>
    request<{ secret: string; otpauthUri: string }>('/api/admin/security/2fa/start', {
      method: 'POST',
      token,
    }),

  adminConfirm2fa: (code: string, token: string) =>
    request<{ user: AuthUser }>('/api/admin/security/2fa/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
      token,
    }),

  adminDisable2fa: (password: string, token: string) =>
    request<{ user: AuthUser }>('/api/admin/security/2fa/disable', {
      method: 'POST',
      body: JSON.stringify({ password }),
      token,
    }),

  forgotPassword: (email: string) =>
    request<{ message: string; previewResetCode?: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (body: { email: string; resetCode: string; newPassword: string }) =>
    request<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  verifyEmail: (token: string) =>
    request<{ user: AuthUser | null }>('/api/auth/verify-email', {
      method: 'POST',
      token,
    }),

  getAlerts: (params?: { category?: string; severity?: string; district?: string; q?: string }) => {
    const query = new URLSearchParams();
    if (params?.category) query.set('category', params.category);
    if (params?.severity) query.set('severity', params.severity);
    if (params?.district) query.set('district', params.district);
    if (params?.q) query.set('q', params.q);
    const qs = query.toString();
    return request<{ alerts: SafetyAlert[] }>(`/api/alerts${qs ? `?${qs}` : ''}`);
  },

  saveSubscription: (body: {
    email?: string;
    phone?: string;
    district: string;
    categories: AlertCategory[];
  }) =>
    request<{ subscription: StoredSubscriptionRecord }>('/api/subscriptions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getReports: () => request<{ reports: IncidentReport[] }>('/api/reports'),

  getMyReports: (token: string) =>
    request<{ reports: IncidentReport[] }>('/api/reports/mine', { token }),

  trackReport: (refCode: string) =>
    request<{ report: IncidentReport }>(`/api/reports/track/${encodeURIComponent(refCode)}`),

  createReport: (
    body: {
      category: IncidentCategory;
      urgency: IncidentUrgency;
      district: string;
      location: string;
      occurredAt: string;
      description: string;
      anonymous: boolean;
      reporterName?: string;
      reporterPhone?: string;
      reporterEmail?: string;
      photoDataUrl?: string;
      lat?: number;
      lon?: number;
    },
    token?: string | null
  ) =>
    request<{ report: IncidentReport }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    }),

  toggleReportConfirm: (id: string, token?: string | null) =>
    request<{ id: string; confirmationsCount: number; userConfirmed: boolean }>(
      `/api/reports/${encodeURIComponent(id)}/confirm`,
      { method: 'POST', token }
    ),

  getSafetyCheckIns: () =>
    request<{ checkIns: SafetyCheckIn[] }>('/api/safety-checkins'),

  getSafetyCheckInByCode: (shareCode: string) =>
    request<{ checkIn: SafetyCheckIn }>(
      `/api/safety-checkins/${encodeURIComponent(shareCode)}`
    ),

  createSafetyCheckIn: (
    body: {
      displayName: string;
      status: 'safe' | 'need_help';
      locationLabel: string;
      lat?: number;
      lon?: number;
      message?: string;
    },
    token?: string | null
  ) =>
    request<{ checkIn: SafetyCheckIn }>('/api/safety-checkins', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    }),

  deleteReport: (id: string, token: string) =>
    request<{ ok: boolean }>(`/api/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  logSos: (
    body: { regionCode: RegionCode; locationLabel: string; note: string },
    token?: string | null
  ) =>
    request<{ entry: AdminSosLogEntry }>('/api/sos-log', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    }),

  // --- Admin Endpoints ---
  adminOverview: (token: string) =>
    request<AdminOverviewData>('/api/admin/overview', { token }),

  adminReports: (token: string) =>
    request<{ reports: IncidentReport[] }>('/api/admin/reports', { token }),

  adminUpdateReport: (
    id: string,
    body: { status: ReportStatus; adminNote?: string },
    token: string
  ) =>
    request<{ report: IncidentReport }>(`/api/admin/reports/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
      token,
    }),

  adminCreateAlert: (
    body: {
      title: string;
      category: AlertCategory;
      severity: AlertSeverity;
      district: string;
      expiresAt: string;
      summary: string;
      details: string;
      guidance: string[];
      authority?: string;
    },
    token: string
  ) =>
    request<{ alert: SafetyAlert }>('/api/admin/alerts', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    }),

  adminDeleteAlert: (id: string, token: string) =>
    request<{ ok: boolean }>(`/api/admin/alerts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  adminUsers: (token: string) =>
    request<{ users: AuthUser[] }>('/api/admin/users', { token }),

  adminSetUserStatus: (id: string, status: UserStatus, token: string) =>
    request<{ user: AuthUser }>(`/api/admin/users/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
      token,
    }),

  adminSetUserRole: (
    id: string,
    role: UserRole,
    department: AdminDepartment,
    token: string
  ) =>
    request<{ user: AuthUser }>(`/api/admin/users/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role, department }),
      token,
    }),

  adminNotifications: (token: string) =>
    request<{ config: NotificationConfigStatus; logs: NotificationLogEntry[] }>(
      '/api/admin/notifications',
      { token }
    ),

  adminSendTestNotification: (
    body: { channel: 'email' | 'sms'; recipient: string; message?: string },
    token: string
  ) =>
    request<{ result: { status: string; provider: string; errorMessage?: string } }>(
      '/api/admin/notifications/test',
      { method: 'POST', body: JSON.stringify(body), token }
    ),

  adminSubscriptions: (token: string) =>
    request<{ subscriptions: StoredSubscriptionRecord[] }>('/api/admin/subscriptions', {
      token,
    }),

  adminSosLogs: (token: string) =>
    request<{ sosLogs: AdminSosLogEntry[] }>('/api/admin/sos-logs', { token }),

  adminAuditLogs: (token: string) =>
    request<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs', { token }),

  // --- Real Facilities & Live Open Data ---
  getFacilities: () => request<{ facilities: SafetyFacility[] }>('/api/facilities'),

  getLiveWeather: (lat: number, lon: number) =>
    request<{ weather: LiveWeatherData }>(
      `/api/live/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    ),

  searchLocations: (q: string) =>
    request<{ places: GeocodedPlace[] }>(`/api/live/geocode?q=${encodeURIComponent(q)}`),

  reverseGeocode: (lat: number, lon: number) =>
    request<{ placeName: string }>(
      `/api/live/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    ),

  getLiveNearbyFacilities: (lat: number, lon: number) =>
    request<{ facilities: SafetyFacility[]; placeName: string }>(
      `/api/live/facilities?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    ),

  adminCreateFacility: (
    body: {
      name: string;
      type: FacilityType;
      district: string;
      address: string;
      phone?: string;
      hours?: string;
      capacityNote?: string;
      lat?: number;
      lon?: number;
    },
    token: string
  ) =>
    request<{ facility: SafetyFacility }>('/api/admin/facilities', {
      method: 'POST',
      body: JSON.stringify(body),
      token,
    }),

  adminDeleteFacility: (id: string, token: string) =>
    request<{ ok: boolean }>(`/api/admin/facilities/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),
};
