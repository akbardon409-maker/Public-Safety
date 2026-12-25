import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type UserRole = 'citizen' | 'admin';
export type UserStatus = 'active' | 'suspended';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  district: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string;
  emailVerified: boolean;
  totpEnabled: boolean;
  totpSecret?: string | null;
  totpPendingSecret?: string | null;
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface StoredAlert {
  id: string;
  title: string;
  category: 'Weather' | 'Traffic' | 'Medical' | 'Crime' | 'Utility';
  severity: 'Critical' | 'Advisory' | 'Notice';
  district: string;
  issuedAt: string;
  expiresAt: string;
  summary: string;
  details: string;
  guidance: string[];
  authority: string;
  createdBy?: string | null;
}

export interface StoredReport {
  id: string;
  referenceCode: string;
  ownerUserId?: string | null;
  category:
    | 'Suspicious Activity'
    | 'Road Hazard'
    | 'Fire or Smoke'
    | 'Medical Emergency'
    | 'Streetlight or Infrastructure'
    | 'Missing Person'
    | 'Lost Property';
  urgency: 'Emergency' | 'Urgent' | 'Routine';
  location: string;
  district: string;
  occurredAt: string;
  createdAt: string;
  description: string;
  anonymous: boolean;
  reporterName?: string | null;
  reporterPhone?: string | null;
  reporterEmail?: string | null;
  photoFilename?: string | null;
  status: 'Submitted' | 'Under Review' | 'Dispatched' | 'Resolved';
  adminNote?: string | null;
  updatedAt?: string | null;
  mapX: number;
  mapY: number;
}

export interface StoredSubscription {
  id: string;
  email: string;
  phone: string;
  district: string;
  categories: ('Weather' | 'Traffic' | 'Medical' | 'Crime' | 'Utility')[];
  updatedAt: string;
}

export interface StoredSosLog {
  id: string;
  userId?: string | null;
  userEmail?: string | null;
  regionCode: 'PK' | 'US' | 'UK' | 'EU';
  locationLabel: string;
  note: string;
  triggeredAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  target: string;
  createdAt: string;
}

export interface StoredFacility {
  id: string;
  name: string;
  type: 'police' | 'fire' | 'hospital' | 'shelter';
  district: string;
  address: string;
  phone: string;
  hours: string;
  capacityNote: string;
  lat?: number | null;
  lon?: number | null;
  x: number;
  y: number;
  source: 'db';
}

export const DISTRICT_COORDS: Record<string, { x: number; y: number }> = {
  'Central Civic': { x: 485, y: 295 },
  'North Harbor': { x: 520, y: 120 },
  Westbridge: { x: 220, y: 280 },
  Eastgate: { x: 790, y: 270 },
  Riverfront: { x: 460, y: 470 },
  'University Quarter': { x: 275, y: 145 },
};

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const SQLITE_FILE = path.resolve(DATA_DIR, 'civicshield.sqlite');
const LEGACY_JSON_FILE = path.resolve(DATA_DIR, 'civicshield-store.json');

let dbInstance: DatabaseSync | null = null;

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function savePhotoToDisk(dataUrl: string): string | null {
  ensureDirectories();
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 3.5 * 1024 * 1024) return null;
  const filename = `${crypto.randomUUID()}.${ext}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) return null;
  fs.writeFileSync(target, buffer);
  return filename;
}

export function deletePhotoFromDisk(filename?: string | null) {
  if (!filename) return;
  if (!/^[a-f0-9-]+\.(png|jpg|webp|gif)$/i.test(filename)) return;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) return;
  try {
    if (fs.existsSync(target)) fs.unlinkSync(target);
  } catch {
    // Ignore cleanup errors
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDirectories();

  const db = new DatabaseSync(SQLITE_FILE);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT 'Central Civic',
      role TEXT NOT NULL CHECK (role IN ('citizen','admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_secret TEXT,
      totp_pending_secret TEXT,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      district TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      summary TEXT NOT NULL,
      details TEXT NOT NULL,
      guidance_json TEXT NOT NULL,
      authority TEXT NOT NULL,
      created_by TEXT,
      sort_ts INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reference_code TEXT UNIQUE NOT NULL,
      owner_user_id TEXT,
      category TEXT NOT NULL,
      urgency TEXT NOT NULL,
      location TEXT NOT NULL,
      district TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      description TEXT NOT NULL,
      anonymous INTEGER NOT NULL DEFAULT 1,
      reporter_name TEXT,
      reporter_phone TEXT,
      reporter_email TEXT,
      photo_filename TEXT,
      status TEXT NOT NULL DEFAULT 'Submitted',
      admin_note TEXT,
      updated_at TEXT,
      map_x INTEGER NOT NULL,
      map_y INTEGER NOT NULL,
      sort_ts INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sos_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_email TEXT,
      region_code TEXT NOT NULL,
      location_label TEXT NOT NULL,
      note TEXT NOT NULL,
      triggered_at TEXT NOT NULL,
      sort_ts INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      created_at TEXT NOT NULL,
      sort_ts INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('police','fire','hospital','shelter')),
      district TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      hours TEXT NOT NULL DEFAULT 'Open 24 hours',
      capacity_note TEXT NOT NULL DEFAULT '',
      lat REAL,
      lon REAL,
      map_x INTEGER NOT NULL DEFAULT 500,
      map_y INTEGER NOT NULL DEFAULT 300,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
    CREATE INDEX IF NOT EXISTS idx_reports_district ON reports(district);
    CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity);
    CREATE INDEX IF NOT EXISTS idx_facilities_type ON facilities(type);
  `);

  migrateOrSeed(db);
  dbInstance = db;
  return db;
}

