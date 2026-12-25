import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import {
  DISTRICT_COORDS,
  KARACHI_DISTRICT_LATLON,
  UPLOADS_DIR,
  canDepartmentHandleCategory,
  deletePhotoFromDisk,
  getDb,
  mapAlertRow,
  mapCheckInRow,
  mapFacilityRow,
  mapNotificationLogRow,
  mapReportRow,
  mapUserRow,
  recordAudit,
  savePhotoToDisk,
  toAdminReport,
  toPublicReport,
  toPublicUser,
  type AdminDepartment,
  type UserRole,
} from './server/store.ts';
import {
  dispatchAlertNotifications,
  getNotificationConfigStatus,
  sendEmailNotification,
  sendSmsNotification,
} from './server/notifications.ts';
import {
  buildOtpAuthUri,
  generateTotpSecret,
  verifyTotpCode,
} from './server/totp.ts';
import {
  adminSetupSchema,
  adminUpdateReportSchema,
  createAlertSchema,
  createCheckInSchema,
  createFacilitySchema,
  createReportSchema,
  disableTwoFactorSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  sosLogSchema,
  subscriptionSchema,
  testNotificationSchema,
  totpCodeSchema,
  updateAlertSchema,
  updateUserRoleSchema,
  userStatusSchema,
  verifyTwoFactorLoginSchema,
} from './server/validation.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';
const JWT_SECRET =
  process.env.JWT_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const ENV_ADMIN_EMAIL = process.env.ADMIN_EMAIL?.trim().toLowerCase() || '';
const ENV_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const HAS_ENV_ADMIN = Boolean(ENV_ADMIN_EMAIL && ENV_ADMIN_PASSWORD);

const BCRYPT_ROUNDS = 12;

// Real-time Server-Sent Events (SSE) broadcaster
const sseClients = new Set<Response>();

