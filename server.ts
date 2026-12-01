import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type { PreviewBlock, TemplateConfig, TemplateField, UserRole, UserStatus } from './shared/types.ts';
import { getInputFields, resolveRowValues } from './shared/vn.ts';
import { buildCsvSample, buildExcelSample, parseUploadedBatchFile } from './server/batchEngine.ts';
import { db } from './server/db.ts';
import { fillDocxTemplate, scanDocxPlaceholders } from './server/docxEngine.ts';

// override: giá trị trong .env luôn thắng biến môi trường hệ thống (tránh nhầm DATABASE_URL của dự án khác).
dotenv.config({ quiet: true, override: true });

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const COOKIE_NAME = 'bmpl_session';
const DUMMY_HASH = bcrypt.hashSync('bmpl-dummy-timing-safe-hash', 10);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

interface AuthedUser {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}

interface AuthedRequest extends Request {
  me?: AuthedUser;
  sessionToken?: string;
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=604800',
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// Login rate limiter
const loginFails = new Map<string, { count: number; at: number }>();
setInterval(() => loginFails.clear(), 3600_000).unref();

function isRateLimited(key: string): boolean {
  const entry = loginFails.get(key);
  return Boolean(entry && entry.count >= 8 && Date.now() - entry.at < 15 * 60_000);
}

function recordFail(key: string): void {
  const entry = loginFails.get(key);
  const count = entry && Date.now() - entry.at < 15 * 60_000 ? entry.count + 1 : 1;
  loginFails.set(key, { count, at: Date.now() });
}

// Temporary scan cache for uploaded .docx before Admin confirms mapping
interface ScanCacheItem {
  userId: string;
  filename: string;
  buffer: Buffer;
  fields: TemplateField[];
  previewBlocks: PreviewBlock[];
  createdAt: number;
}
const SCAN_CACHE = new Map<string, ScanCacheItem>();
const SCAN_TTL_MS = 30 * 60 * 1000;

function cleanupScanCache(): void {
  const now = Date.now();
  for (const [k, v] of SCAN_CACHE.entries()) {
    if (now - v.createdAt > SCAN_TTL_MS) {
      SCAN_CACHE.delete(k);
    }
  }
  while (SCAN_CACHE.size > 20) {
    const firstKey = SCAN_CACHE.keys().next().value;
    if (firstKey) SCAN_CACHE.delete(firstKey);
  }
}

function decodeUploadFilename(rawName: string): string {
  try {
    return Buffer.from(rawName, 'latin1').toString('utf8');
  } catch {
    return rawName;
  }
}

function isZipMagic(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function sanitizeFields(rawFields: unknown): TemplateField[] {
  if (!Array.isArray(rawFields)) return [];
  const allowedTypes = new Set(['text', 'number', 'money', 'money_words', 'percent', 'date', 'tax_id', 'cccd']);
  const allowedTransforms = new Set(['none', 'upper', 'lower', 'title']);

  const fields: TemplateField[] = rawFields.map((item, idx) => {
    const f = (item || {}) as Record<string, unknown>;
    const type = allowedTypes.has(String(f.type)) ? (String(f.type) as TemplateField['type']) : 'text';
    const textTransform = allowedTransforms.has(String(f.textTransform))
      ? (String(f.textTransform) as TemplateField['textTransform'])
      : 'none';
    const seqNum = Number(f.seq);
    return {
      id: String(f.id || `f_${idx + 1}`).slice(0, 64),
      token: String(f.token || '').slice(0, 1600),
      key: String(f.key || `field_${idx + 1}`).slice(0, 100),
      label: String(f.label ?? '-').trim().slice(0, 120) || '-',
      type,
      required: Boolean(f.required),
      min: f.min !== null && f.min !== undefined && f.min !== '' && Number.isFinite(Number(f.min)) ? Number(f.min) : null,
      max: f.max !== null && f.max !== undefined && f.max !== '' && Number.isFinite(Number(f.max)) ? Number(f.max) : null,
      integerOnly: Boolean(f.integerOnly),
      textTransform,
      moneySuffix: Boolean(f.moneySuffix),
      linkedMoneyFieldId: f.linkedMoneyFieldId ? String(f.linkedMoneyFieldId).slice(0, 64) : null,
      example: String(f.example ?? '').slice(0, 200),
      sectionBreak: idx === 0 ? true : Boolean(f.sectionBreak),
      sectionTitle: String(f.sectionTitle ?? '').slice(0, 100),
      occurrences: Number(f.occurrences) > 0 ? Number(f.occurrences) : 1,
      seq: Number.isInteger(seqNum) && seqNum >= 0 && f.seq !== null && f.seq !== '' ? seqNum : undefined,
      context: f.context ? String(f.context).slice(0, 120) : undefined,
      sameAsId: f.sameAsId ? String(f.sameAsId).slice(0, 64) : null,
    };
  });

  // Chuẩn hóa liên kết "dùng chung dữ liệu": chỉ trỏ tới thuộc tính gốc có thật, không tự trỏ, không vòng lặp.
  const byId = new Map(fields.map((f) => [f.id, f] as const));
  const rootOf = (startId: string): string | null => {
    let cur = byId.get(startId);
    const seen = new Set<string>();
    while (cur && cur.sameAsId) {
      if (seen.has(cur.id)) return null;
      seen.add(cur.id);
      cur = byId.get(cur.sameAsId);
    }
    return cur ? cur.id : null;
  };
  const rootIds = new Map<string, string | null>();
  for (const f of fields) {
    rootIds.set(f.id, f.sameAsId ? rootOf(f.id) : f.id);
  }
  for (const f of fields) {
    if (!f.sameAsId) continue;
    const root = rootIds.get(f.id) ?? null;
    if (!root || root === f.id) {
      f.sameAsId = null;
    } else {
      f.sameAsId = root;
      f.label = byId.get(root)?.label ?? f.label;
    }
  }
  for (const f of fields) {
    if (f.linkedMoneyFieldId) {
      const root = rootIds.get(f.linkedMoneyFieldId);
      f.linkedMoneyFieldId = root ? root : null;
    }
  }
  return fields;
}

function safeDownloadName(name: string, ext: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'bieu_mau';
  return `${base}.${ext}`;
}

async function resolveBundleId(raw: unknown): Promise<string | null> {
  const id = typeof raw === 'string' ? raw.trim() : '';
  if (!id) return null;
  const { rows } = await db.query<{ id: string }>('select id from template_bundles where id = $1', [id]);
  return rows[0] ? id : null;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[COOKIE_NAME] || '';
  const token = bearer || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Chưa đăng nhập.' });
    return;
  }

  // CSRF check when authenticating via cookie only on state-changing requests
  if (!bearer && cookieToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const requestedWith = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    const originHost = origin ? (() => { try { return new URL(origin).host; } catch { return ''; } })() : '';
    if (requestedWith !== 'XMLHttpRequest' && (!originHost || originHost !== host)) {
      res.status(403).json({ error: 'Yêu cầu không hợp lệ (CSRF).' });
      return;
    }
  }

  const nowIso = new Date().toISOString();
  const { rows } = await db.query<{
    id: string;
    display_name: string;
    email: string;
    role: UserRole;
    status: UserStatus;
    expires_at: string;
  }>(
    `select u.id, u.display_name, u.email, u.role, u.status, s.expires_at
       from sessions s join users u on u.id = s.user_id
      where s.token_hash = $1`,
    [sha256(token)]
  );

  const row = rows[0];
  if (!row || new Date(row.expires_at).getTime() <= new Date(nowIso).getTime()) {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn.' });
    return;
  }
  if (row.status !== 'approved') {
    res.status(403).json({ error: 'Tài khoản đang chờ quản trị viên duyệt.' });
    return;
  }

  req.me = {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    role: row.role,
    status: row.status,
  };
  req.sessionToken = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.me || req.me.role !== 'admin') {
    res.status(403).json({ error: 'Chỉ quản trị viên mới có quyền thực hiện.' });
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  await db.init();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.get('/healthz', (_req, res) => {
    res.status(200).send('ok');
  });

  app.get('/api/system/info', async (_req, res) => {
    const { rows } = await db.query<{ cnt: number | string }>('select count(*) as cnt from users');
    const userCount = Number(rows[0]?.cnt ?? 0);
    res.json({
      needsBootstrap: userCount === 0,
      dbEngine: db.isPostgres ? 'postgresql' : 'sqlite',
    });
  });

  // ---- Authentication ----
  app.post('/api/auth/register', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const displayName = String(body.displayName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (displayName.length < 2 || displayName.length > 50) {
      res.status(400).json({ error: 'Tên hiển thị phải từ 2 đến 50 ký tự.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
      res.status(400).json({ error: 'Địa chỉ email không hợp lệ.' });
      return;
    }
    if (password.length < 6 || password.length > 200) {
      res.status(400).json({ error: 'Mật khẩu phải từ 6 ký tự trở lên.' });
      return;
    }

    const { rows: existing } = await db.query<{ id: string }>('select id from users where email = $1', [email]);
    if (existing.length > 0) {
      res.status(400).json({ error: 'Email này đã được đăng ký.' });
      return;
    }

    const { rows: countRows } = await db.query<{ cnt: number | string }>('select count(*) as cnt from users');
    const totalUsers = Number(countRows[0]?.cnt ?? 0);
    const adminEnvEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const isInitialAdmin = totalUsers === 0 || (adminEnvEmail.length > 0 && email === adminEnvEmail);

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    const role: UserRole = isInitialAdmin ? 'admin' : 'user';
    const status: UserStatus = isInitialAdmin ? 'approved' : 'pending';

    await db.query(
      'insert into users (id, display_name, email, password_hash, role, status) values ($1, $2, $3, $4, $5, $6)',
      [userId, displayName, email, passwordHash, role, status]
    );

    if (isInitialAdmin) {
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
      await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [
        sha256(token),
        userId,
        expiresAt,
      ]);
      setSessionCookie(req, res, token);
      res.json({
        approved: true,
        autoSignedIn: true,
        token,
        user: { id: userId, displayName, email, role },
      });
      return;
    }

    res.json({
      approved: false,
      autoSignedIn: false,
      message: 'Đăng ký thành công. Tài khoản của bạn đã được gửi tới Quản trị viên để duyệt kích hoạt.',
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rateKey = `${req.ip}|${email}`;

    if (isRateLimited(rateKey)) {
      res.status(429).json({ error: 'Bạn đã nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' });
      return;
    }

    const { rows } = await db.query<{
      id: string;
      display_name: string;
      email: string;
      password_hash: string;
      role: UserRole;
      status: UserStatus;
    }>('select id, display_name, email, password_hash, role, status from users where email = $1', [email]);

    const user = rows[0];
    const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !valid) {
      recordFail(rateKey);
      res.status(401).json({ error: 'Email hoặc mật khẩu chưa chính xác.' });
      return;
    }

    if (user.status !== 'approved') {
      res.status(403).json({ error: 'Tài khoản đang chờ Quản trị viên duyệt kích hoạt.' });
      return;
    }

    loginFails.delete(rateKey);
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 86400_000).toISOString();
    await db.query('delete from sessions where user_id = $1 and expires_at <= $2', [user.id, new Date().toISOString()]);
    await db.query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [
      sha256(token),
      user.id,
      expiresAt,
    ]);

    setSessionCookie(req, res, token);
    res.json({
      token,
      user: {
        id: user.id,
        displayName: user.display_name,
        email: user.email,
        role: user.role,
      },
    });
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    if (req.sessionToken) {
      await db.query('delete from sessions where token_hash = $1', [sha256(req.sessionToken)]);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      user: {
        id: req.me!.id,
        displayName: req.me!.displayName,
        email: req.me!.email,
        role: req.me!.role,
      },
    });
  });