function migrateOrSeed(db: DatabaseSync) {
  // Remove legacy hardcoded sample/demo rows if present from earlier builds
  db.prepare(
    "DELETE FROM alerts WHERE id IN ('alt-101','alt-102','alt-103','alt-104','alt-105','alt-106') AND created_by IS NULL"
  ).run();
  db.prepare(
    "DELETE FROM reports WHERE id IN ('rep-seed-1','rep-seed-2','rep-seed-3') AND owner_user_id IS NULL"
  ).run();

  const alertCount = (db.prepare('SELECT COUNT(*) as c FROM alerts').get() as { c: number }).c;
  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

  if (alertCount > 0 || userCount > 0) return;

  // Attempt one-time migration from legacy JSON file if it exists
  if (fs.existsSync(LEGACY_JSON_FILE)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_JSON_FILE, 'utf8'));
      const insertUser = db.prepare(`
        INSERT OR IGNORE INTO users (id, name, email, phone, district, role, status, password_hash, email_verified, totp_enabled, created_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
      `);
      for (const u of legacy.users ?? []) {
        insertUser.run(
          u.id, u.name, u.email, u.phone ?? '', u.district ?? 'Central Civic',
          u.role, u.status ?? 'active', u.passwordHash, u.createdAt, u.lastLoginAt ?? null
        );
      }

      const insertAlert = db.prepare(`
        INSERT OR IGNORE INTO alerts (id, title, category, severity, district, issued_at, expires_at, summary, details, guidance_json, authority, created_by, sort_ts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      (legacy.alerts ?? []).forEach((a: StoredAlert, idx: number) => {
        if (['alt-101','alt-102','alt-103','alt-104','alt-105','alt-106'].includes(a.id)) return;
        insertAlert.run(
          a.id, a.title, a.category, a.severity, a.district, a.issuedAt, a.expiresAt,
          a.summary, a.details, JSON.stringify(a.guidance ?? []), a.authority,
          a.createdBy ?? null, Date.now() - idx * 1000
        );
      });

      const insertReport = db.prepare(`
        INSERT OR IGNORE INTO reports (id, reference_code, owner_user_id, category, urgency, location, district, occurred_at, created_at, description, anonymous, reporter_name, reporter_phone, reporter_email, photo_filename, status, admin_note, updated_at, map_x, map_y, sort_ts)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      (legacy.reports ?? []).forEach((r: StoredReport & { photoDataUrl?: string }, idx: number) => {
        if (['rep-seed-1','rep-seed-2','rep-seed-3'].includes(r.id)) return;
        const photoFile = r.photoDataUrl ? savePhotoToDisk(r.photoDataUrl) : null;
        insertReport.run(
          r.id, r.referenceCode, r.ownerUserId ?? null, r.category, r.urgency,
          r.location, r.district, r.occurredAt, r.createdAt, r.description,
          r.anonymous ? 1 : 0, r.reporterName ?? null, r.reporterPhone ?? null,
          r.reporterEmail ?? null, photoFile, r.status, r.adminNote ?? null,
          r.updatedAt ?? null, r.mapX ?? 485, r.mapY ?? 295, Date.now() - idx * 1000
        );
      });
    } catch {
      // Continue with clean empty database
    }
  }
}

