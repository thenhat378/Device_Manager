import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Express, Request, Response, NextFunction } from 'express';
import type { User, UserRole } from '../types.ts';
import {
  normalizeLoginName,
  formatRegistrationName,
  validateRegistrationName,
  validatePasswordStrength
} from '../utils/authUtils.ts';

interface StoredAuthAccount {
  id: string;
  username: string;      // Chính tên đăng ký dùng để đăng nhập
  normalizedKey: string; // normalizeLoginName(username)
  name: string;
  role: UserRole;
  department: string;
  avatar: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface PersistedAuthStore {
  version: number;
  adminClaimed: boolean;
  accounts: StoredAuthAccount[];
}

interface SessionTokenPayload {
  sub: string;
  role: UserRole;
  jti: string;
  iat: number;
  exp: number;
}

export interface AuthenticatedRequest extends Request {
  authUser?: User;
  authTokenJti?: string;
}

const STORE_FILE_PATH = path.join(os.tmpdir(), 'due-equipment-auth-accounts-v1.json');
const SESSION_KEY_FILE_PATH = path.join(os.tmpdir(), 'due-equipment-session-key-v1.bin');
const SESSION_COOKIE_NAME = 'due_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_AUTH_ATTEMPTS_PER_WINDOW = 20;

// Session signing key: read from process.env, or fall back to a server-private 0600 key so dev restarts keep sessions valid
function loadOrCreateSessionSecret(): Buffer {
  if (process.env.AUTH_SESSION_SECRET) {
    return crypto.createHash('sha256').update(process.env.AUTH_SESSION_SECRET).digest();
  }
  try {
    if (fs.existsSync(SESSION_KEY_FILE_PATH)) {
      const existing = fs.readFileSync(SESSION_KEY_FILE_PATH);
      if (existing.length === 32) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(SESSION_KEY_FILE_PATH, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32);
  }
}

const SESSION_SECRET: Buffer = loadOrCreateSessionSecret();

export function parseSessionCookieFromHeader(cookieHeader?: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const segments = cookieHeader.split(';');
  for (const segment of segments) {
    const eqIdx = segment.indexOf('=');
    if (eqIdx === -1) continue;
    const key = segment.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = segment.slice(eqIdx + 1).trim();
      return val || null;
    }
  }
  return null;
}

function setSessionCookie(res: Response, token: string) {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res: Response) {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function isSameOriginMutationAllowed(req: Request): boolean {
  const customHeader = String(req.headers['x-requested-with'] || '').trim();
  if (customHeader) return true;

  const origin = String(req.headers.origin || '').trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!origin || !forwardedHost) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === forwardedHost;
  } catch {
    return false;
  }
}