  // ---- Admin: User Management ----
  app.get('/api/admin/users', requireAuth, requireAdmin, async (_req, res) => {
    const { rows } = await db.query<{
      id: string;
      display_name: string;
      email: string;
      role: UserRole;
      status: UserStatus;
      created_at: string;
    }>('select id, display_name, email, role, status, created_at from users order by created_at desc');

    res.json(
      rows.map((u) => ({
        id: u.id,
        displayName: u.display_name,
        email: u.email,
        role: u.role,
        status: u.status,
        createdAt: u.created_at,
      }))
    );
  });

  app.post('/api/admin/users/:id/approve', requireAuth, requireAdmin, async (req, res) => {
    await db.query("update users set status = 'approved' where id = $1", [req.params.id]);
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/role', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const role = String(((req.body || {}) as Record<string, unknown>).role || '');
    if (role !== 'admin' && role !== 'user') {
      res.status(400).json({ error: 'Vai trò không hợp lệ.' });
      return;
    }

    const { rows } = await db.query<{ id: string; role: UserRole; status: UserStatus }>(
      'select id, role, status from users where id = $1',
      [req.params.id]
    );
    const target = rows[0];
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }

    if (role === 'admin') {
      if (target.status !== 'approved') {
        res.status(400).json({ error: 'Hãy duyệt tài khoản trước khi cấp quyền Quản trị.' });
        return;
      }
      await db.query("update users set role = 'admin' where id = $1", [target.id]);
    } else {
      if (target.id === req.me!.id) {
        res.status(400).json({ error: 'Bạn không thể tự gỡ quyền Quản trị của chính mình.' });
        return;
      }
      const { rows: adminRows } = await db.query<{ cnt: number | string }>(
        "select count(*) as cnt from users where role = 'admin'"
      );
      if (Number(adminRows[0]?.cnt ?? 0) <= 1 && target.role === 'admin') {
        res.status(400).json({ error: 'Hệ thống phải có ít nhất một Quản trị viên.' });
        return;
      }
      await db.query("update users set role = 'user' where id = $1", [target.id]);
    }

    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/reset-password', requireAuth, requireAdmin, async (req, res) => {
    const newPassword = String(((req.body || {}) as Record<string, unknown>).newPassword || '');
    if (newPassword.length < 6 || newPassword.length > 200) {
      res.status(400).json({ error: 'Mật khẩu mới phải từ 6 ký tự trở lên.' });
      return;
    }

    const { rows } = await db.query<{ id: string }>('select id from users where id = $1', [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await db.query('update users set password_hash = $1 where id = $2', [hash, req.params.id]);
    await db.query('delete from sessions where user_id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    if (req.params.id === req.me!.id) {
      res.status(400).json({ error: 'Không thể tự xóa tài khoản của chính mình.' });
      return;
    }
    const { rows } = await db.query<{ role: UserRole }>('select role from users where id = $1', [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      return;
    }
    if (rows[0].role === 'admin') {
      const { rows: adminRows } = await db.query<{ cnt: number | string }>(
        "select count(*) as cnt from users where role = 'admin'"
      );
      if (Number(adminRows[0]?.cnt ?? 0) <= 1) {
        res.status(400).json({ error: 'Không thể xóa Quản trị viên duy nhất.' });
        return;
      }
    }
    await db.query('delete from users where id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  // ---- Admin: Templates & Compiler ----
  app.get('/api/admin/templates', requireAuth, requireAdmin, async (_req, res) => {
    const { rows } = await db.query<{
      id: string;
      name: string;
      description: string;
      filename: string;
      config_json: string;
      active: boolean | number;
      created_at: string;
      updated_at: string;
      run_count: number | string;
      bundle_id: string | null;
      bundle_name: string | null;
    }>(`
      select t.id, t.name, t.description, t.filename, t.config_json, t.active, t.created_at, t.updated_at,
             t.bundle_id, b.name as bundle_name,
             coalesce((select sum(r.row_count) from template_runs r where r.template_id = t.id), 0) as run_count
        from templates t
        left join template_bundles b on b.id = t.bundle_id
       order by t.updated_at desc
    `);

    res.json(
      rows.map((t) => {
        let fieldCount = 0;
        try {
          const cfg = JSON.parse(t.config_json) as TemplateConfig;
          fieldCount = getInputFields(cfg.fields ?? []).length;
        } catch {
          fieldCount = 0;
        }
        return {
          id: t.id,
          name: t.name,
          description: t.description,
          filename: t.filename,
          active: Boolean(t.active),
          fieldCount,
          runCount: Number(t.run_count || 0),
          createdAt: t.created_at,
          updatedAt: t.updated_at,
          bundleId: t.bundle_id ?? null,
          bundleName: t.bundle_name ?? null,
        };
      })
    );
  });

  app.post('/api/admin/templates/scan', requireAuth, requireAdmin, upload.single('file'), async (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp Word (.docx).' });
      return;
    }
    const filename = decodeUploadFilename(req.file.originalname);
    if (!filename.toLowerCase().endsWith('.docx') || !isZipMagic(req.file.buffer)) {
      res.status(400).json({ error: 'Chỉ chấp nhận tệp Word định dạng .docx hợp lệ.' });
      return;
    }

    try {
      const { fields, previewBlocks } = await scanDocxPlaceholders(req.file.buffer);
      if (fields.length === 0) {
        res.status(400).json({
          error: 'Không tìm thấy thẻ đánh dấu nào dạng {thuộc_tính} hoặc [thuộc_tính] trong tệp Word này.',
        });
        return;
      }

      cleanupScanCache();
      const scanId = crypto.randomUUID();
      SCAN_CACHE.set(scanId, {
        userId: req.me!.id,
        filename,
        buffer: req.file.buffer,
        fields,
        previewBlocks,
        createdAt: Date.now(),
      });

      res.json({
        scanId,
        filename,
        fields,
        previewBlocks,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc cấu trúc tệp .docx.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/admin/templates', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const scanId = String(body.scanId || '');
    const cached = SCAN_CACHE.get(scanId);
    if (!cached || cached.userId !== req.me!.id || Date.now() - cached.createdAt > SCAN_TTL_MS) {
      res.status(410).json({ error: 'Phiên quét biểu mẫu đã hết hạn. Vui lòng tải lại tệp .docx.' });
      return;
    }

    const name = String(body.name || '').trim().slice(0, 140);
    if (!name) {
      res.status(400).json({ error: 'Vui lòng nhập tên biểu mẫu.' });
      return;
    }
    const description = String(body.description || '').trim().slice(0, 400);
    const active = body.active !== false;
    const fields = sanitizeFields(body.fields);
    if (fields.length === 0) {
      res.status(400).json({ error: 'Danh sách thuộc tính không được rỗng.' });
      return;
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const config: TemplateConfig = {
      fields,
      previewBlocks: cached.previewBlocks,
    };

    const bundleId = await resolveBundleId(body.bundleId);

    await db.query(
      `insert into templates (id, name, description, filename, file_blob, config_json, active, created_at, updated_at, bundle_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, name, description, cached.filename, cached.buffer, JSON.stringify(config), active, nowIso, nowIso, bundleId]
    );

    SCAN_CACHE.delete(scanId);
    res.status(201).json({ id, name });
  });

  app.post('/api/admin/templates/test-scan', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const scanId = String(body.scanId || '');
    const cached = SCAN_CACHE.get(scanId);
    if (!cached || cached.userId !== req.me!.id) {
      res.status(410).json({ error: 'Phiên quét biểu mẫu đã hết hạn.' });
      return;
    }
    const fields = sanitizeFields(body.fields);
    const values = (body.values || {}) as Record<string, string>;
    const outBuf = await fillDocxTemplate(cached.buffer, fields, values);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(cached.filename.replace(/\.docx$/i, '') + '_thu', 'docx')}"`);
    res.send(outBuf);
  });

  app.get('/api/admin/templates/:id', requireAuth, requireAdmin, async (req, res) => {
    const { rows } = await db.query<{
      id: string;
      name: string;
      description: string;
      filename: string;
      config_json: string;
      active: boolean | number;
      created_at: string;
      updated_at: string;
      bundle_id: string | null;
      bundle_name: string | null;
    }>('select t.id, t.name, t.description, t.filename, t.config_json, t.active, t.created_at, t.updated_at, t.bundle_id, b.name as bundle_name from templates t left join template_bundles b on b.id = t.bundle_id where t.id = $1', [
      req.params.id,
    ]);
    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }
    const config = JSON.parse(row.config_json) as TemplateConfig;
    res.json({
      id: row.id,
      name: row.name,
      description: row.description,
      filename: row.filename,
      active: Boolean(row.active),
      fieldCount: getInputFields(config.fields ?? []).length,
      runCount: 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      bundleId: row.bundle_id ?? null,
      bundleName: row.bundle_name ?? null,
      config,
    });
  });

  app.put('/api/admin/templates/:id', requireAuth, requireAdmin, async (req, res) => {
    const { rows } = await db.query<{ id: string; config_json: string }>('select id, config_json from templates where id = $1', [
      req.params.id,
    ]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }
    const existingCfg = JSON.parse(rows[0].config_json) as TemplateConfig;
    const body = (req.body || {}) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];

    if (typeof body.name === 'string' && body.name.trim()) {
      params.push(body.name.trim().slice(0, 140));
      updates.push(`name = $${params.length}`);
    }
    if (typeof body.description === 'string') {
      params.push(body.description.trim().slice(0, 400));
      updates.push(`description = $${params.length}`);
    }
    if (typeof body.active === 'boolean') {
      params.push(body.active);
      updates.push(`active = $${params.length}`);
    }
    if ('bundleId' in body) {
      params.push(await resolveBundleId(body.bundleId));
      updates.push(`bundle_id = $${params.length}`);
    }
    if (Array.isArray(body.fields)) {
      const nextCfg: TemplateConfig = {
        fields: sanitizeFields(body.fields),
        previewBlocks: existingCfg.previewBlocks || [],
      };
      params.push(JSON.stringify(nextCfg));
      updates.push(`config_json = $${params.length}`);
    }

    if (updates.length > 0) {
      params.push(new Date().toISOString());
      updates.push(`updated_at = $${params.length}`);
      params.push(req.params.id);
      await db.query(`update templates set ${updates.join(', ')} where id = $${params.length}`, params);
    }

    res.json({ ok: true });
  });

  app.delete('/api/admin/templates/:id', requireAuth, requireAdmin, async (req, res) => {
    await db.query('delete from templates where id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  // ---- Bộ hồ sơ (bundles) ----
  app.get('/api/bundles', requireAuth, async (req: AuthedRequest, res) => {
    const isAdmin = req.me!.role === 'admin';
    const { rows } = await db.query<{
      id: string;
      name: string;
      description: string;
      created_at: string;
      template_count: number | string;
    }>(
      `select b.id, b.name, b.description, b.created_at,
              (select count(*) from templates t where t.bundle_id = b.id${isAdmin ? '' : ' and t.active = $1'}) as template_count
         from template_bundles b
        order by b.name`,
      isAdmin ? [] : [true]
    );
    res.json(
      rows.map((b) => ({
        id: b.id,
        name: b.name,
        description: b.description,
        templateCount: Number(b.template_count || 0),
        createdAt: b.created_at,
      }))
    );
  });

  app.post('/api/admin/bundles', requireAuth, requireAdmin, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim().slice(0, 140);
    if (!name) {
      res.status(400).json({ error: 'Vui lòng nhập tên bộ hồ sơ.' });
      return;
    }
    const description = String(body.description || '').trim().slice(0, 400);
    const id = crypto.randomUUID();
    await db.query('insert into template_bundles (id, name, description, created_at) values ($1, $2, $3, $4)', [
      id,
      name,
      description,
      new Date().toISOString(),
    ]);
    res.status(201).json({ id, name });
  });

  app.put('/api/admin/bundles/:id', requireAuth, requireAdmin, async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];
    if (typeof body.name === 'string' && body.name.trim()) {
      params.push(body.name.trim().slice(0, 140));
      updates.push(`name = $${params.length}`);
    }
    if (typeof body.description === 'string') {
      params.push(body.description.trim().slice(0, 400));
      updates.push(`description = $${params.length}`);
    }
    if (updates.length === 0) {
      res.status(400).json({ error: 'Không có thông tin cần cập nhật.' });
      return;
    }
    params.push(req.params.id);
    await db.query(`update template_bundles set ${updates.join(', ')} where id = $${params.length}`, params);
    res.json({ ok: true });
  });

  app.delete('/api/admin/bundles/:id', requireAuth, requireAdmin, async (req, res) => {
    // Biểu mẫu trong bộ không bị xóa, chỉ chuyển về dạng riêng.
    await db.query('update templates set bundle_id = null where bundle_id = $1', [req.params.id]);
    await db.query('delete from template_bundles where id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  // ---- Shared / User: Templates & Document Export ----
  app.get('/api/templates', requireAuth, async (_req, res) => {
    const { rows } = await db.query<{
      id: string;
      name: string;
      description: string;
      filename: string;
      config_json: string;
      active: boolean | number;
      created_at: string;
      updated_at: string;
      run_count: number | string;
      bundle_id: string | null;
      bundle_name: string | null;
    }>(`
      select t.id, t.name, t.description, t.filename, t.config_json, t.active, t.created_at, t.updated_at,
             t.bundle_id, b.name as bundle_name,
             coalesce((select sum(r.row_count) from template_runs r where r.template_id = t.id), 0) as run_count
        from templates t
        left join template_bundles b on b.id = t.bundle_id
       where t.active = $1
       order by t.updated_at desc
    `, [true]);

    res.json(
      rows.map((t) => {
        let fieldCount = 0;
        try {
          const cfg = JSON.parse(t.config_json) as TemplateConfig;
          fieldCount = getInputFields(cfg.fields ?? []).length;
        } catch {
          fieldCount = 0;
        }
        return {
          id: t.id,
          name: t.name,
          description: t.description,
          filename: t.filename,
          active: Boolean(t.active),
          fieldCount,
          runCount: Number(t.run_count || 0),
          createdAt: t.created_at,
          updatedAt: t.updated_at,
          bundleId: t.bundle_id ?? null,
          bundleName: t.bundle_name ?? null,
        };
      })
    );
  });

  app.get('/api/templates/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { rows } = await db.query<{
      id: string;
      name: string;
      description: string;
      filename: string;
      config_json: string;
      active: boolean | number;
      created_at: string;
      updated_at: string;
      bundle_id: string | null;
      bundle_name: string | null;
    }>('select t.id, t.name, t.description, t.filename, t.config_json, t.active, t.created_at, t.updated_at, t.bundle_id, b.name as bundle_name from templates t left join template_bundles b on b.id = t.bundle_id where t.id = $1', [
      req.params.id,
    ]);
    const row = rows[0];
    if (!row || (!Boolean(row.active) && req.me!.role !== 'admin')) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }
    const config = JSON.parse(row.config_json) as TemplateConfig;
    res.json({
      id: row.id,
      name: row.name,
      description: row.description,
      filename: row.filename,
      active: Boolean(row.active),
      fieldCount: getInputFields(config.fields ?? []).length,
      runCount: 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      bundleId: row.bundle_id ?? null,
      bundleName: row.bundle_name ?? null,
      config,
    });
  });

  app.get('/api/templates/:id/sample-excel', requireAuth, async (req: AuthedRequest, res) => {
    const { rows } = await db.query<{ name: string; config_json: string; active: boolean | number }>(
      'select name, config_json, active from templates where id = $1',
      [req.params.id]
    );
    const row = rows[0];
    if (!row || (!Boolean(row.active) && req.me!.role !== 'admin')) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }
    const config = JSON.parse(row.config_json) as TemplateConfig;
    const buf = await buildExcelSample(row.name, config.fields);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName('Mau_' + row.name, 'xlsx')}"`);
    res.send(buf);
  });

  app.get('/api/templates/:id/sample-csv', requireAuth, async (req: AuthedRequest, res) => {
    const { rows } = await db.query<{ name: string; config_json: string; active: boolean | number }>(
      'select name, config_json, active from templates where id = $1',
      [req.params.id]
    );
    const row = rows[0];
    if (!row || (!Boolean(row.active) && req.me!.role !== 'admin')) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }
    const config = JSON.parse(row.config_json) as TemplateConfig;
    const buf = buildCsvSample(config.fields);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName('Mau_' + row.name, 'csv')}"`);
    res.send(buf);
  });

  app.post('/api/templates/:id/parse-batch', requireAuth, upload.single('file'), async (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Vui lòng chọn tệp Excel (.xlsx) hoặc CSV (.csv).' });
      return;
    }
    const filename = decodeUploadFilename(req.file.originalname);
    try {
      const parsed = await parseUploadedBatchFile(req.file.buffer, filename);
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể đọc tệp dữ liệu.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/templates/:id/export', requireAuth, async (req: AuthedRequest, res) => {
    const { rows: tRows } = await db.query<{
      id: string;
      name: string;
      filename: string;
      file_blob: Buffer | Uint8Array;
      config_json: string;
      active: boolean | number;
    }>('select id, name, filename, file_blob, config_json, active from templates where id = $1', [req.params.id]);

    const tpl = tRows[0];
    if (!tpl || (!Boolean(tpl.active) && req.me!.role !== 'admin')) {
      res.status(404).json({ error: 'Không tìm thấy biểu mẫu.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const inputRows = Array.isArray(body.rows) ? (body.rows as Record<string, string>[]) : [];
    if (inputRows.length === 0 || inputRows.length > 100) {
      res.status(400).json({ error: 'Số lượng hồ sơ xuất phải từ 1 đến 100 dòng.' });
      return;
    }

    const config = JSON.parse(tpl.config_json) as TemplateConfig;
    const fileBuf = Buffer.from(tpl.file_blob);

    // Validate all rows first
    for (let i = 0; i < inputRows.length; i++) {
      const { errors } = resolveRowValues(config.fields, inputRows[i] || {});
      const errMsgs = Object.values(errors);
      if (errMsgs.length > 0) {
        res.status(422).json({
          error: `Dòng ${i + 1}: ${errMsgs[0]}`,
        });
        return;
      }
    }

    if (inputRows.length === 1) {
      const outBuf = await fillDocxTemplate(fileBuf, config.fields, inputRows[0] || {});
      await db.query(
        'insert into template_runs (template_id, template_name, user_id, user_name, row_count, format) values ($1, $2, $3, $4, $5, $6)',
        [tpl.id, tpl.name, req.me!.id, req.me!.displayName, 1, 'docx']
      );
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(tpl.name, 'docx')}"`);
      res.send(outBuf);
      return;
    }

    const zip = new JSZip();
    for (let i = 0; i < inputRows.length; i++) {
      const docBuf = await fillDocxTemplate(fileBuf, config.fields, inputRows[i] || {});
      const base = safeDownloadName(tpl.name, 'docx').replace(/\.docx$/, '');
      zip.file(`${String(i + 1).padStart(2, '0')}_${base}.docx`, docBuf);
    }

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    await db.query(
      'insert into template_runs (template_id, template_name, user_id, user_name, row_count, format) values ($1, $2, $3, $4, $5, $6)',
      [tpl.id, tpl.name, req.me!.id, req.me!.displayName, inputRows.length, 'zip']
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName(tpl.name + '_hang_loat', 'zip')}"`);
    res.send(zipBuf);
  });

  app.get('/api/runs', requireAuth, async (req: AuthedRequest, res) => {
    const isAdmin = req.me!.role === 'admin';
    const { rows } = isAdmin
      ? await db.query<{
          id: number;
          template_id: string | null;
          template_name: string;
          user_name: string;
          row_count: number;
          format: string;
          created_at: string;
        }>('select id, template_id, template_name, user_name, row_count, format, created_at from template_runs order by id desc limit 50')
      : await db.query<{
          id: number;
          template_id: string | null;
          template_name: string;
          user_name: string;
          row_count: number;
          format: string;
          created_at: string;
        }>(
          'select id, template_id, template_name, user_name, row_count, format, created_at from template_runs where user_id = $1 order by id desc limit 50',
          [req.me!.id]
        );

    res.json(
      rows.map((r) => ({
        id: Number(r.id),
        templateId: r.template_id,
        templateName: r.template_name,
        userName: r.user_name,
        rowCount: Number(r.row_count),
        format: r.format,
        createdAt: r.created_at,
      }))
    );
  });

  // Error middleware
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { code?: string; message?: string };
    if (e?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Tệp tải lên vượt quá giới hạn 15 MB.' });
      return;
    }
    console.error('[Server Error]', err);
    res.status(500).json({ error: 'Lỗi máy chủ, vui lòng thử lại.' });
  });

  // Vite dev middleware or static dist serving
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/.*/, (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/healthz') {
        next();
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('App build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Biểu Mẫu Pháp Lý running at http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
