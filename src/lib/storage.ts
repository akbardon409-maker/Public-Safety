import type {
  AlertSubscription,
  EmergencyContact,
  FamilySafetyCard,
  IncidentReport,
  RegionCode,
  SosLogEntry,
} from '../types/safety';

const KEYS = {
  reports: 'civicshield_reports_v1',
  savedAlerts: 'civicshield_saved_alerts_v1',
  readAlerts: 'civicshield_read_alerts_v1',
  checkedItems: 'civicshield_checked_items_v1',
  contacts: 'civicshield_contacts_v1',
  familyCard: 'civicshield_family_card_v1',
  region: 'civicshield_region_v1',
  subscription: 'civicshield_subscription_v1',
  sosLog: 'civicshield_sos_log_v1',
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export const defaultFamilyCard: FamilySafetyCard = {
  fullName: '',
  bloodGroup: '',
  allergies: '',
  medicalConditions: '',
  homeAddress: '',
  meetingPoint: 'Nearest neighborhood park entrance / Elevated school gate',
  outOfAreaContact: '',
};

export const defaultContacts: EmergencyContact[] = [
  {
    id: 'c-seed-1',
    name: 'Household Backup Contact',
    relationship: 'Family',
    phone: '+92 300 000 0000',
    notes: 'Primary check-in contact during outages or severe weather',
  },
];

export const storage = {
  getUserReports: () => readJson<IncidentReport[]>(KEYS.reports, []),
  setUserReports: (reports: IncidentReport[]) => writeJson(KEYS.reports, reports),

  getSavedAlerts: () => readJson<string[]>(KEYS.savedAlerts, []),
  setSavedAlerts: (ids: string[]) => writeJson(KEYS.savedAlerts, ids),

  getReadAlerts: () => readJson<string[]>(KEYS.readAlerts, []),
  setReadAlerts: (ids: string[]) => writeJson(KEYS.readAlerts, ids),

  getCheckedItems: () => readJson<string[]>(KEYS.checkedItems, []),
  setCheckedItems: (ids: string[]) => writeJson(KEYS.checkedItems, ids),

  getContacts: () => readJson<EmergencyContact[]>(KEYS.contacts, defaultContacts),
  setContacts: (contacts: EmergencyContact[]) => writeJson(KEYS.contacts, contacts),

  getFamilyCard: () => readJson<FamilySafetyCard>(KEYS.familyCard, defaultFamilyCard),
  setFamilyCard: (card: FamilySafetyCard) => writeJson(KEYS.familyCard, card),

  getRegion: () => readJson<RegionCode>(KEYS.region, 'PK'),
  setRegion: (code: RegionCode) => writeJson(KEYS.region, code),

  getSubscription: () => readJson<AlertSubscription | null>(KEYS.subscription, null),
  setSubscription: (sub: AlertSubscription | null) => writeJson(KEYS.subscription, sub),

  getSosLog: () => readJson<SosLogEntry[]>(KEYS.sosLog, []),
  setSosLog: (entries: SosLogEntry[]) => writeJson(KEYS.sosLog, entries),
};
