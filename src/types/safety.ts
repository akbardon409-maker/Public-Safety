export type PageRoute =
  | 'overview'
  | 'alerts'
  | 'map'
  | 'report'
  | 'directory'
  | 'auth'
  | 'admin';

export type UserRole = 'citizen' | 'admin';
export type AdminDepartment = 'all' | 'police' | 'fire' | 'medical' | 'municipal';
export type UserStatus = 'active' | 'suspended';

export type Lang = 'en' | 'ur';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  district: string;
  role: UserRole;
  department?: AdminDepartment;
  status: UserStatus;
  emailVerified?: boolean;
  totpEnabled?: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface AuthStatus {
  adminSetupRequired: boolean;
  envAdminManaged: boolean;
  adminEmailHint: string | null;
}

export interface AdminOverviewData {
  stats: {
    activeAlerts: number;
    criticalAlerts: number;
    totalReports: number;
    openReports: number;
    citizensCount: number;
    subscriptionsCount: number;
    sosLogsCount: number;
    checkInsCount?: number;
    notificationsSentCount?: number;
  };
  departmentScope?: AdminDepartment;
  reportsByStatus: Record<ReportStatus, number>;
  reportsByCategory: Record<string, number>;
  reportsByDistrict: Record<string, number>;
  recentUrgentReports: IncidentReport[];
  recentAudit: AuditLogEntry[];
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  createdAt: string;
}

export interface StoredSubscriptionRecord {
  id: string;
  email: string;
  phone: string;
  district: string;
  categories: AlertCategory[];
  updatedAt: string;
}

export interface AdminSosLogEntry {
  id: string;
  userId?: string;
  userEmail?: string;
  regionCode: RegionCode;
  locationLabel: string;
  note: string;
  triggeredAt: string;
}

export type RegionCode = 'PK' | 'US' | 'UK' | 'EU';

export type AlertSeverity = 'Critical' | 'Advisory' | 'Notice';

export type AlertCategory =
  | 'Weather'
  | 'Traffic'
  | 'Medical'
  | 'Crime'
  | 'Utility';

export interface SafetyAlert {
  id: string;
  title: string;
  category: AlertCategory;
  severity: AlertSeverity;
  district: string;
  issuedAt: string;
  expiresAt: string;
  summary: string;
  details: string;
  guidance: string[];
  authority: string;
  createdBy?: string;
}

export type FacilityType = 'police' | 'fire' | 'hospital' | 'shelter';

export interface SafetyFacility {
  id: string;
  name: string;
  type: FacilityType;
  district: string;
  address: string;
  phone: string;
  hours: string;
  capacityNote: string;
  lat?: number | null;
  lon?: number | null;
  distanceKm?: number;
  source?: 'osm' | 'db';
  x: number;
  y: number;
}

export interface LiveWeatherData {
  lat: number;
  lon: number;
  placeName: string;
  temperatureC: number;
  precipitationMm: number;
  windKmh: number;
  weatherCode: number;
  condition: string;
  riskLevel: 'Normal' | 'Advisory' | 'Critical';
  riskMessage: string;
  observedAt: string;
}

export interface GeocodedPlace {
  name: string;
  lat: number;
  lon: number;
}

export type IncidentCategory =
  | 'Suspicious Activity'
  | 'Road Hazard'
  | 'Fire or Smoke'
  | 'Medical Emergency'
  | 'Streetlight or Infrastructure'
  | 'Missing Person'
  | 'Lost Property';

export type IncidentUrgency = 'Emergency' | 'Urgent' | 'Routine';

export type ReportStatus = 'Submitted' | 'Under Review' | 'Dispatched' | 'Resolved';

export interface IncidentReport {
  id: string;
  referenceCode: string;
  ownerUserId?: string;
  category: IncidentCategory;
  urgency: IncidentUrgency;
  location: string;
  district: string;
  occurredAt: string;
  createdAt: string;
  description: string;
  anonymous: boolean;
  reporterName?: string;
  reporterPhone?: string;
  reporterEmail?: string;
  photoDataUrl?: string;
  photoUrl?: string;
  hasPhoto?: boolean;
  status: ReportStatus;
  adminNote?: string;
  updatedAt?: string;
  lat?: number | null;
  lon?: number | null;
  confirmationsCount?: number;
  userConfirmed?: boolean;
  mapX: number;
  mapY: number;
  isUserSubmitted?: boolean;
}

export interface SafetyCheckIn {
  id: string;
  shareCode: string;
  displayName: string;
  status: 'safe' | 'need_help';
  locationLabel: string;
  lat?: number | null;
  lon?: number | null;
  message: string;
  createdAt: string;
}

export interface NotificationConfigStatus {
  emailConfigured: boolean;
  emailProvider: 'smtp' | 'resend' | 'none';
  smsConfigured: boolean;
  smsProvider: 'twilio' | 'none';
}

export interface NotificationLogEntry {
  id: string;
  channel: 'email' | 'sms';
  recipient: string;
  subject: string;
  bodyPreview: string;
  status: 'sent' | 'failed' | 'not_configured';
  provider: string;
  errorMessage?: string;
  createdAt: string;
}

export interface EmergencyNumberItem {
  id: string;
  service: string;
  number: string;
  category: 'Core Emergency' | 'Medical & Health' | 'Utilities' | 'Community Support';
  description: string;
  hours: string;
}

export interface RegionEmergencyProfile {
  code: RegionCode;
  label: string;
  shortLabel: string;
  quickStrip: {
    label: string;
    number: string;
    note: string;
  }[];
  numbers: EmergencyNumberItem[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  note?: string;
}

export interface PreparednessGuide {
  id: string;
  title: string;
  category: string;
  summary: string;
  readTime: string;
  steps: string[];
  checklist: ChecklistItem[];
}

export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  notes?: string;
}

export interface FamilySafetyCard {
  fullName: string;
  bloodGroup: string;
  allergies: string;
  medicalConditions: string;
  homeAddress: string;
  meetingPoint: string;
  outOfAreaContact: string;
}

export interface AlertSubscription {
  email: string;
  phone: string;
  district: string;
  categories: AlertCategory[];
  smsEnabled: boolean;
  emailEnabled: boolean;
  updatedAt: string;
}

export interface SosLogEntry {
  id: string;
  triggeredAt: string;
  regionCode: RegionCode;
  locationLabel: string;
  note: string;
}