function broadcastEvent(event: string, payload: Record<string, unknown> = {}) {
  const frame = `event: ${event}\ndata: ${JSON.stringify({ ...payload, ts: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

interface TokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  department?: AdminDepartment;
  name: string;
  isEnvAdmin?: boolean;
  purpose?: 'session' | '2fa';
}

interface AuthenticatedRequest extends Request {
  auth?: TokenPayload;
}

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function signAuthToken(payload: TokenPayload, expiresIn: '24h' | '5m' = '24h'): string {
  return jwt.sign({ ...payload, purpose: payload.purpose ?? 'session' }, JWT_SECRET, {
    expiresIn,
  });
}

function getAdminAccountExists(): boolean {
  if (HAS_ENV_ADMIN) return true;
  const db = getDb();
  const row = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: string } | undefined;
  return Boolean(row);
}

function getReservedAdminEmail(): string | null {
  if (ENV_ADMIN_EMAIL) return ENV_ADMIN_EMAIL;
  const db = getDb();
  const row = db
    .prepare("SELECT email FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { email: string } | undefined;
  return row?.email ?? null;
}

function formatNowShort(): string {
  return new Date().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateReferenceCode(): string {
  const digits = crypto.randomInt(1000, 9999);
  return `CS-${new Date().getFullYear()}-${digits}`;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

function resolveToken(req: Request): TokenPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as TokenPayload;
    if (!decoded || !decoded.sub || !decoded.role) return null;
    if (decoded.purpose && decoded.purpose !== 'session') return null;
    if (decoded.isEnvAdmin) {
      if (!HAS_ENV_ADMIN || decoded.email !== ENV_ADMIN_EMAIL) return null;
      return { ...decoded, department: 'all' };
    }
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(decoded.sub) as Record<string, unknown> | undefined;
    if (!row) return null;
    const user = mapUserRow(row);
    if (user.status !== 'active') return null;
    return {
      sub: user.id,
      email: user.email,
      role: user.role,
      department: user.department ?? 'all',
      name: user.name,
      purpose: 'session',
    };
  } catch {
    return null;
  }
}

function getVoterKey(req: Request): string {
  const auth = resolveToken(req);
  if (auth) return `u:${auth.sub}`;
  const rawIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'anon').split(',')[0].trim();
  const ua = String(req.headers['user-agent'] || '').slice(0, 80);
  return `a:${sha256(`${rawIp}|${ua}`).slice(0, 24)}`;
}

function resolveReportLatLon(
  district: string,
  locationText: string,
  explicitLat?: number,
  explicitLon?: number
): { lat: number; lon: number } {
  if (typeof explicitLat === 'number' && typeof explicitLon === 'number') {
    return { lat: explicitLat, lon: explicitLon };
  }
  const gpsMatch = locationText.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
  if (gpsMatch) {
    const lat = Number(gpsMatch[1]);
    const lon = Number(gpsMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat, lon };
    }
  }
  const base = KARACHI_DISTRICT_LATLON[district] ?? { lat: 24.8607, lon: 67.0011 };
  // Small spread (~200-400m) so multiple reports in the same Karachi district remain visible
  const dLat = (crypto.randomInt(-30, 31) / 10000);
  const dLon = (crypto.randomInt(-35, 36) / 10000);
  return {
    lat: Number((base.lat + dLat).toFixed(5)),
    lon: Number((base.lon + dLon).toFixed(5)),
  };
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const payload = resolveToken(req);
  if (!payload) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.auth = payload;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const dept = req.auth?.department ?? 'all';
  if (!req.auth || req.auth.role !== 'admin' || dept !== 'all') {
    res.status(403).json({ error: 'Super Administrator privileges required for this action.' });
    return;
  }
  next();
}

function formatZodError(err: { issues: { path: PropertyKey[]; message: string }[] }) {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return {
    error: err.issues[0]?.message || 'Validation failed.',
    fieldErrors,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 50,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
  });

  const reportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many submissions from this connection. Please try again shortly.' },
  });

  // Boot SQLite database & run migrations
  const db = getDb();

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, database: 'sqlite', timestamp: new Date().toISOString() });
  });

  // --- Real-Time SSE Stream ---
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    sseClients.add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(res);
    });
  });

  // --- Safe Disk Photo Serving ---
  app.get('/api/uploads/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]+\.(png|jpg|webp|gif)$/i.test(filename)) {
      res.status(400).json({ error: 'Invalid file name.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // --- Auth Status ---
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      adminSetupRequired: !getAdminAccountExists(),
      envAdminManaged: HAS_ENV_ADMIN,
      adminEmailHint: HAS_ENV_ADMIN ? ENV_ADMIN_EMAIL : null,
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.isEnvAdmin) {
      res.json({
        user: {
          id: auth.sub,
          name: auth.name,
          email: auth.email,
          phone: '',
          district: 'Saddar',
          role: 'admin',
          status: 'active',
          emailVerified: true,
          totpEnabled: false,
          createdAt: 'Environment Configured',
        },
      });
      return;
    }
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(auth.sub) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: toPublicUser(mapUserRow(row)) });
  });

  // --- Citizen Registration ---
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { name, email, phone, district, password } = parsed.data;
    const reservedAdmin = getReservedAdminEmail();
    if (reservedAdmin && email === reservedAdmin) {
      res.status(403).json({
        error: 'This email is reserved for administrator access. Use a citizen email.',
        fieldErrors: { email: 'Reserved for administrator access.' },
      });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(email);
    if (existing) {
      res.status(409).json({
        error: 'An account with this email already exists.',
        fieldErrors: { email: 'Email is already registered.' },
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const id = `usr-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const now = formatNowShort();

    db.prepare(`
      INSERT INTO users (id, name, email, phone, district, role, status, password_hash, email_verified, totp_enabled, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, 'citizen', 'active', ?, 0, 0, ?, ?)
    `).run(id, name, email, phone || '', district || 'Saddar', passwordHash, now, now);

    const created = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>
    );

    const token = signAuthToken({
      sub: created.id,
      email: created.email,
      role: 'citizen',
      name: created.name,
    });

    res.status(201).json({ token, user: toPublicUser(created) });
  });

  // --- Citizen Verify Email (instant local confirmation flow) ---
  app.post('/api/auth/verify-email', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.isEnvAdmin) {
      res.json({ verified: true });
      return;
    }
    db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(auth.sub);
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(auth.sub) as Record<string, unknown> | undefined;
    res.json({ user: row ? toPublicUser(mapUserRow(row)) : null });
  });

  // --- Forgot & Reset Password ---
  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const { email } = parsed.data;
    const row = db
      .prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
      .get(email) as Record<string, unknown> | undefined;

    if (!row) {
      res.json({
        message: 'If an account matches this email, a reset code has been generated.',
      });
      return;
    }

    const rawCode = String(crypto.randomInt(100000, 999999));
    const tokenHash = sha256(rawCode);
    const expiresAt = Date.now() + 15 * 60 * 1000;

    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(String(row.id));
    db.prepare(
      'INSERT INTO password_resets (id, user_id, email, token_hash, expires_at, used) VALUES (?, ?, ?, ?, ?, 0)'
    ).run(`rst-${Date.now()}`, String(row.id), email, tokenHash, expiresAt);

    const cfg = getNotificationConfigStatus();
    if (cfg.emailConfigured) {
      const delivery = await sendEmailNotification(
        email,
        'CivicShield Password Reset Code',
        `Your one-time CivicShield password reset code is: ${rawCode}\nThis code expires in 15 minutes.`
      );
      if (delivery.status === 'sent') {
        res.json({
          message: 'A 6-digit reset code has been sent to your email address (valid for 15 minutes).',
        });
        return;
      }
    }

    // Preview fallback only when no SMTP/Resend provider is configured
    res.json({
      message: 'Reset code generated (valid for 15 minutes). Configure SMTP or Resend to email codes automatically.',
      previewResetCode: rawCode,
    });
  });

  app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const { email, resetCode, newPassword } = parsed.data;
    const resetRow = db
      .prepare(
        'SELECT * FROM password_resets WHERE email = ? AND used = 0 ORDER BY expires_at DESC LIMIT 1'
      )
      .get(email) as Record<string, unknown> | undefined;

    if (!resetRow || Number(resetRow.expires_at) < Date.now()) {
      res.status(400).json({ error: 'Reset code is invalid or has expired.' });
      return;
    }

    if (!safeEqualString(sha256(resetCode), String(resetRow.token_hash))) {
      res.status(400).json({ error: 'Incorrect reset code.' });
      return;
    }

    const nextHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      nextHash,
      String(resetRow.user_id)
    );
    db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').run(String(resetRow.id));
    recordAudit(email, 'Password Reset Completed', email);

    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  });

  // --- Citizen Login ---
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { email, password } = parsed.data;
    if (HAS_ENV_ADMIN && email === ENV_ADMIN_EMAIL) {
      res.status(403).json({
        error: 'Please use the Admin Sign In tab for administrator accounts.',
      });
      return;
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
      .get(email) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = mapUserRow(row);
    if (user.role === 'admin') {
      res.status(403).json({
        error: 'Please use the Admin Sign In tab for administrator accounts.',
      });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status !== 'active') {
      res.status(403).json({
        error: 'Your account has been suspended by an administrator.',
      });
      return;
    }

    const now = formatNowShort();
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, user.id);
    user.lastLoginAt = now;

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      role: 'citizen',
      name: user.name,
    });

    res.json({ token, user: toPublicUser(user) });
  });

  // --- First-Run Admin Setup ---
  app.post('/api/auth/admin/setup', authLimiter, async (req, res) => {
    if (getAdminAccountExists()) {
      res.status(403).json({
        error: 'An administrator account is already configured. Please sign in.',
      });
      return;
    }

    const parsed = adminSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { name, email, password } = parsed.data;
    const existing = db.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').get(email);
    if (existing) {
      res.status(409).json({
        error: 'Choose a separate email address that is not already registered as a citizen.',
        fieldErrors: { email: 'Must be a separate email address from citizen accounts.' },
      });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const id = `adm-${Date.now()}`;
    const now = formatNowShort();

    db.prepare(`
      INSERT INTO users (id, name, email, phone, district, role, status, password_hash, email_verified, totp_enabled, created_at, last_login_at)
      VALUES (?, ?, ?, '', 'Saddar', 'admin', 'active', ?, 1, 0, ?, ?)
    `).run(id, name, email, passwordHash, now, now);

    const admin = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>
    );
    recordAudit(email, 'Admin Account Initialized', email);

    const token = signAuthToken({
      sub: admin.id,
      email: admin.email,
      role: 'admin',
      name: admin.name,
    });

    res.status(201).json({ token, user: toPublicUser(admin) });
  });

  // --- Separate Admin Login (with optional 2FA challenge) ---
  app.post('/api/auth/admin/login', authLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { email, password } = parsed.data;

    if (HAS_ENV_ADMIN) {
      if (safeEqualString(email, ENV_ADMIN_EMAIL) && safeEqualString(password, ENV_ADMIN_PASSWORD)) {
        recordAudit(email, 'Admin Signed In', 'Environment Admin');
        const token = signAuthToken({
          sub: 'env-admin',
          email: ENV_ADMIN_EMAIL,
          role: 'admin',
          name: 'System Administrator',
          isEnvAdmin: true,
        });
        res.json({
          token,
          user: {
            id: 'env-admin',
            name: 'System Administrator',
            email: ENV_ADMIN_EMAIL,
            phone: '',
            district: 'Saddar',
            role: 'admin',
            status: 'active',
            emailVerified: true,
            totpEnabled: false,
            createdAt: 'Environment Configured',
          },
        });
        return;
      }
      res.status(401).json({ error: 'Invalid administrator email or password.' });
      return;
    }

    const row = db
      .prepare("SELECT * FROM users WHERE email = ? AND role = 'admin' LIMIT 1")
      .get(email) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(401).json({ error: 'Invalid administrator email or password.' });
      return;
    }

    const admin = mapUserRow(row);
    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid administrator email or password.' });
      return;
    }

    if (admin.totpEnabled && admin.totpSecret) {
      const challengeToken = signAuthToken(
        {
          sub: admin.id,
          email: admin.email,
          role: 'admin',
          name: admin.name,
          purpose: '2fa',
        },
        '5m'
      );
      res.json({ requiresTwoFactor: true, challengeToken });
      return;
    }

    const now = formatNowShort();
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, admin.id);
    admin.lastLoginAt = now;
    recordAudit(admin.email, 'Admin Signed In', admin.email);

    const token = signAuthToken({
      sub: admin.id,
      email: admin.email,
      role: 'admin',
      name: admin.name,
    });

    res.json({ token, user: toPublicUser(admin) });
  });

  // --- Admin 2FA Login Verification ---
  app.post('/api/auth/admin/verify-2fa', authLimiter, (req, res) => {
    const parsed = verifyTwoFactorLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    let decoded: TokenPayload;
    try {
      decoded = jwt.verify(parsed.data.challengeToken, JWT_SECRET) as TokenPayload;
      if (decoded.purpose !== '2fa' || decoded.role !== 'admin') {
        throw new Error('Invalid challenge');
      }
    } catch {
      res.status(401).json({ error: '2FA challenge expired. Please sign in again.' });
      return;
    }

    const row = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'admin' LIMIT 1")
      .get(decoded.sub) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(401).json({ error: 'Administrator account not found.' });
      return;
    }
    const admin = mapUserRow(row);
    if (!admin.totpEnabled || !admin.totpSecret) {
      res.status(400).json({ error: 'Two-factor authentication is not enabled.' });
      return;
    }

    if (!verifyTotpCode(admin.totpSecret, parsed.data.code)) {
      res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
      return;
    }

    const now = formatNowShort();
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(now, admin.id);
    admin.lastLoginAt = now;
    recordAudit(admin.email, 'Admin Signed In (2FA)', admin.email);

    const token = signAuthToken({
      sub: admin.id,
      email: admin.email,
      role: 'admin',
      name: admin.name,
    });

    res.json({ token, user: toPublicUser(admin) });
  });

  // --- Admin 2FA Enrollment & Disable ---
  app.post('/api/admin/security/2fa/start', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.isEnvAdmin) {
      res.status(400).json({
        error: '2FA enrollment applies to database-managed admin accounts.',
      });
      return;
    }
    const secret = generateTotpSecret(20);
    db.prepare('UPDATE users SET totp_pending_secret = ? WHERE id = ?').run(secret, auth.sub);
    res.json({
      secret,
      otpauthUri: buildOtpAuthUri(auth.email, secret, 'CivicShield'),
    });
  });

  app.post('/api/admin/security/2fa/confirm', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const parsed = totpCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(auth.sub) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const user = mapUserRow(row);
    if (!user.totpPendingSecret) {
      res.status(400).json({ error: 'Start 2FA setup first to generate a secret key.' });
      return;
    }
    if (!verifyTotpCode(user.totpPendingSecret, parsed.data.code)) {
      res.status(400).json({ error: 'Code did not match. Check your authenticator app time.' });
      return;
    }

    db.prepare(
      'UPDATE users SET totp_enabled = 1, totp_secret = ?, totp_pending_secret = NULL WHERE id = ?'
    ).run(user.totpPendingSecret, auth.sub);
    recordAudit(auth.email, 'Enabled Admin 2FA (TOTP)', auth.email);

    const updated = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(auth.sub) as Record<string, unknown>
    );
    res.json({ user: toPublicUser(updated) });
  });

  app.post('/api/admin/security/2fa/disable', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const parsed = disableTwoFactorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(auth.sub) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const user = mapUserRow(row);
    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Incorrect administrator password.' });
      return;
    }

    db.prepare(
      'UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_pending_secret = NULL WHERE id = ?'
    ).run(auth.sub);
    recordAudit(auth.email, 'Disabled Admin 2FA', auth.email);

    const updated = mapUserRow(
      db.prepare('SELECT * FROM users WHERE id = ?').get(auth.sub) as Record<string, unknown>
    );
    res.json({ user: toPublicUser(updated) });
  });

  // --- Public Alerts API ---
  app.get('/api/alerts', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const severity = typeof req.query.severity === 'string' ? req.query.severity : '';
    const district = typeof req.query.district === 'string' ? req.query.district : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (category && category !== 'All') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (severity && severity !== 'All') {
      clauses.push('severity = ?');
      params.push(severity);
    }
    if (district && district !== 'All Districts') {
      clauses.push('district = ?');
      params.push(district);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM alerts ${whereSql} ORDER BY sort_ts DESC`)
      .all(...params) as Record<string, unknown>[];

    const alerts = rows.map(mapAlertRow).filter((a) => {
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.district.toLowerCase().includes(q)
      );
    });

    res.json({ alerts });
  });

  // --- Alert Subscriptions ---
  app.post('/api/subscriptions', reportLimiter, (req, res) => {
    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { email, phone, district, categories } = parsed.data;
    const now = formatNowShort();

    const existing = email
      ? (db.prepare('SELECT id FROM subscriptions WHERE email = ? LIMIT 1').get(email) as
          | { id: string }
          | undefined)
      : (db.prepare('SELECT id FROM subscriptions WHERE phone = ? LIMIT 1').get(phone) as
          | { id: string }
          | undefined);

    const id = existing ? existing.id : `sub-${Date.now()}-${crypto.randomInt(100, 999)}`;
    if (existing) {
      db.prepare(
        'UPDATE subscriptions SET email = ?, phone = ?, district = ?, categories_json = ?, updated_at = ? WHERE id = ?'
      ).run(email, phone, district, JSON.stringify(categories), now, id);
    } else {
      db.prepare(
        'INSERT INTO subscriptions (id, email, phone, district, categories_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, email, phone, district, JSON.stringify(categories), now);
    }

    res.status(201).json({
      subscription: { id, email, phone, district, categories, updatedAt: now },
    });
  });

  // --- Public Reports API ---
  app.get('/api/reports', (req, res) => {
    const voterKey = getVoterKey(req);
    const rows = db
      .prepare('SELECT * FROM reports ORDER BY sort_ts DESC')
      .all() as Record<string, unknown>[];
    const confirmedRows = db
      .prepare('SELECT report_id FROM report_confirmations WHERE voter_key = ?')
      .all(voterKey) as { report_id: string }[];
    const confirmedSet = new Set(confirmedRows.map((c) => c.report_id));
    res.json({
      reports: rows.map((r) => {
        const mapped = mapReportRow(r);
        return {
          ...toPublicReport(mapped),
          userConfirmed: confirmedSet.has(mapped.id),
        };
      }),
    });
  });

  app.get('/api/reports/track/:refCode', (req, res) => {
    const refCode = req.params.refCode.trim().toUpperCase();
    const row = db
      .prepare('SELECT * FROM reports WHERE UPPER(reference_code) = ? LIMIT 1')
      .get(refCode) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'No report found with that reference code.' });
      return;
    }
    const mapped = mapReportRow(row);
    const voterKey = getVoterKey(req);
    const voted = db
      .prepare('SELECT 1 FROM report_confirmations WHERE report_id = ? AND voter_key = ?')
      .get(mapped.id, voterKey);
    res.json({
      report: { ...toPublicReport(mapped), userConfirmed: Boolean(voted) },
    });
  });

  app.get('/api/reports/mine', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM reports WHERE owner_user_id = ? ORDER BY sort_ts DESC')
      .all(req.auth!.sub) as Record<string, unknown>[];
    res.json({
      reports: rows.map((r) => ({
        ...toPublicReport(mapReportRow(r)),
        isUserSubmitted: true,
      })),
    });
  });

  app.post('/api/reports', reportLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const auth = resolveToken(req);
    const data = parsed.data;
    const base = DISTRICT_COORDS[data.district] ?? { x: 485, y: 310 };
    const mapX = Math.min(940, Math.max(60, base.x + crypto.randomInt(-45, 45)));
    const mapY = Math.min(540, Math.max(60, base.y + crypto.randomInt(-35, 35)));
    const coords = resolveReportLatLon(data.district, data.location, data.lat, data.lon);
    const photoFilename = data.photoDataUrl ? savePhotoToDisk(data.photoDataUrl) : null;

    const id = `rep-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const referenceCode = generateReferenceCode();
    const createdAt = formatNowShort();

    db.prepare(`
      INSERT INTO reports (
        id, reference_code, owner_user_id, category, urgency, location, district,
        occurred_at, created_at, description, anonymous, reporter_name, reporter_phone,
        reporter_email, photo_filename, status, admin_note, updated_at, lat, lon,
        confirmations_count, map_x, map_y, sort_ts
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', NULL, NULL, ?, ?, 0, ?, ?, ?)
    `).run(
      id,
      referenceCode,
      auth?.sub ?? null,
      data.category,
      data.urgency,
      data.location,
      data.district,
      data.occurredAt,
      createdAt,
      data.description,
      data.anonymous ? 1 : 0,
      data.anonymous ? null : data.reporterName ?? null,
      data.anonymous ? null : data.reporterPhone ?? null,
      data.anonymous ? null : data.reporterEmail ?? null,
      photoFilename,
      coords.lat,
      coords.lon,
      mapX,
      mapY,
      Date.now()
    );

    const created = mapReportRow(
      db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as Record<string, unknown>
    );
    const publicPayload = { ...toPublicReport(created), isUserSubmitted: true };
    broadcastEvent('report_created', { referenceCode, district: data.district, urgency: data.urgency });
    res.status(201).json({ report: publicPayload });
  });

  app.post('/api/reports/:id/confirm', reportLimiter, (req, res) => {
    const row = db
      .prepare('SELECT * FROM reports WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const reportId = String(row.id);
    const voterKey = getVoterKey(req);
    const existing = db
      .prepare('SELECT 1 FROM report_confirmations WHERE report_id = ? AND voter_key = ?')
      .get(reportId, voterKey);

    let userConfirmed: boolean;
    if (existing) {
      db.prepare('DELETE FROM report_confirmations WHERE report_id = ? AND voter_key = ?').run(
        reportId,
        voterKey
      );
      userConfirmed = false;
    } else {
      db.prepare(
        'INSERT INTO report_confirmations (report_id, voter_key, created_at) VALUES (?, ?, ?)'
      ).run(reportId, voterKey, new Date().toISOString());
      userConfirmed = true;
    }

    const totalRow = db
      .prepare('SELECT COUNT(*) as c FROM report_confirmations WHERE report_id = ?')
      .get(reportId) as { c: number };
    const confirmationsCount = Number(totalRow.c);
    db.prepare('UPDATE reports SET confirmations_count = ? WHERE id = ?').run(
      confirmationsCount,
      reportId
    );
    broadcastEvent('report_updated', { id: reportId, confirmationsCount });
    res.json({ id: reportId, confirmationsCount, userConfirmed });
  });

  app.delete('/api/reports/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    const row = db
      .prepare('SELECT * FROM reports WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const target = mapReportRow(row);
    const isAllowedAdmin =
      auth.role === 'admin' && canDepartmentHandleCategory(auth.department, target.category);
    if (!isAllowedAdmin && target.ownerUserId !== auth.sub) {
      res.status(403).json({ error: 'You do not have permission to delete this report.' });
      return;
    }
    deletePhotoFromDisk(target.photoFilename);
    db.prepare('DELETE FROM reports WHERE id = ?').run(target.id);
    if (auth.role === 'admin') {
      recordAudit(auth.email, 'Deleted Report', target.referenceCode);
    }
    broadcastEvent('report_deleted', { id: target.id });
    res.json({ ok: true });
  });

  // --- "I'm Safe" Check-In & Family Live-Share ---
  app.get('/api/safety-checkins', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM safety_checkins ORDER BY sort_ts DESC LIMIT 20')
      .all() as Record<string, unknown>[];
    res.json({
      checkIns: rows.map((r) => {
        const mapped = mapCheckInRow(r);
        return {
          id: mapped.id,
          shareCode: mapped.shareCode,
          displayName: mapped.displayName,
          status: mapped.status,
          locationLabel: mapped.locationLabel,
          lat: mapped.lat ?? undefined,
          lon: mapped.lon ?? undefined,
          message: mapped.message,
          createdAt: mapped.createdAt,
        };
      }),
    });
  });

  app.get('/api/safety-checkins/:shareCode', (req, res) => {
    const code = req.params.shareCode.trim().toUpperCase();
    const row = db
      .prepare('SELECT * FROM safety_checkins WHERE UPPER(share_code) = ? LIMIT 1')
      .get(code) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Safety check-in link not found.' });
      return;
    }
    const mapped = mapCheckInRow(row);
    res.json({
      checkIn: {
        id: mapped.id,
        shareCode: mapped.shareCode,
        displayName: mapped.displayName,
        status: mapped.status,
        locationLabel: mapped.locationLabel,
        lat: mapped.lat ?? undefined,
        lon: mapped.lon ?? undefined,
        message: mapped.message,
        createdAt: mapped.createdAt,
      },
    });
  });

  app.post('/api/safety-checkins', reportLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = createCheckInSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const auth = resolveToken(req);
    const id = `chk-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const shareCode = `SAFE-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomInt(10, 99)}`;
    const createdAt = formatNowShort();

    db.prepare(`
      INSERT INTO safety_checkins
      (id, share_code, user_id, display_name, status, location_label, lat, lon, message, created_at, sort_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      shareCode,
      auth?.sub ?? null,
      parsed.data.displayName,
      parsed.data.status,
      parsed.data.locationLabel,
      parsed.data.lat ?? null,
      parsed.data.lon ?? null,
      parsed.data.message || (parsed.data.status === 'safe' ? 'I am safe in this area.' : 'Need urgent help at my location.'),
      createdAt,
      Date.now()
    );

    const created = mapCheckInRow(
      db.prepare('SELECT * FROM safety_checkins WHERE id = ?').get(id) as Record<string, unknown>
    );
    broadcastEvent('checkin_created', {
      shareCode: created.shareCode,
      status: created.status,
      locationLabel: created.locationLabel,
    });
    res.status(201).json({
      checkIn: {
        id: created.id,
        shareCode: created.shareCode,
        displayName: created.displayName,
        status: created.status,
        locationLabel: created.locationLabel,
        lat: created.lat ?? undefined,
        lon: created.lon ?? undefined,
        message: created.message,
        createdAt: created.createdAt,
      },
    });
  });

  // --- SOS Check-in Log ---
  app.post('/api/sos-log', reportLimiter, (req: AuthenticatedRequest, res) => {
    const parsed = sosLogSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const auth = resolveToken(req);
    const id = `sos-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const triggeredAt = new Date().toLocaleString();

    db.prepare(
      'INSERT INTO sos_logs (id, user_id, user_email, region_code, location_label, note, triggered_at, sort_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      auth?.sub ?? null,
      auth?.email ?? null,
      parsed.data.regionCode,
      parsed.data.locationLabel,
      parsed.data.note,
      triggeredAt,
      Date.now()
    );

    const entry = {
      id,
      userId: auth?.sub,
      userEmail: auth?.email,
      regionCode: parsed.data.regionCode,
      locationLabel: parsed.data.locationLabel,
      note: parsed.data.note,
      triggeredAt,
    };
    broadcastEvent('sos_created', { locationLabel: parsed.data.locationLabel });
    res.status(201).json({ entry });
  });

  // --- Admin Protected Routes (Department-Scoped RBAC) ---
  app.get('/api/admin/overview', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const dept = req.auth!.department ?? 'all';
    const alerts = (
      db.prepare('SELECT * FROM alerts ORDER BY sort_ts DESC').all() as Record<string, unknown>[]
    ).map(mapAlertRow);
    const allReports = (
      db.prepare('SELECT * FROM reports ORDER BY sort_ts DESC').all() as Record<string, unknown>[]
    ).map(mapReportRow);
    const reports = allReports.filter((r) => canDepartmentHandleCategory(dept, r.category));

    const citizensCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'citizen'").get() as { c: number }
    ).c;
    const subscriptionsCount = (
      db.prepare('SELECT COUNT(*) as c FROM subscriptions').get() as { c: number }
    ).c;
    const sosLogsCount = (
      db.prepare('SELECT COUNT(*) as c FROM sos_logs').get() as { c: number }
    ).c;
    const checkInsCount = (
      db.prepare('SELECT COUNT(*) as c FROM safety_checkins').get() as { c: number }
    ).c;
    const notificationsSentCount = (
      db.prepare("SELECT COUNT(*) as c FROM notification_logs WHERE status = 'sent'").get() as {
        c: number;
      }
    ).c;

    const reportsByStatus = {
      Submitted: 0,
      'Under Review': 0,
      Dispatched: 0,
      Resolved: 0,
    };
    const reportsByCategory: Record<string, number> = {};
    const reportsByDistrict: Record<string, number> = {};

    for (const r of reports) {
      reportsByStatus[r.status] += 1;
      reportsByCategory[r.category] = (reportsByCategory[r.category] ?? 0) + 1;
      reportsByDistrict[r.district] = (reportsByDistrict[r.district] ?? 0) + 1;
    }

    const recentAudit = (
      db
        .prepare('SELECT * FROM audit_logs ORDER BY sort_ts DESC LIMIT 6')
        .all() as Record<string, unknown>[]
    ).map((row) => ({
      id: String(row.id),
      actorEmail: String(row.actor_email),
      action: String(row.action),
      target: String(row.target),
      createdAt: String(row.created_at),
    }));

    res.json({
      departmentScope: dept,
      stats: {
        activeAlerts: alerts.length,
        criticalAlerts: alerts.filter((a) => a.severity === 'Critical').length,
        totalReports: reports.length,
        openReports: reports.filter((r) => r.status !== 'Resolved').length,
        citizensCount,
        subscriptionsCount,
        sosLogsCount,
        checkInsCount,
        notificationsSentCount,
      },
      reportsByStatus,
      reportsByCategory,
      reportsByDistrict,
      recentUrgentReports: reports
        .filter((r) => r.status !== 'Resolved')
        .slice(0, 5)
        .map(toAdminReport),
      recentAudit,
    });
  });

  app.get('/api/admin/reports', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const dept = req.auth!.department ?? 'all';
    const rows = db
      .prepare('SELECT * FROM reports ORDER BY sort_ts DESC')
      .all() as Record<string, unknown>[];
    const filtered = rows
      .map(mapReportRow)
      .filter((r) => canDepartmentHandleCategory(dept, r.category));
    res.json({ reports: filtered.map(toAdminReport) });
  });

  app.patch('/api/admin/reports/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = adminUpdateReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM reports WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const current = mapReportRow(row);
    const dept = req.auth!.department ?? 'all';
    if (!canDepartmentHandleCategory(dept, current.category)) {
      res.status(403).json({
        error: `Your department desk (${dept}) does not handle "${current.category}" reports.`,
      });
      return;
    }
    const updatedAt = formatNowShort();
    const nextNote = parsed.data.adminNote !== undefined ? parsed.data.adminNote : current.adminNote ?? null;

    db.prepare('UPDATE reports SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.status,
      nextNote,
      updatedAt,
      current.id
    );

    const updated = mapReportRow(
      db.prepare('SELECT * FROM reports WHERE id = ?').get(current.id) as Record<string, unknown>
    );
    recordAudit(
      req.auth!.email,
      `Updated Report Status → ${updated.status} (${dept})`,
      updated.referenceCode
    );
    broadcastEvent('report_updated', {
      id: updated.id,
      referenceCode: updated.referenceCode,
      status: updated.status,
    });
    res.json({ report: toAdminReport(updated) });
  });

  app.post('/api/admin/alerts', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = createAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const id = `alt-${Date.now()}`;
    const issuedAt = formatNowShort();

    db.prepare(`
      INSERT INTO alerts (id, title, category, severity, district, issued_at, expires_at, summary, details, guidance_json, authority, created_by, sort_ts)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.title,
      parsed.data.category,
      parsed.data.severity,
      parsed.data.district,
      issuedAt,
      parsed.data.expiresAt,
      parsed.data.summary,
      parsed.data.details,
      JSON.stringify(parsed.data.guidance),
      parsed.data.authority,
      req.auth!.email,
      Date.now()
    );

    const created = mapAlertRow(
      db.prepare('SELECT * FROM alerts WHERE id = ?').get(id) as Record<string, unknown>
    );
    recordAudit(req.auth!.email, 'Published Safety Alert', created.title);
    broadcastEvent('alert_created', {
      id: created.id,
      title: created.title,
      severity: created.severity,
      district: created.district,
    });
    // Trigger real Email/SMS dispatch asynchronously to matching subscribers
    void dispatchAlertNotifications(created).catch(() => {
      // Delivery failures are logged in notification_logs
    });
    res.status(201).json({ alert: created });
  });

  app.patch('/api/admin/alerts/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = updateAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM alerts WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    const existing = mapAlertRow(row);
    const merged = { ...existing, ...parsed.data };
    db.prepare(`
      UPDATE alerts SET title=?, category=?, severity=?, district=?, expires_at=?, summary=?, details=?, guidance_json=?, authority=?
      WHERE id=?
    `).run(
      merged.title, merged.category, merged.severity, merged.district, merged.expiresAt,
      merged.summary, merged.details, JSON.stringify(merged.guidance), merged.authority, existing.id
    );
    recordAudit(req.auth!.email, 'Updated Safety Alert', merged.title);
    broadcastEvent('alert_updated', { id: existing.id });
    res.json({ alert: merged });
  });

  app.delete('/api/admin/alerts/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT * FROM alerts WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    const title = String(row.title);
    db.prepare('DELETE FROM alerts WHERE id = ?').run(req.params.id);
    recordAudit(req.auth!.email, 'Deleted Safety Alert', title);
    broadcastEvent('alert_deleted', { id: req.params.id });
    res.json({ ok: true });
  });

  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM users ORDER BY created_at DESC')
      .all() as Record<string, unknown>[];
    res.json({ users: rows.map((r) => toPublicUser(mapUserRow(r))) });
  });

  app.patch('/api/admin/users/:id/status', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = userStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const user = mapUserRow(row);
    if (user.role === 'admin' && user.department === 'all') {
      res.status(403).json({ error: 'Super Administrator accounts cannot be suspended here.' });
      return;
    }
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(parsed.data.status, user.id);
    user.status = parsed.data.status;
    recordAudit(req.auth!.email, `Set User Status → ${parsed.data.status}`, user.email);
    res.json({ user: toPublicUser(user) });
  });

  app.patch('/api/admin/users/:id/role', requireAuth, requireSuperAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const row = db
      .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const user = mapUserRow(row);
    if (user.id === req.auth!.sub && parsed.data.role !== 'admin') {
      res.status(400).json({ error: 'You cannot demote your own active admin account.' });
      return;
    }
    const nextRole = parsed.data.role;
    const nextDept: AdminDepartment = nextRole === 'admin' ? parsed.data.department : 'all';
    db.prepare('UPDATE users SET role = ?, department = ? WHERE id = ?').run(
      nextRole,
      nextDept,
      user.id
    );
    user.role = nextRole;
    user.department = nextDept;
    recordAudit(
      req.auth!.email,
      `Assigned Role → ${nextRole} (${nextDept})`,
      user.email
    );
    res.json({ user: toPublicUser(user) });
  });

  app.get('/api/admin/notifications', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM notification_logs ORDER BY sort_ts DESC LIMIT 50')
      .all() as Record<string, unknown>[];
    res.json({
      config: getNotificationConfigStatus(),
      logs: rows.map((r) => {
        const log = mapNotificationLogRow(r);
        return {
          id: log.id,
          channel: log.channel,
          recipient: log.recipient,
          subject: log.subject,
          bodyPreview: log.bodyPreview,
          status: log.status,
          provider: log.provider,
          errorMessage: log.errorMessage ?? undefined,
          createdAt: log.createdAt,
        };
      }),
    });
  });

  app.post('/api/admin/notifications/test', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const parsed = testNotificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const result =
      parsed.data.channel === 'email'
        ? await sendEmailNotification(
            parsed.data.recipient,
            'CivicShield Karachi — Test Alert Delivery',
            parsed.data.message
          )
        : await sendSmsNotification(parsed.data.recipient, parsed.data.message);
    recordAudit(
      req.auth!.email,
      `Sent Test ${parsed.data.channel.toUpperCase()} (${result.status})`,
      parsed.data.recipient
    );
    res.json({ result });
  });

  app.get('/api/admin/subscriptions', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM subscriptions ORDER BY updated_at DESC')
      .all() as Record<string, unknown>[];
    res.json({
      subscriptions: rows.map((s) => ({
        id: String(s.id),
        email: String(s.email),
        phone: String(s.phone),
        district: String(s.district),
        categories: JSON.parse(String(s.categories_json ?? '[]')),
        updatedAt: String(s.updated_at),
      })),
    });
  });

  app.get('/api/admin/sos-logs', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM sos_logs ORDER BY sort_ts DESC LIMIT 200')
      .all() as Record<string, unknown>[];
    res.json({
      sosLogs: rows.map((row) => ({
        id: String(row.id),
        userId: row.user_id ? String(row.user_id) : undefined,
        userEmail: row.user_email ? String(row.user_email) : undefined,
        regionCode: String(row.region_code),
        locationLabel: String(row.location_label),
        note: String(row.note),
        triggeredAt: String(row.triggered_at),
      })),
    });
  });

  app.get('/api/admin/audit-logs', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM audit_logs ORDER BY sort_ts DESC LIMIT 200')
      .all() as Record<string, unknown>[];
    res.json({
      auditLogs: rows.map((row) => ({
        id: String(row.id),
        actorEmail: String(row.actor_email),
        action: String(row.action),
        target: String(row.target),
        createdAt: String(row.created_at),
      })),
    });
  });

  // --- Real SQLite Facilities API ---
  app.get('/api/facilities', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM facilities ORDER BY type ASC, name ASC')
      .all() as Record<string, unknown>[];
    res.json({ facilities: rows.map(mapFacilityRow) });
  });

  app.post('/api/admin/facilities', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const parsed = createFacilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }
    const id = `fac-${Date.now()}-${crypto.randomInt(100, 999)}`;
    const base = DISTRICT_COORDS[parsed.data.district] ?? { x: 485, y: 295 };
    const mapX = Math.min(940, Math.max(60, base.x + crypto.randomInt(-40, 40)));
    const mapY = Math.min(540, Math.max(60, base.y + crypto.randomInt(-30, 30)));
    db.prepare(`
      INSERT INTO facilities (id, name, type, district, address, phone, hours, capacity_note, lat, lon, map_x, map_y, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.name,
      parsed.data.type,
      parsed.data.district,
      parsed.data.address,
      parsed.data.phone ?? '',
      parsed.data.hours ?? 'Open 24 hours',
      parsed.data.capacityNote ?? '',
      parsed.data.lat ?? null,
      parsed.data.lon ?? null,
      mapX,
      mapY,
      formatNowShort()
    );
    const created = mapFacilityRow(
      db.prepare('SELECT * FROM facilities WHERE id = ?').get(id) as Record<string, unknown>
    );
    recordAudit(req.auth!.email, 'Added Safety Facility', created.name);
    broadcastEvent('facility_updated', { id: created.id });
    res.status(201).json({ facility: created });
  });

  app.delete('/api/admin/facilities/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const row = db
      .prepare('SELECT id, name FROM facilities WHERE id = ? LIMIT 1')
      .get(req.params.id) as { id: string; name: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Facility not found.' });
      return;
    }
    db.prepare('DELETE FROM facilities WHERE id = ?').run(row.id);
    recordAudit(req.auth!.email, 'Deleted Safety Facility', row.name);
    broadcastEvent('facility_updated', { id: row.id });
    res.json({ ok: true });
  });

  // --- Live Public Data Proxy (Open-Meteo + OpenStreetMap, no API key required) ---
  const liveCache = new Map<string, { expires: number; data: unknown }>();
  const getCached = <T>(key: string): T | null => {
    const hit = liveCache.get(key);
    if (!hit || hit.expires < Date.now()) return null;
    return hit.data as T;
  };
  const setCached = (key: string, data: unknown, ttlMs = 5 * 60 * 1000) => {
    liveCache.set(key, { expires: Date.now() + ttlMs, data });
    if (liveCache.size > 100) {
      const oldest = liveCache.keys().next().value;
      if (oldest) liveCache.delete(oldest);
    }
  };

  const parseCoords = (latRaw: unknown, lonRaw: unknown): { lat: number; lon: number } | null => {
    const lat = Number(latRaw);
    const lon = Number(lonRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat, lon };
  };

  const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const describeWmoCode = (
    code: number,
    precip: number,
    wind: number
  ): { condition: string; riskLevel: 'Normal' | 'Advisory' | 'Critical'; riskMessage: string } => {
    if (code >= 95) {
      return {
        condition: 'Thunderstorm',
        riskLevel: 'Critical',
        riskMessage: 'Active thunderstorm conditions. Avoid open areas and downed wires.',
      };
    }
    if (code >= 65 || precip >= 10) {
      return {
        condition: 'Heavy Rain',
        riskLevel: 'Critical',
        riskMessage: 'Heavy precipitation detected. Watch for standing water and low underpass flooding.',
      };
    }
    if (wind >= 45) {
      return {
        condition: 'High Wind',
        riskLevel: 'Advisory',
        riskMessage: 'Strong winds reported. Watch for loose signage and falling branches.',
      };
    }
    if (code >= 71 && code <= 77) {
      return {
        condition: 'Snowfall',
        riskLevel: 'Advisory',
        riskMessage: 'Snow conditions may reduce road visibility and traction.',
      };
    }
    if (code >= 51 && code <= 64) {
      return {
        condition: 'Rain / Drizzle',
        riskLevel: 'Advisory',
        riskMessage: 'Wet road surfaces. Allow extra braking distance while driving.',
      };
    }
    if (code >= 45 && code <= 48) {
      return {
        condition: 'Fog / Low Visibility',
        riskLevel: 'Advisory',
        riskMessage: 'Fog detected. Use low-beam headlights and drive slowly.',
      };
    }
    if (code === 0) {
      return { condition: 'Clear Sky', riskLevel: 'Normal', riskMessage: 'No active weather hazards reported.' };
    }
    if (code >= 1 && code <= 3) {
      return { condition: 'Partly Cloudy', riskLevel: 'Normal', riskMessage: 'Conditions appear stable.' };
    }
    return { condition: 'Overcast', riskLevel: 'Normal', riskMessage: 'Conditions appear stable.' };
  };

  const fetchPlaceName = async (lat: number, lon: number): Promise<string> => {
    const key = `rev:${lat.toFixed(3)},${lon.toFixed(3)}`;
    const cached = getCached<string>(key);
    if (cached) return cached;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=en&lat=${encodeURIComponent(
        lat
      )}&lon=${encodeURIComponent(lon)}`;
      const r = await fetch(url, {
        headers: {
          'User-Agent': 'CivicShield/1.0 (public-safety-portal)',
          'Accept-Language': 'en',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
      const data = (await r.json()) as {
        address?: Record<string, string>;
        display_name?: string;
      };
      const addr = data.address ?? {};
      const short =
        [
          addr.suburb || addr.neighbourhood || addr.road,
          addr.city || addr.town || addr.village || addr.county,
          addr.country,
        ]
          .filter(Boolean)
          .join(', ') ||
        data.display_name?.split(',').slice(0, 3).join(', ') ||
        `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
      setCached(key, short, 15 * 60 * 1000);
      return short;
    } catch {
      return `${lat.toFixed(3)}, ${lon.toFixed(3)}`;
    }
  };

  app.get('/api/live/reverse', reportLimiter, async (req, res) => {
    const coords = parseCoords(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const placeName = await fetchPlaceName(coords.lat, coords.lon);
    res.json({ placeName });
  });

  app.get('/api/live/geocode', reportLimiter, async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 120) {
      res.status(400).json({ error: 'Enter at least 2 characters to search a city or area.' });
      return;
    }
    const key = `geo:${q.toLowerCase()}`;
    const cached = getCached<Array<{ name: string; lat: number; lon: number }>>(key);
    if (cached) {
      res.json({ places: cached });
      return;
    }
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
      const r = await fetch(url, {
        headers: { 'User-Agent': 'CivicShield/1.0 (public-safety-portal)' },
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) {
        res.status(502).json({ error: 'Location search service is temporarily unavailable.' });
        return;
      }
      const raw = (await r.json()) as Array<{ display_name: string; lat: string; lon: string }>;
      const places = raw.map((item) => ({
        name: item.display_name,
        lat: Number(item.lat),
        lon: Number(item.lon),
      }));
      setCached(key, places, 10 * 60 * 1000);
      res.json({ places });
    } catch {
      res.status(502).json({ error: 'Unable to reach location search right now.' });
    }
  });

  app.get('/api/live/weather', reportLimiter, async (req, res) => {
    const coords = parseCoords(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const key = `wx:${coords.lat.toFixed(2)},${coords.lon.toFixed(2)}`;
    const cached = getCached<Record<string, unknown>>(key);
    if (cached) {
      res.json({ weather: cached });
      return;
    }
    try {
      const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        coords.lat
      )}&longitude=${encodeURIComponent(
        coords.lon
      )}&current=temperature_2m,precipitation,wind_speed_10m,weather_code`;
      const [wxRes, placeName] = await Promise.all([
        fetch(wxUrl, { signal: AbortSignal.timeout(6000) }),
        fetchPlaceName(coords.lat, coords.lon),
      ]);
      if (!wxRes.ok) {
        res.status(502).json({ error: 'Weather service temporarily unavailable.' });
        return;
      }
      const wxJson = (await wxRes.json()) as {
        current?: {
          time?: string;
          temperature_2m?: number;
          precipitation?: number;
          wind_speed_10m?: number;
          weather_code?: number;
        };
      };
      const cur = wxJson.current ?? {};
      const temp = Number(cur.temperature_2m ?? 0);
      const precip = Number(cur.precipitation ?? 0);
      const wind = Number(cur.wind_speed_10m ?? 0);
      const code = Number(cur.weather_code ?? 0);
      const status = describeWmoCode(code, precip, wind);
      const weather = {
        lat: coords.lat,
        lon: coords.lon,
        placeName,
        temperatureC: temp,
        precipitationMm: precip,
        windKmh: wind,
        weatherCode: code,
        ...status,
        observedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setCached(key, weather, 5 * 60 * 1000);
      res.json({ weather });
    } catch {
      res.status(502).json({ error: 'Unable to fetch live weather right now.' });
    }
  });

  app.get('/api/live/facilities', reportLimiter, async (req, res) => {
    const coords = parseCoords(req.query.lat, req.query.lon);
    if (!coords) {
      res.status(400).json({ error: 'Valid latitude and longitude are required.' });
      return;
    }
    const key = `fac:${coords.lat.toFixed(2)},${coords.lon.toFixed(2)}`;
    const cached = getCached<{ facilities: unknown[]; placeName: string }>(key);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const query = `[out:json][timeout:8];(
        node["amenity"="hospital"](around:8000,${coords.lat},${coords.lon});
        way["amenity"="hospital"](around:8000,${coords.lat},${coords.lon});
        node["amenity"="police"](around:8000,${coords.lat},${coords.lon});
        way["amenity"="police"](around:8000,${coords.lat},${coords.lon});
        node["amenity"="fire_station"](around:8000,${coords.lat},${coords.lon});
        way["amenity"="fire_station"](around:8000,${coords.lat},${coords.lon});
        node["amenity"="shelter"](around:8000,${coords.lat},${coords.lon});
        node["social_facility"="shelter"](around:8000,${coords.lat},${coords.lon});
      );out center 40;`;
      const fetchOverpass = async (endpoint: string) =>
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'CivicShield/1.0 (public-safety-portal)',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(10000),
        });

      const placePromise = fetchPlaceName(coords.lat, coords.lon);
      let ovRes: globalThis.Response | null = null;
      for (const mirror of [
        'https://overpass-api.de/api/interpreter',
        'https://overpass.kumi.systems/api/interpreter',
      ]) {
        try {
          const attempt = await fetchOverpass(mirror);
          if (attempt.ok) {
            ovRes = attempt;
            break;
          }
        } catch {
          // Try next Overpass mirror
        }
      }
      const placeName = await placePromise;
      if (!ovRes || !ovRes.ok) {
        res.status(502).json({ error: 'Live map directory is temporarily unavailable.' });
        return;
      }
      const ovJson = (await ovRes.json()) as {
        elements?: Array<{
          id: number;
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };
      const rawItems = (ovJson.elements ?? [])
        .map((el) => {
          const elLat = el.lat ?? el.center?.lat;
          const elLon = el.lon ?? el.center?.lon;
          const tags = el.tags ?? {};
          const rawAmenity = tags.amenity || tags.social_facility || '';
          const type: 'police' | 'fire' | 'hospital' | 'shelter' | null =
            rawAmenity === 'hospital'
              ? 'hospital'
              : rawAmenity === 'police'
              ? 'police'
              : rawAmenity === 'fire_station'
              ? 'fire'
              : rawAmenity === 'shelter'
              ? 'shelter'
              : null;
          if (!type || typeof elLat !== 'number' || typeof elLon !== 'number') return null;
          const name = tags.name || tags['name:en'] || '';
          if (!name) return null;
          const dist = haversineKm(coords.lat, coords.lon, elLat, elLon);
          const addrParts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city'] || tags['addr:suburb']].filter(Boolean);
          const address = addrParts.length > 0 ? addrParts.join(' ') : `${elLat.toFixed(4)}, ${elLon.toFixed(4)}`;
          return {
            id: `osm-${el.type}-${el.id}`,
            name,
            type,
            district: tags['addr:suburb'] || tags['addr:city'] || placeName.split(',')[0] || 'Nearby',
            address,
            phone: tags.phone || tags['contact:phone'] || '',
            hours: tags.opening_hours || (type === 'shelter' ? 'Confirm availability' : 'Check hours'),
            capacityNote: tags.emergency === 'yes' ? 'Emergency services available (OpenStreetMap)' : 'Live OpenStreetMap record',
            lat: elLat,
            lon: elLon,
            distanceKm: Number(dist.toFixed(2)),
            source: 'osm' as const,
            x: 500,
            y: 300,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 28);

      // Project real GPS coordinates cleanly onto the 1000x600 SVG viewport around user coords
      const maxKm = Math.max(2, ...rawItems.map((i) => i.distanceKm));
      const scaleLon = Math.max(0.015, (maxKm / 111) / Math.max(0.2, Math.cos((coords.lat * Math.PI) / 180)));
      const scaleLat = Math.max(0.015, maxKm / 111);

      const projected = rawItems.map((item) => {
        const dx = ((item.lon - coords.lon) / scaleLon) * 360;
        const dy = -((item.lat - coords.lat) / scaleLat) * 210;
        return {
          ...item,
          x: Math.round(Math.min(930, Math.max(70, 500 + dx))),
          y: Math.round(Math.min(520, Math.max(70, 300 + dy))),
        };
      });

      const payload = { facilities: projected, placeName };
      setCached(key, payload, 10 * 60 * 1000);
      res.json(payload);
    } catch {
      res.status(502).json({ error: 'Unable to fetch nearby emergency stations right now.' });
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.get('/CivicShield-Team-Presentation.pptx', (_req, res) => {
    const pptxPath = path.resolve(process.cwd(), 'public/CivicShield-Team-Presentation.pptx');
    if (fs.existsSync(pptxPath)) {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      );
      res.download(pptxPath, 'CivicShield-Team-Presentation.pptx');
    } else {
      res.status(404).send('Presentation file not found.');
    }
  });

  if (NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          next();
          return;
        }
        const safeClient = transformed.code
          .replace(/await wsTransport\.connect\(handlers\);/g, 'return;')
          .replace(
            /ws\.send\(JSON\.stringify\(data\)\);/g,
            'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(safeClient);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicShield server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