export function hashPasswordScrypt(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64);
  return { salt, hash: derived.toString('hex') };
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHashHex: string): boolean {
  if (!password || !salt || !expectedHashHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a).digest();
  const bufB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildAvatarUrl(displayName: string): string {
  const encoded = encodeURIComponent((displayName || 'DUE').trim());
  return `https://ui-avatars.com/api/?name=${encoded}&background=0F4C81&color=fff&bold=true`;
}

function toPublicUser(account: StoredAuthAccount): User {
  return {
    id: account.id,
    username: account.username,
    name: account.name,
    email: account.username,
    role: account.role,
    department: account.department,
    avatar: account.avatar || buildAvatarUrl(account.name)
  };
}

export function signSessionToken(user: Pick<User, 'id' | 'role'>, secret: Buffer = SESSION_SECRET): string {
  const now = Date.now();
  const payload: SessionTokenPayload = {
    sub: user.id,
    role: user.role,
    jti: crypto.randomBytes(16).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(
  token: string,
  secret: Buffer = SESSION_SECRET
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigBufA = Buffer.from(providedSig, 'utf8');
  const sigBufB = Buffer.from(expectedSig, 'utf8');
  if (sigBufA.length !== sigBufB.length || !crypto.timingSafeEqual(sigBufA, sigBufB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function createAuthService() {
  let store: PersistedAuthStore = loadStoreFromDisk();
  const revokedJtis = new Map<string, number>();
  const attemptTracker = new Map<string, { count: number; resetAt: number }>();

  function loadStoreFromDisk(): PersistedAuthStore {
    try {
      if (fs.existsSync(STORE_FILE_PATH)) {
        const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
        const parsed = JSON.parse(raw) as PersistedAuthStore;
        if (parsed && Array.isArray(parsed.accounts)) {
          return {
            version: parsed.version || 1,
            adminClaimed: Boolean(parsed.adminClaimed || parsed.accounts.some(a => a.role === 'admin')),
            accounts: parsed.accounts
          };
        }
      }
    } catch (err) {
      console.warn('[Auth] Could not load persisted auth store, initializing clean store:', err);
    }
    return {
      version: 1,
      adminClaimed: false,
      accounts: []
    };
  }

  function saveStoreToDisk() {
    try {
      const tmpPath = `${STORE_FILE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, STORE_FILE_PATH);
    } catch (err) {
      console.error('[Auth] Failed to persist auth store:', err);
    }
  }

  function getEnvAdminConfig(): { username: string; password: string } | null {
    const envPassword = (process.env.ADMIN_PASSWORD || '').trim();
    if (!envPassword) return null;
    const envUsername = formatRegistrationName(process.env.ADMIN_USERNAME || 'Quản trị viên') || 'Quản trị viên';
    return { username: envUsername, password: envPassword };
  }

  function isAdminConfigured(): boolean {
    if (getEnvAdminConfig()) return true;
    return store.adminClaimed || store.accounts.some(a => a.role === 'admin');
  }

  function getEnvAdminUser(): User {
    const cfg = getEnvAdminConfig();
    const displayName = cfg?.username || 'Quản trị viên';
    return {
      id: 'usr-env-admin',
      username: displayName,
      name: displayName,
      email: displayName,
      role: 'admin',
      department: 'Phòng Cơ sở vật chất',
      avatar: buildAvatarUrl(displayName)
    };
  }

  function findAccountById(id: string): User | null {
    if (id === 'usr-env-admin' && getEnvAdminConfig()) {
      return getEnvAdminUser();
    }
    const acc = store.accounts.find(a => a.id === id);
    return acc ? toPublicUser(acc) : null;
  }

  function findStoredAccountByLoginName(loginInput: string): StoredAuthAccount | undefined {
    const normalized = normalizeLoginName(loginInput);
    if (!normalized) return undefined;
    return store.accounts.find(
      a => a.normalizedKey === normalized || normalizeLoginName(a.name) === normalized
    );
  }

  function checkRateLimit(req: Request, res: Response): boolean {
    const now = Date.now();
    for (const [k, v] of attemptTracker.entries()) {
      if (v.resetAt <= now) attemptTracker.delete(k);
    }
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const entry = attemptTracker.get(clientIp);
    if (entry && entry.count >= MAX_AUTH_ATTEMPTS_PER_WINDOW && entry.resetAt > now) {
      res.status(429).json({
        error: 'Bạn đã thực hiện quá nhiều lần thử đăng nhập. Vui lòng chờ vài phút rồi thử lại.'
      });
      return false;
    }
    return true;
  }

  function recordFailedAttempt(req: Request) {
    const now = Date.now();
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const entry = attemptTracker.get(clientIp);
    if (!entry || entry.resetAt <= now) {
      attemptTracker.set(clientIp, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }

  function clearFailedAttempts(req: Request) {
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    attemptTracker.delete(clientIp);
  }

  function pruneRevokedTokens() {
    const now = Date.now();
    for (const [jti, exp] of revokedJtis.entries()) {
      if (exp <= now) revokedJtis.delete(jti);
    }
  }

  function extractRequestToken(req: Request): { token: string | null; viaCookie: boolean } {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return { token: bearer, viaCookie: false };
    }
    const cookieToken = parseSessionCookieFromHeader(req.headers.cookie);
    if (cookieToken) {
      return { token: cookieToken, viaCookie: true };
    }
    return { token: null, viaCookie: false };
  }

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    pruneRevokedTokens();
    const { token, viaCookie } = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' });
    }
    const method = req.method.toUpperCase();
    if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !isSameOriginMutationAllowed(req)) {
      return res.status(403).json({ error: 'Yêu cầu không hợp lệ (Origin mismatch).' });
    }
    const payload = verifySessionToken(token);
    if (!payload || revokedJtis.has(payload.jti)) {
      return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
    }
    const user = findAccountById(payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'Tài khoản không còn tồn tại trong hệ thống.' });
    }
    req.authUser = user;
    req.authTokenJti = payload.jti;
    return next();
  }

  function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    return requireAuth(req, res, () => {
      if (req.authUser?.role !== 'admin') {
        return res.status(403).json({ error: 'Chỉ Quản trị viên mới có quyền thực hiện thao tác này.' });
      }
      return next();
    });
  }

  function registerRoutes(app: Express) {
    // Public auth bootstrap status (never cached, never leaks usernames or secrets)
    app.get('/api/auth/status', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const envAdmin = getEnvAdminConfig();
      res.json({
        adminConfigured: isAdminConfigured(),
        usingEnvAdmin: Boolean(envAdmin),
        totalAccounts: store.accounts.length + (envAdmin ? 1 : 0)
      });
    });

    // Silent session restoration on page refresh (reads HttpOnly Partitioned session cookie)
    app.get('/api/auth/session', (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      pruneRevokedTokens();
      const { token } = extractRequestToken(req);
      if (!token) {
        return res.json({ authenticated: false, user: null });
      }
      const payload = verifySessionToken(token);
      if (!payload || revokedJtis.has(payload.jti)) {
        clearSessionCookie(res);
        return res.json({ authenticated: false, user: null });
      }
      const user = findAccountById(payload.sub);
      if (!user) {
        clearSessionCookie(res);
        return res.json({ authenticated: false, user: null });
      }
      return res.json({ authenticated: true, user, token });
    });

    // One-time first-run Admin setup (locks itself permanently once claimed or when ADMIN_PASSWORD is set)
    app.post('/api/auth/bootstrap-admin', (req, res) => {
      if (!checkRateLimit(req, res)) return;

      if (isAdminConfigured()) {
        return res.status(409).json({
          error: 'Tài khoản Quản trị viên đã được khởi tạo trước đó. Vui lòng sử dụng mục Đăng Nhập.'
        });
      }

      const { username, password, department } = req.body || {};
      const nameCheck = validateRegistrationName(username);
      if (!nameCheck.valid) {
        return res.status(400).json({ error: nameCheck.error });
      }

      const pwdCheck = validatePasswordStrength(String(password || ''));
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error });
      }

      const normalizedKey = normalizeLoginName(nameCheck.cleaned);
      if (store.accounts.some(a => a.normalizedKey === normalizedKey)) {
        return res.status(409).json({ error: `Tên đăng ký "${nameCheck.cleaned}" đã tồn tại.` });
      }

      const { salt, hash } = hashPasswordScrypt(String(password));
      const nowIso = new Date().toISOString();
      const dept = formatRegistrationName(department || 'Phòng Cơ sở vật chất') || 'Phòng Cơ sở vật chất';

      const newAdmin: StoredAuthAccount = {
        id: `usr-${crypto.randomBytes(8).toString('hex')}`,
        username: nameCheck.cleaned,
        normalizedKey,
        name: nameCheck.cleaned,
        role: 'admin',
        department: dept,
        avatar: buildAvatarUrl(nameCheck.cleaned),
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      store.accounts.push(newAdmin);
      store.adminClaimed = true;
      saveStoreToDisk();
      clearFailedAttempts(req);

      const publicUser = toPublicUser(newAdmin);
      const token = signSessionToken(publicUser);
      setSessionCookie(res, token);
      return res.status(201).json({ token, user: publicUser });
    });

    // Self-registration by registered name (NO email)
    app.post('/api/auth/register', (req, res) => {
      if (!checkRateLimit(req, res)) return;

      const { username, password, department, role } = req.body || {};
      const nameCheck = validateRegistrationName(username);
      if (!nameCheck.valid) {
        return res.status(400).json({ error: nameCheck.error });
      }

      const pwdCheck = validatePasswordStrength(String(password || ''));
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error });
      }

      const normalizedKey = normalizeLoginName(nameCheck.cleaned);
      const envAdmin = getEnvAdminConfig();
      const collidesWithEnvAdmin =
        envAdmin && normalizeLoginName(envAdmin.username) === normalizedKey;

      if (collidesWithEnvAdmin || store.accounts.some(a => a.normalizedKey === normalizedKey)) {
        return res.status(409).json({
          error: `Tên đăng ký "${nameCheck.cleaned}" đã được sử dụng. Vui lòng chọn tên khác hoặc chuyển sang Đăng nhập.`
        });
      }

      // Prevent self-escalation to admin on public registration
      const requestedRole = String(role || 'staff');
      const assignedRole: UserRole =
        requestedRole === 'technician' ? 'technician' : 'staff';

      const { salt, hash } = hashPasswordScrypt(String(password));
      const nowIso = new Date().toISOString();
      const dept = formatRegistrationName(department || 'Phòng Cơ sở vật chất') || 'Phòng Cơ sở vật chất';

      const newAccount: StoredAuthAccount = {
        id: `usr-${crypto.randomBytes(8).toString('hex')}`,
        username: nameCheck.cleaned,
        normalizedKey,
        name: nameCheck.cleaned,
        role: assignedRole,
        department: dept,
        avatar: buildAvatarUrl(nameCheck.cleaned),
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      store.accounts.push(newAccount);
      saveStoreToDisk();
      clearFailedAttempts(req);

      const publicUser = toPublicUser(newAccount);
      const token = signSessionToken(publicUser);
      setSessionCookie(res, token);
      return res.status(201).json({ token, user: publicUser });
    });

    // Login using the registered name + password
    app.post('/api/auth/login', (req, res) => {
      if (!checkRateLimit(req, res)) return;

      const { username, password } = req.body || {};
      const cleanedLogin = formatRegistrationName(username);
      const rawPassword = String(password || '');

      if (!cleanedLogin) {
        return res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập (tên đã đăng ký).' });
      }
      if (!rawPassword) {
        return res.status(400).json({ error: 'Vui lòng nhập mật khẩu.' });
      }

      const normalizedLogin = normalizeLoginName(cleanedLogin);

      // 1. Environment-configured Admin override (always takes precedence when set)
      const envAdmin = getEnvAdminConfig();
      if (
        envAdmin &&
        (normalizedLogin === normalizeLoginName(envAdmin.username) || normalizedLogin === 'admin')
      ) {
        if (timingSafeStringEqual(rawPassword, envAdmin.password)) {
          clearFailedAttempts(req);
          const adminUser = getEnvAdminUser();
          const token = signSessionToken(adminUser);
          setSessionCookie(res, token);
          return res.json({ token, user: adminUser });
        }
        recordFailedAttempt(req);
        return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      }

      // 2. Look up registered account by exact normalized registration name
      const account = findStoredAccountByLoginName(cleanedLogin);
      if (!account) {
        recordFailedAttempt(req);
        return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      }

      const validPassword = verifyPasswordScrypt(rawPassword, account.passwordSalt, account.passwordHash);
      if (!validPassword) {
        recordFailedAttempt(req);
        return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      }

      clearFailedAttempts(req);
      const publicUser = toPublicUser(account);
      const token = signSessionToken(publicUser);
      setSessionCookie(res, token);
      return res.json({ token, user: publicUser });
    });

    // Logout & revoke current token
    app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
      if (req.authTokenJti) {
        revokedJtis.set(req.authTokenJti, Date.now() + SESSION_TTL_MS);
      }
      clearSessionCookie(res);
      return res.json({ success: true });
    });

    // Get current signed-in user profile
    app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
      return res.json({ user: req.authUser });
    });

    // Update current signed-in user's own profile / password
    app.put('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
      const authUser = req.authUser!;
      if (authUser.id === 'usr-env-admin') {
        return res.status(400).json({
          error: 'Tài khoản Quản trị viên đang được cấu hình qua biến môi trường (ADMIN_USERNAME / ADMIN_PASSWORD). Hãy cập nhật trong Settings -> Secrets.'
        });
      }

      const idx = store.accounts.findIndex(a => a.id === authUser.id);
      if (idx === -1) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }

      const { username, department, currentPassword, newPassword } = req.body || {};
      const existing = store.accounts[idx];

      let nextUsername = existing.username;
      let nextKey = existing.normalizedKey;
      if (username !== undefined) {
        const nameCheck = validateRegistrationName(username);
        if (!nameCheck.valid) {
          return res.status(400).json({ error: nameCheck.error });
        }
        const candidateKey = normalizeLoginName(nameCheck.cleaned);
        const duplicate = store.accounts.some(
          a => a.id !== existing.id && a.normalizedKey === candidateKey
        );
        if (duplicate) {
          return res.status(409).json({ error: `Tên đăng nhập "${nameCheck.cleaned}" đã có người sử dụng.` });
        }
        nextUsername = nameCheck.cleaned;
        nextKey = candidateKey;
      }

      let nextSalt = existing.passwordSalt;
      let nextHash = existing.passwordHash;
      if (newPassword) {
        if (!currentPassword || !verifyPasswordScrypt(String(currentPassword), existing.passwordSalt, existing.passwordHash)) {
          return res.status(401).json({ error: 'Mật khẩu hiện tại không chính xác.' });
        }
        const pwdCheck = validatePasswordStrength(String(newPassword));
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        const hashed = hashPasswordScrypt(String(newPassword));
        nextSalt = hashed.salt;
        nextHash = hashed.hash;
      }

      const nextDept =
        department !== undefined
          ? formatRegistrationName(department) || existing.department
          : existing.department;

      store.accounts[idx] = {
        ...existing,
        username: nextUsername,
        normalizedKey: nextKey,
        name: nextUsername,
        department: nextDept,
        avatar: buildAvatarUrl(nextUsername),
        passwordSalt: nextSalt,
        passwordHash: nextHash,
        updatedAt: new Date().toISOString()
      };
      saveStoreToDisk();

      const updatedPublicUser = toPublicUser(store.accounts[idx]);
      if (newPassword && req.authTokenJti) {
        revokedJtis.set(req.authTokenJti, Date.now() + SESSION_TTL_MS);
      }
      const freshToken = signSessionToken(updatedPublicUser);
      setSessionCookie(res, freshToken);

      return res.json({ user: updatedPublicUser, token: freshToken });
    });

    // --- ADMIN USER MANAGEMENT ROUTES ---
    app.get('/api/auth/users', requireAdmin, (_req, res) => {
      const list = store.accounts.map(a => ({
        user: toPublicUser(a),
        createdAt: a.createdAt,
        updatedAt: a.updatedAt
      }));
      if (getEnvAdminConfig()) {
        list.unshift({
          user: getEnvAdminUser(),
          createdAt: '',
          updatedAt: ''
        });
      }
      return res.json({ users: list });
    });

    app.post('/api/auth/users', requireAdmin, (req, res) => {
      const { username, password, role, department } = req.body || {};
      const nameCheck = validateRegistrationName(username);
      if (!nameCheck.valid) {
        return res.status(400).json({ error: nameCheck.error });
      }
      const pwdCheck = validatePasswordStrength(String(password || ''));
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error });
      }

      const normalizedKey = normalizeLoginName(nameCheck.cleaned);
      if (store.accounts.some(a => a.normalizedKey === normalizedKey)) {
        return res.status(409).json({ error: `Tên đăng nhập "${nameCheck.cleaned}" đã tồn tại trong hệ thống.` });
      }

      const validRole: UserRole =
        role === 'admin' || role === 'technician' || role === 'staff' ? role : 'staff';
      const dept = formatRegistrationName(department || 'Phòng Cơ sở vật chất') || 'Phòng Cơ sở vật chất';
      const { salt, hash } = hashPasswordScrypt(String(password));
      const nowIso = new Date().toISOString();

      const created: StoredAuthAccount = {
        id: `usr-${crypto.randomBytes(8).toString('hex')}`,
        username: nameCheck.cleaned,
        normalizedKey,
        name: nameCheck.cleaned,
        role: validRole,
        department: dept,
        avatar: buildAvatarUrl(nameCheck.cleaned),
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso
      };

      store.accounts.push(created);
      if (validRole === 'admin') {
        store.adminClaimed = true;
      }
      saveStoreToDisk();

      return res.status(201).json({ user: toPublicUser(created) });
    });

    app.put('/api/auth/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
      const targetId = String(req.params.id || '');
      if (targetId === 'usr-env-admin') {
        return res.status(400).json({
          error: 'Không thể chỉnh sửa tài khoản Quản trị viên biến môi trường từ giao diện web.'
        });
      }

      const idx = store.accounts.findIndex(a => a.id === targetId);
      if (idx === -1) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }

      const existing = store.accounts[idx];
      const { username, password, role, department } = req.body || {};

      let nextUsername = existing.username;
      let nextKey = existing.normalizedKey;
      if (username !== undefined) {
        const nameCheck = validateRegistrationName(username);
        if (!nameCheck.valid) {
          return res.status(400).json({ error: nameCheck.error });
        }
        const candidateKey = normalizeLoginName(nameCheck.cleaned);
        if (store.accounts.some(a => a.id !== targetId && a.normalizedKey === candidateKey)) {
          return res.status(409).json({ error: `Tên đăng nhập "${nameCheck.cleaned}" đã tồn tại.` });
        }
        nextUsername = nameCheck.cleaned;
        nextKey = candidateKey;
      }

      const nextRole: UserRole =
        role === 'admin' || role === 'technician' || role === 'staff' ? role : existing.role;

      // Guard against demoting the very last admin account
      if (existing.role === 'admin' && nextRole !== 'admin' && !getEnvAdminConfig()) {
        const adminCount = store.accounts.filter(a => a.role === 'admin').length;
        if (adminCount <= 1) {
          return res.status(400).json({
            error: 'Hệ thống phải giữ ít nhất 1 Quản trị viên. Không thể hạ quyền quản trị viên duy nhất.'
          });
        }
      }

      let nextSalt = existing.passwordSalt;
      let nextHash = existing.passwordHash;
      if (password && String(password).trim()) {
        const pwdCheck = validatePasswordStrength(String(password));
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }
        const hashed = hashPasswordScrypt(String(password));
        nextSalt = hashed.salt;
        nextHash = hashed.hash;
      }

      const nextDept =
        department !== undefined
          ? formatRegistrationName(department) || existing.department
          : existing.department;

      store.accounts[idx] = {
        ...existing,
        username: nextUsername,
        normalizedKey: nextKey,
        name: nextUsername,
        role: nextRole,
        department: nextDept,
        avatar: buildAvatarUrl(nextUsername),
        passwordSalt: nextSalt,
        passwordHash: nextHash,
        updatedAt: new Date().toISOString()
      };
      saveStoreToDisk();

      return res.json({ user: toPublicUser(store.accounts[idx]) });
    });

    app.delete('/api/auth/users/:id', requireAdmin, (req: AuthenticatedRequest, res) => {
      const targetId = String(req.params.id || '');
      if (targetId === req.authUser?.id) {
        return res.status(400).json({ error: 'Bạn không thể xóa tài khoản đang đăng nhập.' });
      }
      if (targetId === 'usr-env-admin') {
        return res.status(400).json({ error: 'Không thể xóa tài khoản Quản trị viên biến môi trường.' });
      }

      const target = store.accounts.find(a => a.id === targetId);
      if (!target) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }

      if (target.role === 'admin' && !getEnvAdminConfig()) {
        const adminCount = store.accounts.filter(a => a.role === 'admin').length;
        if (adminCount <= 1) {
          return res.status(400).json({ error: 'Không thể xóa Quản trị viên duy nhất của hệ thống.' });
        }
      }

      store.accounts = store.accounts.filter(a => a.id !== targetId);
      saveStoreToDisk();
      return res.json({ success: true });
    });
  }

  return { registerRoutes, requireAuth, requireAdmin };
}