// --- Row Mappers ---
export function mapUserRow(row: Record<string, unknown>): StoredUser {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    phone: String(row.phone ?? ''),
    district: String(row.district ?? 'Central Civic'),
    role: row.role as UserRole,
    status: row.status as UserStatus,
    passwordHash: String(row.password_hash),
    emailVerified: Boolean(row.email_verified),
    totpEnabled: Boolean(row.totp_enabled),
    totpSecret: row.totp_secret ? String(row.totp_secret) : null,
    totpPendingSecret: row.totp_pending_secret ? String(row.totp_pending_secret) : null,
    createdAt: String(row.created_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

export function mapAlertRow(row: Record<string, unknown>): StoredAlert {
  let guidance: string[] = [];
  try {
    guidance = JSON.parse(String(row.guidance_json ?? '[]'));
  } catch {
    guidance = [];
  }
  return {
    id: String(row.id),
    title: String(row.title),
    category: row.category as StoredAlert['category'],
    severity: row.severity as StoredAlert['severity'],
    district: String(row.district),
    issuedAt: String(row.issued_at),
    expiresAt: String(row.expires_at),
    summary: String(row.summary),
    details: String(row.details),
    guidance,
    authority: String(row.authority),
    createdBy: row.created_by ? String(row.created_by) : null,
  };
}

export function mapReportRow(row: Record<string, unknown>): StoredReport {
  return {
    id: String(row.id),
    referenceCode: String(row.reference_code),
    ownerUserId: row.owner_user_id ? String(row.owner_user_id) : null,
    category: row.category as StoredReport['category'],
    urgency: row.urgency as StoredReport['urgency'],
    location: String(row.location),
    district: String(row.district),
    occurredAt: String(row.occurred_at),
    createdAt: String(row.created_at),
    description: String(row.description),
    anonymous: Boolean(row.anonymous),
    reporterName: row.reporter_name ? String(row.reporter_name) : null,
    reporterPhone: row.reporter_phone ? String(row.reporter_phone) : null,
    reporterEmail: row.reporter_email ? String(row.reporter_email) : null,
    photoFilename: row.photo_filename ? String(row.photo_filename) : null,
    status: row.status as StoredReport['status'],
    adminNote: row.admin_note ? String(row.admin_note) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    mapX: Number(row.map_x),
    mapY: Number(row.map_y),
  };
}

export function toPublicUser(user: StoredUser) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    district: user.district,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    totpEnabled: user.totpEnabled,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt ?? undefined,
  };
}

export function toPublicReport(report: StoredReport) {
  return {
    id: report.id,
    referenceCode: report.referenceCode,
    category: report.category,
    urgency: report.urgency,
    location: report.location,
    district: report.district,
    occurredAt: report.occurredAt,
    createdAt: report.createdAt,
    description: report.description,
    anonymous: report.anonymous,
    reporterName: report.anonymous ? undefined : report.reporterName ?? undefined,
    status: report.status,
    adminNote: report.adminNote ?? undefined,
    updatedAt: report.updatedAt ?? undefined,
    mapX: report.mapX,
    mapY: report.mapY,
    hasPhoto: Boolean(report.photoFilename),
    photoUrl: report.photoFilename ? `/api/uploads/${report.photoFilename}` : undefined,
  };
}

export function toAdminReport(report: StoredReport) {
  return {
    ...toPublicReport(report),
    reporterName: report.anonymous ? undefined : report.reporterName ?? undefined,
    reporterPhone: report.anonymous ? undefined : report.reporterPhone ?? undefined,
    reporterEmail: report.anonymous ? undefined : report.reporterEmail ?? undefined,
    ownerUserId: report.ownerUserId ?? undefined,
  };
}

export function mapFacilityRow(row: Record<string, unknown>): StoredFacility {
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type as StoredFacility['type'],
    district: String(row.district),
    address: String(row.address),
    phone: String(row.phone ?? ''),
    hours: String(row.hours ?? 'Open 24 hours'),
    capacityNote: String(row.capacity_note ?? ''),
    lat: row.lat !== null && row.lat !== undefined ? Number(row.lat) : null,
    lon: row.lon !== null && row.lon !== undefined ? Number(row.lon) : null,
    x: Number(row.map_x ?? 500),
    y: Number(row.map_y ?? 300),
    source: 'db',
  };
}

export function recordAudit(actorEmail: string, action: string, target: string): void {
  const db = getDb();
  const id = `aud-${Date.now()}-${crypto.randomInt(100, 999)}`;
  db.prepare(
    'INSERT INTO audit_logs (id, actor_email, action, target, created_at, sort_ts) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, actorEmail, action, target, new Date().toLocaleString(), Date.now());
}
