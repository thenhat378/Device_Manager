import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  arrayUnion,
  query,
  where
} from 'firebase/firestore';
import {
  TELEGRAM_BOT_USERNAME,
  STANDARD_ROOM_EQUIPMENT,
  STANDARD_DEPARTMENT_EQUIPMENT,
  ALL_KNOWN_FAULT_CONDITIONS,
  getFaultConditionsForDevice,
  detectRoomLocationKind,
  normalizeRoomName,
  formatRoomDisplay,
  formatRoomLocation,
  decodeRoomStartParam,
  parseScannedQrPayload,
  escapeTelegramHTML,
  buildIncidentTelegramHTML,
  formatSeverityBadge,
  normalizeTelegramUsername,
  formatTelegramMentionHTML,
  type RoomLocationKind,
  type IncidentTelegramPayload,
  type TelegramTeamMember
} from '../lib/telegramRoomQr.ts';

interface TelegramChatSummary {
  id: string;
  name: string;
  type: string;
  username?: string;
  lastSeenAt: string;
}

interface QrReportSession {
  step: 'select_device' | 'enter_custom_device' | 'select_condition' | 'confirm_or_describe' | 'select_severity' | 'describe_fault';
  room: string;
  lectureHall: string;
  faculty: string;
  roomType: RoomLocationKind;
  reporterName: string;
  devicesInRoom: Array<{ id: string; name: string; serialNumber: string; faculty: string; lectureHall: string; room: string; assignedUser?: string }>;
  selectedDevice?: { id: string; name: string; serialNumber: string; assignedUser?: string };
  faultCondition?: string;
  severity?: 'low' | 'medium' | 'high' | 'urgent';
  createdAt: number;
}

interface PendingNoteSession {
  incidentId: string;
  chatId: string;
  messageId: number;
  technicianName: string;
  isTeamLeaderReport?: boolean;
  createdAt: number;
}

interface PendingAssignSession {
  incidentId: string;
  chatId: string;
  messageId: number;
  assignerName: string;
  mode?: 'single' | 'team';
  teamSize?: number;
  createdAt: number;
}

interface TeamDraftSession {
  incidentId: string;
  chatId: string;
  messageId: number;
  assignerName: string;
  teamSize: number;
  leaderIndex?: number;
  selectedMemberIndices: number[];
  membersSnapshot: TelegramTeamMember[];
  createdAt: number;
}

const DEPRECATED_TOKEN_PREFIXES = ['8611136413:', '8715568190:'];

const QUICK_FAULTS = [
  'Không kết nối được / Không lên tín hiệu',
  'Không lên nguồn / Mất điện',
  'Mất tiếng / Micro bị hú rè',
  'Không mát / Chảy nước',
  'Hư hỏng thiết bị cần kiểm tra gấp'
];

function normalizeTelegramToken(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^bot(?=\d{5,15}:)/i, '')
    .trim();
}

function isDeprecatedToken(token?: string | null): boolean {
  const cleaned = normalizeTelegramToken(token);
  if (!cleaned) return true;
  return DEPRECATED_TOKEN_PREFIXES.some(prefix => cleaned.startsWith(prefix));
}

function isValidTelegramTokenFormat(token?: string | null): boolean {
  const cleaned = normalizeTelegramToken(token);
  if (!cleaned || isDeprecatedToken(cleaned)) return false;
  return /^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(cleaned);
}

function isValidTelegramChatId(chatId?: string | null): boolean {
  if (!chatId || typeof chatId !== 'string') return false;
  const cleaned = chatId.trim();
  return /^-?\d{5,20}$/.test(cleaned) || /^@[A-Za-z0-9_]{4,}$/.test(cleaned);
}

function formatTelegramApiError(description?: string): string {
  const raw = (description || '').trim();
  if (/unauthorized/i.test(raw)) {
    return 'Telegram từ chối xác thực (Unauthorized): Mã Bot Token hiện tại sai hoặc đã bị thu hồi trên @BotFather. Hãy lấy token mới từ @BotFather, dán vào ô "Cập nhật Bot Token" trong Cấu Hình Bot Telegram rồi bấm Lưu Cấu Hình.';
  }
  if (/chat not found/i.test(raw)) {
    return `Không tìm thấy Chat ID nhận tin. Hãy mở @${TELEGRAM_BOT_USERNAME} trên Telegram bấm START (hoặc thêm bot vào nhóm kỹ thuật và gửi /id) rồi bấm Quét Chat ID Tự Động.`;
  }
  return raw || 'Lỗi từ Telegram API';
}

function sanitizePlainText(input: unknown, maxLen = 500): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

function getTelegramUserDisplayName(from: any): string {
  if (!from) return 'Kỹ thuật viên (Kỹ thuật DUE)';
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  const base = fullName || (from.username ? `@${from.username}` : `KTV #${from.id}`);
  return `${base} (Kỹ thuật DUE)`;
}

function getTelegramReporterName(from: any): string {
  if (!from) return 'Cán Bộ Khoa / Giảng Đường';
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
  if (fullName) return fullName;
  if (from.username) return `@${from.username}`;
  return 'Cán Bộ Khoa / Giảng Đường';
}

export function createTelegramBotService(getFirestoreDb: () => any) {
  let cachedRuntimeToken = '';
  let cachedChatId = '';
  let botUsername = TELEGRAM_BOT_USERNAME;
  let pollingActive = false;
  let pollingPaused = false;
  let pollingOffset = 0;
  let pollingTimer: ReturnType<typeof setTimeout> | null = null;
  let webhookUrlActive = '';
  const webhookSecret =
    process.env.TELEGRAM_WEBHOOK_SECRET || crypto.randomBytes(16).toString('hex');

  const recentChats = new Map<string, TelegramChatSummary>();
  const incidentCache = new Map<string, IncidentTelegramPayload & { telegramMessageId?: number; telegramChatId?: string }>();
  const qrSessions = new Map<string, QrReportSession>();
  const pendingNoteSessions = new Map<string, PendingNoteSession>();
  const pendingAssignSessions = new Map<string, PendingAssignSession>();
  const assignMenuSnapshots = new Map<string, TelegramTeamMember[]>();
  const teamDraftSessions = new Map<string, TeamDraftSession>();
  let cachedTeamMembers: TelegramTeamMember[] = [];
  let lastConfigLoadedAt = 0;
  const CONFIG_CACHE_TTL_MS = 60_000;

  function normalizeTeamMembersList(rawList: unknown): TelegramTeamMember[] {
    if (!Array.isArray(rawList)) return [];
    const result: TelegramTeamMember[] = [];
    const seenKeys = new Set<string>();

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const name = sanitizePlainText((item as any).name, 80);
      const username = normalizeTelegramUsername((item as any).username);
      const telegramUserId = sanitizePlainText((item as any).telegramUserId, 32);
      const id =
        sanitizePlainText((item as any).id, 64) ||
        (telegramUserId ? `tg-${telegramUserId}` : username ? `u-${username.toLowerCase()}` : `m-${Date.now()}-${result.length}`);
      if (!name && !username) continue;

      const displayName = name || `@${username}`;
      const dedupeKey = telegramUserId
        ? `id:${telegramUserId}`
        : username
        ? `u:${username.toLowerCase()}`
        : `n:${displayName.toLowerCase()}`;

      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      result.push({
        id,
        name: displayName,
        ...(username ? { username } : {}),
        ...(telegramUserId ? { telegramUserId } : {}),
        addedAt: sanitizePlainText((item as any).addedAt, 40) || new Date().toISOString()
      });
    }

    return result.slice(0, 40);
  }

  async function saveTeamMembersToFirestore(members: TelegramTeamMember[]) {
    const normalized = normalizeTeamMembersList(members);
    cachedTeamMembers = normalized;
    lastConfigLoadedAt = Date.now();
    const db = getFirestoreDb();
    if (!db) return normalized;
    try {
      await setDoc(
        doc(db, 'settings', 'app_config'),
        {
          telegramTeamMembers: normalized,
          updatedAt: new Date().toISOString()
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('[Telegram] Could not save telegramTeamMembers to Firestore:', err);
    }
    return normalized;
  }

  async function upsertTeamMember(input: {
    name: string;
    username?: string;
    telegramUserId?: string;
  }): Promise<{ member: TelegramTeamMember; updatedList: TelegramTeamMember[]; isNew: boolean }> {
    await loadConfigFromFirestore();
    const cleanName = sanitizePlainText(input.name, 80) || 'Kỹ thuật viên';
    const cleanUsername = normalizeTelegramUsername(input.username);
    const cleanTgId = sanitizePlainText(input.telegramUserId, 32);

    const existingIdx = cachedTeamMembers.findIndex(m => {
      if (cleanTgId && m.telegramUserId && m.telegramUserId === cleanTgId) return true;
      if (cleanUsername && m.username && m.username.toLowerCase() === cleanUsername.toLowerCase()) return true;
      if (m.name.toLowerCase() === cleanName.toLowerCase()) return true;
      return false;
    });

    const newMember: TelegramTeamMember = {
      id:
        existingIdx !== -1
          ? cachedTeamMembers[existingIdx].id
          : cleanTgId
          ? `tg-${cleanTgId}`
          : cleanUsername
          ? `u-${cleanUsername.toLowerCase()}`
          : `m-${Date.now()}`,
      name: cleanName,
      ...(cleanUsername ? { username: cleanUsername } : {}),
      ...(cleanTgId ? { telegramUserId: cleanTgId } : {}),
      addedAt: existingIdx !== -1 ? cachedTeamMembers[existingIdx].addedAt : new Date().toISOString()
    };

    const nextList = [...cachedTeamMembers];
    if (existingIdx !== -1) {
      nextList[existingIdx] = newMember;
    } else {
      nextList.push(newMember);
    }

    const saved = await saveTeamMembersToFirestore(nextList);
    return { member: newMember, updatedList: saved, isNew: existingIdx === -1 };
  }

  function rememberIncident(
    id: string,
    payload: IncidentTelegramPayload & { telegramMessageId?: number; telegramChatId?: string }
  ) {
    if (!id) return;
    incidentCache.set(id, { ...incidentCache.get(id), ...payload, id });
    if (incidentCache.size > 500) {
      const oldestKey = incidentCache.keys().next().value;
      if (oldestKey) incidentCache.delete(oldestKey);
    }
  }

  function recordChatFromMessage(msg: any) {
    if (!msg?.chat?.id) return;
    const chat = msg.chat;
    const id = String(chat.id);
    const name =
      chat.title ||
      [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() ||
      chat.username ||
      `Chat ${id}`;
    recentChats.set(id, {
      id,
      name,
      type: chat.type || 'private',
      username: chat.username ? `@${chat.username}` : '',
      lastSeenAt: new Date().toISOString()
    });
  }

  async function loadConfigFromFirestore(forceRefresh = false) {
    if (!forceRefresh && lastConfigLoadedAt > 0 && Date.now() - lastConfigLoadedAt < CONFIG_CACHE_TTL_MS) {
      return;
    }
    const db = getFirestoreDb();
    if (!db) return;
    try {
      const snap = await getDoc(doc(db, 'settings', 'app_config'));
      if (snap.exists()) {
        const data = snap.data() as any;
        if (data?.telegramChatId && isValidTelegramChatId(data.telegramChatId)) {
          cachedChatId = data.telegramChatId.trim();
        }
        const storedToken = normalizeTelegramToken(data?.telegramBotToken);
        if (isValidTelegramTokenFormat(storedToken)) {
          cachedRuntimeToken = storedToken;
        }
        if (Array.isArray(data?.telegramTeamMembers)) {
          cachedTeamMembers = normalizeTeamMembersList(data.telegramTeamMembers);
        }
      }
      lastConfigLoadedAt = Date.now();
    } catch (err) {
      console.warn('[Telegram] Could not load settings/app_config from Firestore:', err);
    }
  }

  function resolveToken(): { token: string; source: 'env' | 'config' | 'none' } {
    // Verified runtime/Firestore config token takes priority so updating via UI immediately overrides a stale/revoked secret
    const configToken = normalizeTelegramToken(cachedRuntimeToken);
    if (isValidTelegramTokenFormat(configToken)) {
      return { token: configToken, source: 'config' };
    }
    const envToken = normalizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN);
    if (isValidTelegramTokenFormat(envToken)) {
      return { token: envToken, source: 'env' };
    }
    return { token: '', source: 'none' };
  }

  function resolveChatId(override?: string): string {
    const cleanOverride = sanitizePlainText(override, 64);
    if (isValidTelegramChatId(cleanOverride)) return cleanOverride;
    if (isValidTelegramChatId(cachedChatId)) return cachedChatId;
    const envChat = (process.env.TELEGRAM_CHAT_ID || '').trim();
    return isValidTelegramChatId(envChat) ? envChat : '';
  }

  async function telegramApi(method: string, body?: Record<string, any>, tokenOverride?: string) {
    const token = (tokenOverride || '').trim() || resolveToken().token;
    if (!token) {
      return {
        ok: false,
        description:
          `Chưa cấu hình TELEGRAM_BOT_TOKEN cho bot @${botUsername}. Vui lòng thêm TELEGRAM_BOT_TOKEN trong Settings -> Secrets hoặc Cấu hình Bot.`
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      return await res.json();
    } catch (err: any) {
      clearTimeout(timeoutId);
      return { ok: false, description: err?.message || 'Lỗi kết nối tới Telegram API' };
    }
  }

  async function fetchDevicesInRoom(roomName: string, lectureHall?: string) {
    const db = getFirestoreDb();
    if (!db) return [];
    try {
      const snap = await getDocs(collection(db, 'devices'));
      const targetNorm = normalizeRoomName(roomName);
      const hallNorm = (lectureHall || '').trim().toLowerCase();
      const matched: Array<{
        id: string;
        name: string;
        serialNumber: string;
        category: string;
        specs: string;
        assignedUser: string;
        faculty: string;
        lectureHall: string;
        room: string;
        status: string;
      }> = [];

      snap.forEach(docSnap => {
        if (docSnap.id === '_settings') return;
        const d = docSnap.data() as any;
        const devRoom = d?.location?.room || '';
        const devHall = d?.location?.lectureHall || '';
        if (!devRoom) return;
        const roomMatches = normalizeRoomName(devRoom) === targetNorm;
        const hallMatches =
          !hallNorm ||
          !devHall ||
          devHall.toLowerCase().includes(hallNorm) ||
          hallNorm.includes(devHall.toLowerCase());
        if (roomMatches && hallMatches) {
          matched.push({
            id: docSnap.id,
            name: d.name || 'Thiết bị',
            serialNumber: d.serialNumber || 'N/A',
            category: d.category || '',
            specs: d.specs || '',
            assignedUser: d.assignedUser || '',
            faculty: d.location?.faculty || '',
            lectureHall: devHall,
            room: devRoom,
            status: d.status || 'active'
          });
        }
      });

      return matched;
    } catch (err) {
      console.warn('[Telegram] Failed fetching room devices from Firestore:', err);
      return [];
    }
  }

  async function findDeviceByCode(rawCode: string) {
    const db = getFirestoreDb();
    const cleaned = sanitizePlainText(rawCode, 120).toLowerCase();
    if (!db || !cleaned) return null;

    try {
      const snap = await getDocs(collection(db, 'devices'));
      for (const docSnap of snap.docs) {
        if (docSnap.id === '_settings') continue;
        const d = docSnap.data() as any;
        const sn = String(d?.serialNumber || '').trim().toLowerCase();
        if (docSnap.id.toLowerCase() === cleaned || (sn && sn === cleaned)) {
          return {
            id: docSnap.id,
            name: d.name || 'Thiết bị',
            serialNumber: d.serialNumber || 'N/A',
            category: d.category || '',
            specs: d.specs || '',
            assignedUser: d.assignedUser || '',
            faculty: d.location?.faculty || '',
            lectureHall: d.location?.lectureHall || '',
            room: d.location?.room || '',
            status: d.status || 'active'
          };
        }
      }
      return null;
    } catch (err) {
      console.warn('[Public Scan] Failed looking up device by code:', err);
      return null;
    }
  }

  async function listAvailableRooms() {
    const db = getFirestoreDb();
    if (!db) return [];
    try {
      const snap = await getDocs(collection(db, 'devices'));
      const map = new Map<string, { room: string; lectureHall: string; faculty: string; deviceCount: number }>();
      snap.forEach(docSnap => {
        if (docSnap.id === '_settings') return;
        const d = docSnap.data() as any;
        const rawRoom = String(d?.location?.room || '').trim();
        if (!rawRoom) return;
        const rawHall = String(d?.location?.lectureHall || '').trim();
        const rawFaculty = String(d?.location?.faculty || '').trim();
        const key = `${normalizeRoomName(rawRoom)}__${rawHall.toLowerCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.deviceCount += 1;
        } else {
          map.set(key, {
            room: rawRoom,
            lectureHall: rawHall,
            faculty: rawFaculty,
            deviceCount: 1
          });
        }
      });
      return Array.from(map.values()).sort((a, b) => a.room.localeCompare(b.room, 'vi'));
    } catch (err) {
      console.warn('[Public Rooms] Failed listing rooms:', err);
      return [];
    }
  }

  async function listPublicFunctionalUnits() {
    const db = getFirestoreDb();
    if (!db) return [];
    try {
      const snap = await getDoc(doc(db, 'settings', 'functional_units'));
      if (!snap.exists()) return [];
      const rawItems = (snap.data() as any)?.items;
      if (!Array.isArray(rawItems)) return [];
      return rawItems
        .filter((u: any) => u && u.name && u.isActive !== false)
        .map((u: any) => ({
          id: String(u.id || u.name),
          code: String(u.code || ''),
          name: String(u.name || '').trim(),
          type: String(u.type || 'khac'),
          location: String(u.location || '').trim()
        }));
    } catch (err) {
      console.warn('[Public Rooms] Failed listing functional units:', err);
      return [];
    }
  }

  async function getIncidentById(
    incidentId: string,
    options?: { forceRefresh?: boolean }
  ): Promise<(IncidentTelegramPayload & { id: string; telegramMessageId?: number; telegramChatId?: string }) | null> {
    if (!options?.forceRefresh) {
      const cached = incidentCache.get(incidentId);
      if (cached) {
        return { ...cached, id: incidentId };
      }
    }
    const db = getFirestoreDb();
    if (db && incidentId && !incidentId.startsWith('TEST-')) {
      try {
        const snap = await getDoc(doc(db, 'incidents', incidentId));
        if (snap.exists()) {
          const data = snap.data() as any;
          const record = { id: snap.id, ...data };
          rememberIncident(incidentId, record);
          return record;
        }
      } catch (err) {
        console.warn('[Telegram] Could not fetch incident from Firestore:', err);
      }
    }
    const cached = incidentCache.get(incidentId);
    return cached ? { ...cached, id: incidentId } : null;
  }

  async function persistIncidentUpdate(
    incidentId: string,
    updates: Record<string, any>,
    deviceSn?: string,
    restoreDeviceActive = false
  ) {
    const db = getFirestoreDb();
    if (!db || !incidentId || incidentId.startsWith('TEST-')) return;

    try {
      await updateDoc(doc(db, 'incidents', incidentId), {
        ...updates,
        updatedAt: new Date().toISOString()
      });

      if (restoreDeviceActive && deviceSn && deviceSn !== 'N/A' && deviceSn !== 'PHÁT SINH') {
        // Restore linked device status in background so bot responses never block on secondary collection queries
        void (async () => {
          try {
            const qDev = query(collection(db, 'devices'), where('serialNumber', '==', deviceSn));
            const snapDev = await getDocs(qDev);
            await Promise.all(
              snapDev.docs.map(d =>
                updateDoc(doc(db, 'devices', d.id), {
                  status: 'active',
                  updatedAt: new Date().toISOString()
                })
              )
            );
          } catch (devErr) {
            console.warn('[Telegram] Failed restoring linked device status:', devErr);
          }
        })();
      }
    } catch (err) {
      console.warn('[Telegram] Failed persisting incident update to Firestore:', err);
    }
  }

  function getIncidentInlineKeyboard(
    incId: string,
    eventType: 'new' | 'accepted' | 'resolved',
    incident?: IncidentTelegramPayload
  ): Array<Array<{ text: string; callback_data: string }>> {
    if (eventType === 'new') {
      return [
        [
          { text: '✅ Tiếp Nhận Xử Lý', callback_data: `accept:${incId}` },
          { text: '🎉 Đã Khắc Phục Xong', callback_data: `resolve:${incId}` }
        ],
        [
          { text: '👤 Phân công 1 người', callback_data: `assignmenu:${incId}` },
          { text: '👥 Giao nhóm (2/4/6 người)', callback_data: `teammenu:${incId}` }
        ]
      ];
    }
    if (eventType === 'accepted') {
      if (incident?.assignmentMode === 'team') {
        if (!incident.leaderConfirmed) {
          return [
            [{ text: '👑 Trưởng nhóm Nhận Việc', callback_data: `leadaccept:${incId}` }],
            [{ text: '📝 Trưởng nhóm Báo Cáo Hoàn Thành', callback_data: `leadreport:${incId}` }],
            [
              { text: '👥 Đổi nhóm / Trưởng nhóm', callback_data: `teammenu:${incId}` },
              { text: '👤 Chuyển cá nhân', callback_data: `assignmenu:${incId}` }
            ]
          ];
        }
        return [
          [{ text: '📝 Trưởng nhóm Báo Cáo Hoàn Thành', callback_data: `leadreport:${incId}` }],
          [
            { text: '👥 Đổi nhóm / Trưởng nhóm', callback_data: `teammenu:${incId}` },
            { text: '🎉 Đóng nhanh', callback_data: `resolve:${incId}` }
          ]
        ];
      }
      return [
        [
          { text: '👤 Phân công lại', callback_data: `assignmenu:${incId}` },
          { text: '👥 Giao nhóm (2/4/6)', callback_data: `teammenu:${incId}` }
        ],
        [{ text: '🎉 Đã Khắc Phục Xong', callback_data: `resolve:${incId}` }]
      ];
    }
    return [];
  }

  async function renderTeamPickerMessage(draft: TeamDraftSession) {
    const incident = (await getIncidentById(draft.incidentId)) || {
      id: draft.incidentId,
      deviceName: 'Công việc phát sinh',
      room: 'Cơ sở DUE',
      reporterName: 'Phòng Cơ sở vật chất',
      severity: 'medium'
    };

    const locationDisplay = escapeTelegramHTML(
      formatRoomLocation(incident.room, incident.lectureHall, incident.faculty)
    );
    const deviceDisplay = escapeTelegramHTML(incident.deviceName || 'Công việc phát sinh');
    const members = draft.membersSnapshot;

    const sizeRow: Array<{ text: string; callback_data: string }> = [2, 4, 6, 8].map(sz => ({
      text: draft.teamSize === sz ? `✅ ${sz} người` : `${sz} người`,
      callback_data: `teamsize:${draft.incidentId}:${sz}`
    }));

    const rows: Array<Array<{ text: string; callback_data: string }>> = [sizeRow];
    let bodyText =
      `👥 <b>PHÂN CÔNG CÔNG VIỆC THEO NHÓM</b>\n\n` +
      `🔧 <b>Công việc / Thiết bị:</b> ${deviceDisplay}\n` +
      `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
      `🔢 <b>Quy mô nhóm:</b> <b>${draft.teamSize} người</b> (1 Trưởng nhóm + ${Math.max(1, draft.teamSize - 1)} thành viên)\n`;

    if (draft.leaderIndex === undefined || !members[draft.leaderIndex]) {
      bodyText +=
        members.length > 0
          ? `\n👇 <b>Bước 1:</b> Chọn số người ở trên và chọn <b>1 TRƯỞNG NHÓM</b> chịu trách nhiệm nhận việc &amp; báo cáo:`
          : `\nℹ️ <i>Chưa có thành viên đăng ký (/dangky). Bấm nút nhập tay bên dưới để giao nhóm ngay:</i>`;

      for (let i = 0; i < members.length; i += 2) {
        const row: Array<{ text: string; callback_data: string }> = [];
        const m1 = members[i];
        row.push({
          text: `👑 ${m1.name}${m1.username ? ` (@${m1.username})` : ''}`.slice(0, 60),
          callback_data: `teamlead:${draft.incidentId}:${i}`
        });
        if (members[i + 1]) {
          const m2 = members[i + 1];
          row.push({
            text: `👑 ${m2.name}${m2.username ? ` (@${m2.username})` : ''}`.slice(0, 60),
            callback_data: `teamlead:${draft.incidentId}:${i + 1}`
          });
        }
        rows.push(row);
      }

      rows.push([
        { text: '✏️ Nhập Trưởng nhóm & thành viên bằng tin nhắn', callback_data: `teamcustom:${draft.incidentId}` }
      ]);
      rows.push([{ text: '⬅️ Quay lại thẻ sự cố', callback_data: `assignback:${draft.incidentId}` }]);
    } else {
      const leader = members[draft.leaderIndex];
      const selectedMembers = draft.selectedMemberIndices
        .filter(idx => idx !== draft.leaderIndex && members[idx])
        .map(idx => members[idx].name);

      bodyText +=
        `👑 <b>Trưởng nhóm:</b> ${formatTelegramMentionHTML(leader.name, leader.username, leader.telegramUserId)}\n` +
        `🤝 <b>Thành viên phối hợp (${selectedMembers.length}/${Math.max(1, draft.teamSize - 1)}):</b> ${
          selectedMembers.length > 0 ? escapeTelegramHTML(selectedMembers.join(', ')) : '<i>Chưa chọn (có thể giao ngay để Trưởng nhóm tự điều phối)</i>'
        }\n\n` +
        `👇 <b>Bước 2:</b> Bấm chọn thêm thành viên phối hợp (tùy chọn) rồi bấm <b>Xác Nhận Giao Nhóm</b>:`;

      const otherIndices = members.map((_, idx) => idx).filter(idx => idx !== draft.leaderIndex);
      for (let i = 0; i < otherIndices.length; i += 2) {
        const row: Array<{ text: string; callback_data: string }> = [];
        const idx1 = otherIndices[i];
        const m1 = members[idx1];
        const checked1 = draft.selectedMemberIndices.includes(idx1);
        row.push({
          text: `${checked1 ? '☑️' : '⬜'} ${m1.name}`.slice(0, 56),
          callback_data: `teammem:${draft.incidentId}:${idx1}`
        });
        if (otherIndices[i + 1] !== undefined) {
          const idx2 = otherIndices[i + 1];
          const m2 = members[idx2];
          const checked2 = draft.selectedMemberIndices.includes(idx2);
          row.push({
            text: `${checked2 ? '☑️' : '⬜'} ${m2.name}`.slice(0, 56),
            callback_data: `teammem:${draft.incidentId}:${idx2}`
          });
        }
        rows.push(row);
      }

      rows.push([
        { text: `✅ Xác Nhận Giao Nhóm (${draft.teamSize} người)`, callback_data: `teamconfirm:${draft.incidentId}` }
      ]);
      rows.push([
        { text: '🔄 Đổi Trưởng nhóm', callback_data: `teamleadreset:${draft.incidentId}` },
        { text: '⬅️ Quay lại', callback_data: `assignback:${draft.incidentId}` }
      ]);
    }

    await telegramApi('editMessageText', {
      chat_id: draft.chatId,
      message_id: draft.messageId,
      parse_mode: 'HTML',
      text: bodyText,
      reply_markup: { inline_keyboard: rows }
    });
  }

  async function sendIncidentCard(params: {
    incident: IncidentTelegramPayload & { id?: string; telegramMessageId?: number; telegramChatId?: string };
    eventType: 'new' | 'accepted' | 'resolved';
    chatId?: string;
    technicianName?: string;
    resolutionNotes?: string;
  }) {
    const { incident, eventType, technicianName, resolutionNotes } = params;
    const targetChatId = resolveChatId(params.chatId || incident.telegramChatId);

    if (!targetChatId) {
      return {
        ok: false,
        noChatId: true,
        error: 'Chưa cấu hình Telegram Chat ID người nhận thông báo.'
      };
    }

    const incId = incident.id || `INC-${Date.now().toString().slice(-6)}`;
    const cached = incidentCache.get(incId);
    const mergedIncident: IncidentTelegramPayload & { id: string; telegramMessageId?: number; telegramChatId?: string } = {
      ...cached,
      ...incident,
      id: incId
    };

    const htmlText = buildIncidentTelegramHTML(mergedIncident, eventType, {
      technicianName,
      resolutionNotes,
      timestamp:
        eventType === 'new'
          ? mergedIncident.reportedAt || new Date()
          : eventType === 'accepted'
          ? mergedIncident.acceptedAt || new Date()
          : mergedIncident.resolvedAt || new Date()
    });

    const inlineKeyboard = getIncidentInlineKeyboard(incId, eventType, mergedIncident);

    const replyMarkup =
      inlineKeyboard.length > 0 ? { inline_keyboard: inlineKeyboard } : { inline_keyboard: [] };

    // If accepting or resolving an incident that already has a Telegram message ID, update in-place first
    const existingMsgId = mergedIncident.telegramMessageId;
    if ((eventType === 'accepted' || eventType === 'resolved') && existingMsgId) {
      const editRes = await telegramApi('editMessageText', {
        chat_id: targetChatId,
        message_id: existingMsgId,
        text: htmlText,
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      });
      if (editRes.ok) {
        rememberIncident(incId, {
          ...mergedIncident,
          acceptedBy: eventType === 'accepted' ? technicianName || mergedIncident.acceptedBy : mergedIncident.acceptedBy,
          responderName: eventType === 'resolved' ? technicianName || mergedIncident.responderName : mergedIncident.responderName,
          resolutionNotes: eventType === 'resolved' ? resolutionNotes || mergedIncident.resolutionNotes : mergedIncident.resolutionNotes,
          telegramMessageId: existingMsgId,
          telegramChatId: targetChatId
        });
        return {
          ok: true,
          result: editRes.result,
          sentToChatId: targetChatId,
          messageId: existingMsgId,
          edited: true
        };
      }
    }

    const sendRes = await telegramApi('sendMessage', {
      chat_id: targetChatId,
      text: htmlText,
      parse_mode: 'HTML',
      reply_markup: inlineKeyboard.length > 0 ? { inline_keyboard: inlineKeyboard } : undefined
    });

    if (!sendRes.ok) {
      let desc = sendRes.description || 'Lỗi từ Telegram API';
      if (desc.includes('chat not found')) {
        desc = `Lỗi "chat not found": Bot @${botUsername} chưa tìm thấy cuộc trò chuyện với Chat ID "${targetChatId}". Hãy mở Telegram, tìm bot @${botUsername} và nhấn START (hoặc thêm bot vào nhóm kỹ thuật).`;
      }
      return { ok: false, error: desc };
    }

    const messageId = sendRes.result?.message_id;
    rememberIncident(incId, {
      ...mergedIncident,
      telegramMessageId: messageId,
      telegramChatId: targetChatId
    });

    if ((eventType === 'new' || eventType === 'accepted') && messageId && !incId.startsWith('TEST-')) {
      await persistIncidentUpdate(incId, {
        telegramMessageId: messageId,
        telegramChatId: targetChatId,
        telegramBot: `@${botUsername}`,
        telegramSent: true
      });
    }

    return { ok: true, result: sendRes.result, sentToChatId: targetChatId, messageId };
  }

  async function assignIncidentAndNotify(params: {
    incidentId: string;
    incident?: IncidentTelegramPayload & { id?: string; telegramMessageId?: number; telegramChatId?: string };
    assigneeName: string;
    assigneeUsername?: string;
    assigneeTelegramUserId?: string;
    assignerName: string;
    chatId?: string;
    messageId?: number;
    source: 'telegram' | 'web';
    assignmentMode?: 'individual' | 'team';
    teamSize?: number;
    teamMembers?: string[];
    leaderConfirmed?: boolean;
  }) {
    const {
      incidentId,
      assigneeName,
      assigneeUsername,
      assigneeTelegramUserId,
      assignerName,
      source
    } = params;

    const nowIso = new Date().toISOString();
    const cleanAssigneeName = sanitizePlainText(assigneeName, 100) || 'Kỹ thuật viên';
    const cleanUsername = normalizeTelegramUsername(assigneeUsername);
    const technicianDisplay = cleanAssigneeName.includes('(Kỹ thuật DUE)')
      ? cleanAssigneeName
      : `${cleanAssigneeName} (Kỹ thuật DUE)`;

    const isTeamMode = params.assignmentMode === 'team';
    const cleanTeamMembers = Array.isArray(params.teamMembers)
      ? Array.from(
          new Set(
            params.teamMembers
              .map(m => sanitizePlainText(m, 80))
              .filter(m => m && m.toLowerCase() !== cleanAssigneeName.toLowerCase())
          )
        ).slice(0, 20)
      : [];
    const effectiveTeamSize = isTeamMode
      ? Math.min(20, Math.max(2, Number(params.teamSize) || Math.max(2, cleanTeamMembers.length + 1)))
      : 1;
    const isLeaderConfirmed = isTeamMode ? Boolean(params.leaderConfirmed) : true;

    let incident = params.incident || (await getIncidentById(incidentId));
    if (!incident) {
      incident = {
        id: incidentId,
        deviceName: 'Thiết bị phòng học',
        room: 'Phòng học DUE',
        reporterName: 'Cán Bộ Khoa / Giảng Đường',
        severity: 'low'
      };
    }

    const cached = incidentCache.get(incidentId);
    const targetChatId = resolveChatId(params.chatId || incident.telegramChatId || cached?.telegramChatId);
    const targetMsgId = params.messageId || incident.telegramMessageId || cached?.telegramMessageId;

    const acceptanceNotes = isTeamMode
      ? `Được ${assignerName} giao nhóm ${effectiveTeamSize} người qua ${
          source === 'telegram' ? `Telegram @${botUsername}` : 'Web'
        } — Trưởng nhóm: ${cleanAssigneeName}${cleanUsername ? ` (@${cleanUsername})` : ''}${
          cleanTeamMembers.length > 0 ? ` · Thành viên: ${cleanTeamMembers.join(', ')}` : ''
        }`
      : source === 'telegram'
      ? `Được ${assignerName} phân công qua Telegram @${botUsername}${cleanUsername ? ` (@${cleanUsername})` : ''}`
      : `Được ${assignerName} phân công trên Web${cleanUsername ? ` (@${cleanUsername})` : ''}`;

    const firestoreUpdates: Record<string, any> = {
      status: 'in_progress',
      acceptedBy: technicianDisplay,
      acceptedAt: nowIso,
      acceptanceNotes,
      assignmentMode: isTeamMode ? 'team' : 'individual',
      teamSize: effectiveTeamSize,
      teamMembers: isTeamMode ? cleanTeamMembers : [],
      leaderConfirmed: isLeaderConfirmed,
      repairHistory: arrayUnion({
        id: `hist-${Date.now()}`,
        timestamp: nowIso,
        action: isTeamMode
          ? `Giao nhóm ${effectiveTeamSize} người (Trưởng nhóm: ${cleanAssigneeName})`
          : `Phân công kỹ thuật viên: ${cleanAssigneeName}`,
        actor: assignerName,
        notes: isTeamMode
          ? cleanTeamMembers.length > 0
            ? `Thành viên phối hợp: ${cleanTeamMembers.join(', ')}`
            : 'Chờ Trưởng nhóm bấm xác nhận nhận việc trên Telegram'
          : acceptanceNotes
      })
    };

    if (isTeamMode) {
      firestoreUpdates.teamLeadName = cleanAssigneeName;
      if (cleanUsername) firestoreUpdates.teamLeadUsername = cleanUsername;
      if (assigneeTelegramUserId) firestoreUpdates.teamLeadTelegramUserId = assigneeTelegramUserId;
      if (isLeaderConfirmed) firestoreUpdates.leaderConfirmedAt = nowIso;
    }

    const persistPromise = persistIncidentUpdate(incidentId, firestoreUpdates);

    const updatedIncident: IncidentTelegramPayload & { id: string; telegramMessageId?: number; telegramChatId?: string } = {
      ...cached,
      ...incident,
      id: incidentId,
      acceptedBy: technicianDisplay,
      acceptedAt: nowIso,
      assignmentMode: isTeamMode ? 'team' : 'individual',
      teamSize: effectiveTeamSize,
      teamLeadName: isTeamMode ? cleanAssigneeName : undefined,
      teamLeadUsername: isTeamMode ? cleanUsername || undefined : undefined,
      teamLeadTelegramUserId: isTeamMode ? assigneeTelegramUserId || undefined : undefined,
      teamMembers: isTeamMode ? cleanTeamMembers : [],
      leaderConfirmed: isLeaderConfirmed,
      leaderConfirmedAt: isTeamMode && isLeaderConfirmed ? nowIso : undefined,
      telegramMessageId: targetMsgId,
      telegramChatId: targetChatId || incident.telegramChatId
    };
    rememberIncident(incidentId, updatedIncident);

    if (!targetChatId) {
      await persistPromise;
      return {
        ok: false,
        noChatId: true,
        error: 'Chưa cấu hình Telegram Chat ID người nhận thông báo.'
      };
    }

    const mentionHTML = formatTelegramMentionHTML(cleanAssigneeName, cleanUsername, assigneeTelegramUserId);
    const locationDisplay = escapeTelegramHTML(
      formatRoomLocation(updatedIncident.room, updatedIncident.lectureHall, updatedIncident.faculty)
    );
    const deviceDisplay = escapeTelegramHTML(
      updatedIncident.deviceName || 'Thiết bị phòng học'
    );
    const sevBadge = formatSeverityBadge(updatedIncident.severity);

    const pingText = isTeamMode
      ? `📣 <b>PHÂN CÔNG CÔNG VIỆC THEO NHÓM (${effectiveTeamSize} NGƯỜI)</b>\n` +
        `👑 <b>Trưởng nhóm nhận việc:</b> ${mentionHTML}\n` +
        `👥 <b>Quy mô nhóm:</b> ${effectiveTeamSize} người` +
        (cleanTeamMembers.length > 0
          ? `\n🤝 <b>Thành viên phối hợp:</b> ${escapeTelegramHTML(cleanTeamMembers.join(', '))}`
          : '') +
        `\n🔧 <b>Công việc / Thiết bị:</b> ${deviceDisplay}${updatedIncident.deviceSn && updatedIncident.deviceSn !== 'N/A' && updatedIncident.deviceSn !== 'PHÁT SINH' ? ` (SN: <code>${escapeTelegramHTML(updatedIncident.deviceSn)}</code>)` : ''}\n` +
        `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
        `⚠️ <b>Mức độ:</b> ${sevBadge}\n` +
        `👨‍💼 <b>Người giao việc:</b> ${escapeTelegramHTML(assignerName)}\n` +
        `👉 Mời Trưởng nhóm bấm <b>[👑 Trưởng nhóm Nhận Việc]</b> trên thẻ để xác nhận triển khai, và sau khi hoàn tất bấm <b>[📝 Trưởng nhóm Báo Cáo Hoàn Thành]</b> (hỗ trợ gửi văn bản hoặc ảnh nghiệm thu)!`
      : `📣 <b>PHÂN CÔNG XỬ LÝ SỰ CỐ</b>\n` +
        `👤 <b>Kỹ thuật viên được giao:</b> ${mentionHTML}\n` +
        `💻 <b>Thiết bị:</b> ${deviceDisplay}${updatedIncident.deviceSn && updatedIncident.deviceSn !== 'N/A' ? ` (SN: <code>${escapeTelegramHTML(updatedIncident.deviceSn)}</code>)` : ''}\n` +
        `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
        `⚠️ <b>Mức độ:</b> ${sevBadge}\n` +
        `👨‍💼 <b>Người phân công:</b> ${escapeTelegramHTML(assignerName)}\n` +
        `👉 Vui lòng kiểm tra và bấm <b>[🎉 Đã Khắc Phục Xong]</b> trên thẻ sự cố sau khi hoàn tất!`;

    // If we already know the message ID, edit card + send ping + persist Firestore in parallel!
    let cardResult: any;
    if (targetMsgId) {
      const [cRes] = await Promise.all([
        sendIncidentCard({
          incident: updatedIncident,
          eventType: 'accepted',
          chatId: targetChatId,
          technicianName: technicianDisplay
        }),
        telegramApi('sendMessage', {
          chat_id: targetChatId,
          reply_to_message_id: targetMsgId,
          parse_mode: 'HTML',
          text: pingText
        }),
        persistPromise
      ]);
      cardResult = cRes;
    } else {
      cardResult = await sendIncidentCard({
        incident: updatedIncident,
        eventType: 'accepted',
        chatId: targetChatId,
        technicianName: technicianDisplay
      });
      if (!cardResult.ok) {
        await persistPromise;
        return cardResult;
      }
      await Promise.all([
        telegramApi('sendMessage', {
          chat_id: targetChatId,
          ...(cardResult.messageId ? { reply_to_message_id: cardResult.messageId } : {}),
          parse_mode: 'HTML',
          text: pingText
        }),
        persistPromise
      ]);
    }

    if (!cardResult.ok) {
      return cardResult;
    }

    const replyToMsgId = cardResult.messageId || targetMsgId;

    return {
      ok: true,
      sentToChatId: targetChatId,
      messageId: replyToMsgId,
      assignedTo: technicianDisplay,
      assignmentMode: isTeamMode ? 'team' : 'individual',
      teamSize: effectiveTeamSize
    };
  }

  async function finalizeTelegramQrIncident(
    chatId: string,
    userId: string,
    session: QrReportSession,
    description: string,
    options?: {
      faultCondition?: string;
      faultNotes?: string;
    }
  ) {
    const db = getFirestoreDb();
    const nowIso = new Date().toISOString();
    const deviceName = session.selectedDevice?.name || 'Thiết bị';
    const deviceSn = session.selectedDevice?.serialNumber || 'N/A';
    const deviceId = session.selectedDevice?.id || 'custom';
    const assignedUser = (session.selectedDevice?.assignedUser || '').trim();
    const severity = session.severity || 'medium';
    const faculty = session.faculty || session.lectureHall || 'Phòng Cơ sở vật chất';
    const roomType = session.roomType || 'classroom';
    const cleanCondition = (options?.faultCondition ?? session.faultCondition ?? '').trim();
    const cleanNotes = (options?.faultNotes ?? '').trim();
    const finalDescription =
      description.trim() ||
      (cleanCondition && cleanNotes
        ? `${cleanCondition} — ${cleanNotes}`
        : cleanCondition || cleanNotes || 'Yêu cầu kỹ thuật viên kiểm tra trực tiếp');

    let createdIncidentId = `TG-${Date.now().toString().slice(-6)}`;

    const newIncidentDoc: Record<string, any> = {
      deviceId,
      deviceSn,
      deviceName,
      reporterName: session.reporterName || 'Cán Bộ Khoa / Giảng Đường',
      faculty,
      lectureHall: session.lectureHall || '',
      room: session.room,
      roomType,
      ...(assignedUser ? { assignedUser } : {}),
      severity,
      status: 'open',
      ...(cleanCondition ? { faultCondition: cleanCondition } : {}),
      description: finalDescription,
      reportedAt: nowIso,
      telegramBot: `@${botUsername}`,
      telegramSent: true
    };

    if (db) {
      try {
        const docRef = await addDoc(collection(db, 'incidents'), newIncidentDoc);
        createdIncidentId = docRef.id;

        if (deviceId && deviceId !== 'custom') {
          await updateDoc(doc(db, 'devices', deviceId), {
            status: 'damaged',
            updatedAt: nowIso
          });
        }
      } catch (err) {
        console.error('[Telegram] Failed creating incident in Firestore:', err);
      }
    }

    const targetTechChatId = resolveChatId();
    const alertTargetChat = targetTechChatId || chatId;

    const sendRes = await sendIncidentCard({
      incident: {
        ...newIncidentDoc,
        ...(cleanNotes ? { faultNotes: cleanNotes } : {}),
        id: createdIncidentId
      },
      eventType: 'new',
      chatId: alertTargetChat
    });

    // If reporter is in a private chat different from tech group, send them a clean confirmation
    if (String(alertTargetChat) !== String(chatId)) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `✅ <b>ĐÃ GỬI BÁO HỎNG THÀNH CÔNG!</b>\n\n` +
          `📍 <b>${roomType === 'department' ? 'Đơn vị / Phòng' : 'Vị trí'}:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(deviceName)}${deviceSn !== 'N/A' ? ` (SN: <code>${escapeTelegramHTML(deviceSn)}</code>)` : ''}\n` +
          (cleanCondition ? `⚠️ <b>Tình trạng:</b> ${escapeTelegramHTML(cleanCondition)}\n` : '') +
          (cleanNotes || !cleanCondition
            ? `📝 <b>Mô tả:</b> ${escapeTelegramHTML(cleanNotes || finalDescription)}\n`
            : '') +
          `\n🔔 Bộ phận kỹ thuật Phòng CSVC DUE đã nhận được thông báo và sẽ hỗ trợ trong thời gian sớm nhất!`
      });
    } else if (!sendRes.ok) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `Đã ghi nhận sự cố vào hệ thống DUE nhưng chưa gửi được tới nhóm kỹ thuật: ${sendRes.error}`
      });
    }

    qrSessions.delete(`${chatId}:${userId}`);
  }

  function getEquipmentPresetsForType(roomType: RoomLocationKind): readonly string[] {
    return roomType === 'department' ? STANDARD_DEPARTMENT_EQUIPMENT : STANDARD_ROOM_EQUIPMENT;
  }

  function getConditionPresetsForType(
    roomType: RoomLocationKind,
    deviceName?: string,
    category?: string
  ): readonly string[] {
    return getFaultConditionsForDevice({ deviceName, category, roomType }).conditions;
  }

  async function handleStartCommand(chatId: string, userId: string, from: any, startParam: string) {
    const decoded = decodeRoomStartParam(startParam);

    if (!decoded || !decoded.room) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `👋 <b>Xin chào! Đây là Bot Báo Hỏng Thiết Bị DUE (@${escapeTelegramHTML(botUsername)})</b>\n\n` +
          `📌 <b>Cách báo hỏng nhanh:</b>\n` +
          `1️⃣ Quét <b>Mã QR dán tại phòng học / phòng ban</b> bằng camera điện thoại để tự động nhận diện vị trí.\n` +
          `2️⃣ Hoặc nhắn nhanh theo cú pháp:\n` +
          `<code>/baohong [Phòng/Đơn vị] - [Thiết bị] - [Tình trạng] - [Mô tả (tùy chọn)]</code>\n` +
          `<i>Ví dụ: /baohong Phòng Đào tạo - Máy in - Đổ mực</i>\n\n` +
          `👥 <b>Giao công việc phát sinh theo nhóm (2/4/6 người):</b>\n` +
          `<code>/giaoviec [Vị trí] - [Nội dung công việc] - [Số người (2/4/6)]</code>\n` +
          `<i>Ví dụ: /giaoviec Hội trường A - Lắp đặt sân khấu &amp; âm thanh - 4</i>\n` +
          `Sau đó bấm <b>[👥 Giao nhóm]</b> để chỉ định <b>1 Trưởng nhóm</b> nhận việc &amp; báo cáo hoàn thành ngay trên bot.\n\n` +
          `👨‍🔧 <b>Kỹ thuật viên đăng ký nhận phân công:</b>\n` +
          `Nhắn <code>/dangky</code> trong nhóm để tự thêm tên &amp; @username vào nút phân công.\n\n` +
          `🔑 <b>Chat ID của cuộc trò chuyện này:</b> <code>${escapeTelegramHTML(chatId)}</code>`
      });
      return;
    }

    const devicesInRoom = await fetchDevicesInRoom(decoded.room, decoded.lectureHall);
    const canonicalRoom = devicesInRoom[0]?.room || formatRoomDisplay(decoded.room);
    const canonicalHall = decoded.lectureHall || devicesInRoom[0]?.lectureHall || '';
    const canonicalFaculty = devicesInRoom[0]?.faculty || canonicalHall || 'Phòng Cơ sở vật chất';
    const roomType = detectRoomLocationKind({
      room: canonicalRoom,
      lectureHall: canonicalHall,
      faculty: canonicalFaculty,
      roomType: decoded.roomType
    });

    const sessionKey = `${chatId}:${userId}`;
    qrSessions.set(sessionKey, {
      step: 'select_device',
      room: canonicalRoom,
      lectureHall: canonicalHall,
      faculty: canonicalFaculty,
      roomType,
      reporterName: getTelegramReporterName(from),
      devicesInRoom,
      createdAt: Date.now()
    });

    const buttons: Array<Array<{ text: string; callback_data: string }>> = [];

    // Standard equipment type presets for Department or Classroom in pairs
    const presets = getEquipmentPresetsForType(roomType);
    for (let i = 0; i < presets.length; i += 2) {
      const row: Array<{ text: string; callback_data: string }> = [];
      row.push({
        text: `🔧 ${presets[i]}`,
        callback_data: `qrdev:std:${i}`
      });
      if (presets[i + 1]) {
        row.push({
          text: `🔧 ${presets[i + 1]}`,
          callback_data: `qrdev:std:${i + 1}`
        });
      }
      buttons.push(row);
    }

    buttons.push([
      { text: '✏️ Loại khác (nhập tên thiết bị)', callback_data: 'qrdev:other' }
    ]);

    const locationHeader = formatRoomLocation(canonicalRoom, canonicalHall, canonicalFaculty);
    const titleBanner =
      roomType === 'department'
        ? `🏢 <b>BÁO HỎNG NHANH PHÒNG BAN - DUE</b>`
        : `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>`;

    await telegramApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `${titleBanner}\n\n` +
        `📍 <b>Vị trí đã định danh:</b> ${escapeTelegramHTML(locationHeader)}\n\n` +
        `👇 <b>Bước 1/3:</b> Chọn thiết bị gặp sự cố bên dưới:`,
      reply_markup: { inline_keyboard: buttons }
    });
  }

  async function handleCallbackQuery(callbackQuery: any) {
    const callbackId = callbackQuery.id;
    const data = String(callbackQuery.data || '');
    const msg = callbackQuery.message;
    const chatId = msg?.chat?.id ? String(msg.chat.id) : '';
    const messageId = msg?.message_id;
    const userId = callbackQuery.from?.id ? String(callbackQuery.from.id) : '';

    recordChatFromMessage(msg);

    // 1. Technician clicked [✅ Tiếp Nhận Xử Lý]
    if (data.startsWith('accept:')) {
      const incidentId = data.slice('accept:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      const nowIso = new Date().toISOString();

      // Dismiss button spinner immediately while loading/updating in parallel
      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: `⚙️ ${technicianName} đã tiếp nhận xử lý sự cố!`
      });

      let incident = await getIncidentById(incidentId);
      if (!incident) {
        incident = {
          id: incidentId,
          deviceName: 'Thiết bị phòng học',
          room: 'Phòng học DUE',
          reporterName: 'Cán Bộ Khoa / Giảng Đường',
          severity: 'low'
        };
      }

      const updatedIncident = {
        ...incident,
        acceptedBy: technicianName,
        acceptedAt: nowIso,
        telegramMessageId: messageId,
        telegramChatId: chatId
      };
      rememberIncident(incidentId, updatedIncident);

      const acceptedHTML = buildIncidentTelegramHTML(updatedIncident, 'accepted', {
        technicianName,
        timestamp: nowIso
      });

      await Promise.all([
        ackPromise,
        telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: acceptedHTML,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: getIncidentInlineKeyboard(incidentId, 'accepted', updatedIncident)
          }
        }),
        persistIncidentUpdate(incidentId, {
          status: 'in_progress',
          acceptedBy: technicianName,
          acceptedAt: nowIso,
          acceptanceNotes: `Đã tiếp nhận xử lý trực tiếp qua Telegram @${botUsername}`
        })
      ]);
      return;
    }

    // 1b. Team lead clicked [👤 Phân công tiếp nhận] or [👤 Phân công lại]
    if (data.startsWith('assignmenu:')) {
      const incidentId = data.slice('assignmenu:'.length).trim();
      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: 'Chọn kỹ thuật viên cần phân công'
      });
      const [, loadedIncident] = await Promise.all([
        loadConfigFromFirestore(),
        getIncidentById(incidentId)
      ]);
      const members = [...cachedTeamMembers];
      assignMenuSnapshots.set(`${chatId}:${incidentId}`, members);

      const incident = loadedIncident || {
        id: incidentId,
        deviceName: 'Thiết bị phòng học',
        room: 'Phòng học DUE',
        reporterName: 'Cán Bộ Khoa / Giảng Đường',
        severity: 'low'
      };

      const pickerRows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < members.length; i += 2) {
        const row: Array<{ text: string; callback_data: string }> = [];
        const m1 = members[i];
        row.push({
          text: `👤 ${m1.name}${m1.username ? ` (@${m1.username})` : ''}`.slice(0, 60),
          callback_data: `assign:${incidentId}:${i}`
        });
        if (members[i + 1]) {
          const m2 = members[i + 1];
          row.push({
            text: `👤 ${m2.name}${m2.username ? ` (@${m2.username})` : ''}`.slice(0, 60),
            callback_data: `assign:${incidentId}:${i + 1}`
          });
        }
        pickerRows.push(row);
      }

      pickerRows.push([
        { text: '✏️ Nhập tên / @username khác', callback_data: `assigncustom:${incidentId}` }
      ]);
      pickerRows.push([
        { text: '⬅️ Quay lại', callback_data: `assignback:${incidentId}` }
      ]);

      const locationDisplay = escapeTelegramHTML(
        formatRoomLocation(incident.room, incident.lectureHall, incident.faculty)
      );
      const deviceDisplay = escapeTelegramHTML(incident.deviceName || 'Thiết bị phòng học');
      const headerHint =
        members.length > 0
          ? `👇 <b>Chọn kỹ thuật viên phụ trách sự cố này:</b>`
          : `ℹ️ <i>Chưa có thành viên đăng ký (/dangky). Hãy bấm nút nhập tên hoặc thêm thành viên trong Cấu hình Bot trên Web:</i>`;

      await Promise.all([
        ackPromise,
        telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: 'HTML',
          text:
            `👤 <b>PHÂN CÔNG KỸ THUẬT VIÊN TIẾP NHẬN</b>\n\n` +
            `💻 <b>Thiết bị:</b> ${deviceDisplay}${incident.deviceSn && incident.deviceSn !== 'N/A' ? ` (SN: <code>${escapeTelegramHTML(incident.deviceSn)}</code>)` : ''}\n` +
            `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
            `⚠️ <b>Mức độ:</b> ${formatSeverityBadge(incident.severity)}\n\n` +
            headerHint,
          reply_markup: { inline_keyboard: pickerRows }
        })
      ]);
      return;
    }

    // 1c. Team lead selected a team member button [👤 Tên (@username)]
    if (data.startsWith('assign:')) {
      const rest = data.slice('assign:'.length);
      const lastColon = rest.lastIndexOf(':');
      const incidentId = lastColon !== -1 ? rest.slice(0, lastColon).trim() : rest.trim();
      const idx = lastColon !== -1 ? Number(rest.slice(lastColon + 1)) : -1;

      const snapshotList = assignMenuSnapshots.get(`${chatId}:${incidentId}`) || cachedTeamMembers;
      const member = idx >= 0 && idx < snapshotList.length ? snapshotList[idx] : null;
      if (!member) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Danh sách thành viên đã thay đổi, vui lòng bấm Phân công lại.'
        });
        return;
      }

      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: `✅ Đã phân công cho ${member.name}!`
      });

      const assignerName = getTelegramUserDisplayName(callbackQuery.from);
      assignMenuSnapshots.delete(`${chatId}:${incidentId}`);
      await Promise.all([
        ackPromise,
        assignIncidentAndNotify({
          incidentId,
          assigneeName: member.name,
          assigneeUsername: member.username,
          assigneeTelegramUserId: member.telegramUserId,
          assignerName,
          chatId,
          messageId,
          source: 'telegram'
        })
      ]);
      return;
    }

    // 1d. Team lead clicked [✏️ Nhập tên / @username khác]
    if (data.startsWith('assigncustom:')) {
      const incidentId = data.slice('assigncustom:'.length).trim();
      const assignerName = getTelegramUserDisplayName(callbackQuery.from);
      pendingAssignSessions.set(`${chatId}:${userId}`, {
        incidentId,
        chatId,
        messageId,
        assignerName,
        createdAt: Date.now()
      });

      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Hãy gửi tin nhắn tên và @username kỹ thuật viên!'
        }),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: messageId,
          parse_mode: 'HTML',
          text:
            `✏️ <b>Nhập tên kỹ thuật viên được phân công</b> (kèm <code>@username</code> nếu có)\n` +
            `<i>Ví dụ: Nguyễn Văn A @nguyenvana</i> hoặc <i>Trần Văn B</i>\n\n` +
            `Tin nhắn tiếp theo của bạn sẽ giao sự cố này, cập nhật biên bản sang <b>⚙️ TIẾP NHẬN XỬ LÝ</b> và tag thông báo trực tiếp tới người được giao.`
        })
      ]);
      return;
    }

    // 1e. Team lead clicked [⬅️ Quay lại] from assignment picker
    if (data.startsWith('assignback:')) {
      const incidentId = data.slice('assignback:'.length).trim();
      assignMenuSnapshots.delete(`${chatId}:${incidentId}`);
      const ackPromise = telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      const incident: IncidentTelegramPayload & {
        id: string;
        status?: string;
        telegramMessageId?: number;
        telegramChatId?: string;
      } = (await getIncidentById(incidentId)) || {
        id: incidentId,
        deviceName: 'Thiết bị phòng học',
        room: 'Phòng học DUE',
        reporterName: 'Cán Bộ Khoa / Giảng Đường',
        severity: 'low',
        status: 'open'
      };

      const incStatus = incident.status;
      const eventType: 'new' | 'accepted' | 'resolved' =
        incStatus === 'resolved'
          ? 'resolved'
          : incStatus === 'in_progress' || Boolean(incident.acceptedBy)
          ? 'accepted'
          : 'new';

      const restoredHTML = buildIncidentTelegramHTML(incident, eventType, {
        technicianName: eventType === 'resolved' ? incident.responderName : incident.acceptedBy,
        resolutionNotes: incident.resolutionNotes,
        timestamp:
          eventType === 'resolved'
            ? incident.resolvedAt || new Date()
            : eventType === 'accepted'
            ? incident.acceptedAt || new Date()
            : incident.reportedAt || new Date()
      });

      await Promise.all([
        ackPromise,
        telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: restoredHTML,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: getIncidentInlineKeyboard(incidentId, eventType, incident)
          }
        })
      ]);
      return;
    }

    // 1f. Manager clicked [👥 Giao nhóm (2/4/6 người)]
    if (data.startsWith('teammenu:')) {
      const incidentId = data.slice('teammenu:'.length).trim();
      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: 'Chọn quy mô nhóm (2/4/6 người) và 1 Trưởng nhóm'
      });
      const [, existingIncident] = await Promise.all([
        loadConfigFromFirestore(),
        getIncidentById(incidentId)
      ]);
      const members = [...cachedTeamMembers];
      const initialSize =
        existingIncident?.teamSize && existingIncident.teamSize >= 2
          ? existingIncident.teamSize
          : 4;

      const draft: TeamDraftSession = {
        incidentId,
        chatId,
        messageId,
        assignerName: getTelegramUserDisplayName(callbackQuery.from),
        teamSize: initialSize,
        selectedMemberIndices: [],
        membersSnapshot: members,
        createdAt: Date.now()
      };
      teamDraftSessions.set(`${chatId}:${incidentId}`, draft);
      await Promise.all([ackPromise, renderTeamPickerMessage(draft)]);
      return;
    }

    // 1g. Manager changed team size [2/4/6/8 người]
    if (data.startsWith('teamsize:')) {
      const rest = data.slice('teamsize:'.length);
      const lastColon = rest.lastIndexOf(':');
      const incidentId = lastColon !== -1 ? rest.slice(0, lastColon).trim() : '';
      const sz = lastColon !== -1 ? Number(rest.slice(lastColon + 1)) : 4;
      const draftKey = `${chatId}:${incidentId}`;
      const draft = teamDraftSessions.get(draftKey);
      if (!draft) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên chọn nhóm đã hết hạn, vui lòng bấm [👥 Giao nhóm] lại.'
        });
        return;
      }
      draft.teamSize = Math.min(20, Math.max(2, sz || 4));
      draft.createdAt = Date.now();
      teamDraftSessions.set(draftKey, draft);
      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: `Đã chọn nhóm ${draft.teamSize} người`
        }),
        renderTeamPickerMessage(draft)
      ]);
      return;
    }

    // 1h. Manager selected 1 Team Leader [👑 Tên]
    if (data.startsWith('teamlead:')) {
      const rest = data.slice('teamlead:'.length);
      const lastColon = rest.lastIndexOf(':');
      const incidentId = lastColon !== -1 ? rest.slice(0, lastColon).trim() : '';
      const idx = lastColon !== -1 ? Number(rest.slice(lastColon + 1)) : -1;
      const draftKey = `${chatId}:${incidentId}`;
      const draft = teamDraftSessions.get(draftKey);
      if (!draft || idx < 0 || idx >= draft.membersSnapshot.length) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên chọn nhóm đã hết hạn, vui lòng bấm [👥 Giao nhóm] lại.'
        });
        return;
      }
      draft.leaderIndex = idx;
      draft.selectedMemberIndices = draft.selectedMemberIndices.filter(i => i !== idx);
      draft.createdAt = Date.now();
      teamDraftSessions.set(draftKey, draft);
      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: `👑 Trưởng nhóm: ${draft.membersSnapshot[idx].name}`
        }),
        renderTeamPickerMessage(draft)
      ]);
      return;
    }

    // 1i. Manager clicked [🔄 Đổi Trưởng nhóm]
    if (data.startsWith('teamleadreset:')) {
      const incidentId = data.slice('teamleadreset:'.length).trim();
      const draftKey = `${chatId}:${incidentId}`;
      const draft = teamDraftSessions.get(draftKey);
      if (!draft) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên chọn nhóm đã hết hạn, vui lòng mở lại.'
        });
        return;
      }
      draft.leaderIndex = undefined;
      draft.selectedMemberIndices = [];
      draft.createdAt = Date.now();
      teamDraftSessions.set(draftKey, draft);
      await Promise.all([
        telegramApi('answerCallbackQuery', { callback_query_id: callbackId }),
        renderTeamPickerMessage(draft)
      ]);
      return;
    }

    // 1j. Manager toggled a supporting team member [⬜/☑️ Tên]
    if (data.startsWith('teammem:')) {
      const rest = data.slice('teammem:'.length);
      const lastColon = rest.lastIndexOf(':');
      const incidentId = lastColon !== -1 ? rest.slice(0, lastColon).trim() : '';
      const idx = lastColon !== -1 ? Number(rest.slice(lastColon + 1)) : -1;
      const draftKey = `${chatId}:${incidentId}`;
      const draft = teamDraftSessions.get(draftKey);
      if (!draft || idx < 0 || idx >= draft.membersSnapshot.length) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên chọn nhóm đã hết hạn, vui lòng mở lại.'
        });
        return;
      }
      if (draft.selectedMemberIndices.includes(idx)) {
        draft.selectedMemberIndices = draft.selectedMemberIndices.filter(i => i !== idx);
      } else {
        draft.selectedMemberIndices = [...draft.selectedMemberIndices, idx];
      }
      draft.createdAt = Date.now();
      teamDraftSessions.set(draftKey, draft);
      await Promise.all([
        telegramApi('answerCallbackQuery', { callback_query_id: callbackId }),
        renderTeamPickerMessage(draft)
      ]);
      return;
    }

    // 1k. Manager confirmed team assignment [✅ Xác Nhận Giao Nhóm]
    if (data.startsWith('teamconfirm:')) {
      const incidentId = data.slice('teamconfirm:'.length).trim();
      const draftKey = `${chatId}:${incidentId}`;
      const draft = teamDraftSessions.get(draftKey);
      if (!draft || draft.leaderIndex === undefined || !draft.membersSnapshot[draft.leaderIndex]) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Vui lòng chọn 1 Trưởng nhóm trước khi xác nhận.'
        });
        return;
      }
      const leader = draft.membersSnapshot[draft.leaderIndex];
      const memberNames = draft.selectedMemberIndices
        .filter(i => i !== draft.leaderIndex && draft.membersSnapshot[i])
        .map(i => draft.membersSnapshot[i].name);

      teamDraftSessions.delete(draftKey);
      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: `✅ Đã giao nhóm ${draft.teamSize} người cho Trưởng nhóm ${leader.name}!`
        }),
        assignIncidentAndNotify({
          incidentId,
          assigneeName: leader.name,
          assigneeUsername: leader.username,
          assigneeTelegramUserId: leader.telegramUserId,
          assignerName: draft.assignerName,
          chatId,
          messageId,
          source: 'telegram',
          assignmentMode: 'team',
          teamSize: Math.max(draft.teamSize, memberNames.length + 1),
          teamMembers: memberNames,
          leaderConfirmed: false
        })
      ]);
      return;
    }

    // 1l. Manager wants to type Team Leader + Members manually
    if (data.startsWith('teamcustom:')) {
      const incidentId = data.slice('teamcustom:'.length).trim();
      const draft = teamDraftSessions.get(`${chatId}:${incidentId}`);
      const teamSize = draft?.teamSize || 4;
      const assignerName = getTelegramUserDisplayName(callbackQuery.from);

      pendingAssignSessions.set(`${chatId}:${userId}`, {
        incidentId,
        chatId,
        messageId,
        assignerName,
        mode: 'team',
        teamSize,
        createdAt: Date.now()
      });

      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Hãy gửi tin nhắn tên Trưởng nhóm và thành viên!'
        }),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: messageId,
          parse_mode: 'HTML',
          text:
            `👥 <b>Nhập Trưởng nhóm &amp; Thành viên (Nhóm ${teamSize} người)</b>\n` +
            `Cú pháp: <code>Tên Trưởng nhóm @username - Thành viên 1, Thành viên 2, ...</code>\n` +
            `<i>Ví dụ: Nguyễn Văn A @vana - Trần Văn B, Lê Văn C, Phạm Văn D</i>\n` +
            `<i>(Hoặc chỉ cần nhập tên Trưởng nhóm @username nếu để Trưởng nhóm tự chọn người)</i>`
        })
      ]);
      return;
    }

    // 1m. Team Leader clicked [👑 Trưởng nhóm Nhận Việc]
    if (data.startsWith('leadaccept:')) {
      const incidentId = data.slice('leadaccept:'.length).trim();
      const actorDisplay = getTelegramUserDisplayName(callbackQuery.from);
      const actorPlainName =
        [callbackQuery.from?.first_name, callbackQuery.from?.last_name].filter(Boolean).join(' ').trim() ||
        (callbackQuery.from?.username ? `@${callbackQuery.from.username}` : actorDisplay);
      const actorUsername = normalizeTelegramUsername(callbackQuery.from?.username);
      const actorTgId = callbackQuery.from?.id ? String(callbackQuery.from.id) : undefined;
      const nowIso = new Date().toISOString();

      // Immediately acknowledge click so button spinner stops instantly
      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: `👑 Trưởng nhóm đã xác nhận nhận việc!`
      });

      const incident = (await getIncidentById(incidentId)) || {
        id: incidentId,
        deviceName: 'Công việc phát sinh',
        room: 'Cơ sở DUE',
        reporterName: 'Phòng Cơ sở vật chất',
        severity: 'medium'
      };

      const teamSize = Math.max(2, Number(incident.teamSize) || 2);
      const leadName = incident.teamLeadName || actorPlainName;
      const leadUsername = incident.teamLeadUsername || actorUsername || undefined;
      const leadTgId = incident.teamLeadTelegramUserId || actorTgId;

      const updatedIncident: IncidentTelegramPayload & { id: string; telegramMessageId?: number; telegramChatId?: string } = {
        ...incident,
        id: incidentId,
        assignmentMode: 'team',
        teamSize,
        teamLeadName: leadName,
        teamLeadUsername: leadUsername,
        teamLeadTelegramUserId: leadTgId,
        leaderConfirmed: true,
        leaderConfirmedAt: nowIso,
        acceptedBy: incident.acceptedBy || actorDisplay,
        acceptedAt: incident.acceptedAt || nowIso,
        telegramMessageId: messageId,
        telegramChatId: chatId
      };
      rememberIncident(incidentId, updatedIncident);

      const acceptedHTML = buildIncidentTelegramHTML(updatedIncident, 'accepted', {
        technicianName: updatedIncident.acceptedBy || actorDisplay,
        timestamp: nowIso
      });

      await Promise.all([
        ackPromise,
        telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: acceptedHTML,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: getIncidentInlineKeyboard(incidentId, 'accepted', updatedIncident)
          }
        }),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: messageId,
          parse_mode: 'HTML',
          text:
            `✅ <b>TRƯỞNG NHÓM ĐÃ XÁC NHẬN NHẬN VIỆC!</b>\n` +
            `👑 <b>Người xác nhận:</b> ${formatTelegramMentionHTML(actorPlainName, actorUsername, actorTgId)}\n` +
            `👥 <b>Nhóm thực hiện:</b> ${teamSize} người` +
            (updatedIncident.teamMembers && updatedIncident.teamMembers.length > 0
              ? ` (${escapeTelegramHTML(updatedIncident.teamMembers.join(', '))})`
              : '') +
            `\n👉 Sau khi nhóm hoàn thành công việc, Trưởng nhóm bấm nút <b>[📝 Trưởng nhóm Báo Cáo Hoàn Thành]</b> ngay trên thẻ công việc (có thể gửi kèm ảnh nghiệm thu).`
        }),
        persistIncidentUpdate(incidentId, {
          status: 'in_progress',
          assignmentMode: 'team',
          teamSize,
          teamLeadName: leadName,
          ...(leadUsername ? { teamLeadUsername: leadUsername } : {}),
          ...(leadTgId ? { teamLeadTelegramUserId: leadTgId } : {}),
          leaderConfirmed: true,
          leaderConfirmedAt: nowIso,
          acceptedBy: incident.acceptedBy || actorDisplay,
          acceptedAt: incident.acceptedAt || nowIso,
          repairHistory: arrayUnion({
            id: `hist-${Date.now()}`,
            timestamp: nowIso,
            action: `Trưởng nhóm xác nhận nhận việc (Nhóm ${teamSize} người)`,
            actor: actorDisplay,
            notes: `Trưởng nhóm đã nhận việc trên Telegram và bắt đầu triển khai cùng nhóm`
          })
        })
      ]);
      return;
    }

    // 1n. Team Leader clicked [📝 Trưởng nhóm Báo Cáo Hoàn Thành]
    if (data.startsWith('leadreport:')) {
      const incidentId = data.slice('leadreport:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      pendingNoteSessions.set(`${chatId}:${userId}`, {
        incidentId,
        chatId,
        messageId,
        technicianName,
        isTeamLeaderReport: true,
        createdAt: Date.now()
      });

      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Hãy gửi báo cáo hoàn thành (văn bản hoặc ảnh kèm chú thích)!'
        }),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: messageId,
          parse_mode: 'HTML',
          text:
            `📝 <b>TRƯỞNG NHÓM BÁO CÁO HOÀN THÀNH CÔNG VIỆC</b>\n` +
            `Hãy gửi tin nhắn báo cáo kết quả thực hiện của nhóm (có thể gửi <b>văn bản</b> hoặc <b>ảnh nghiệm thu kèm chú thích</b>).\n` +
            `<i>Ví dụ: Đã hoàn thành lắp đặt âm thanh &amp; sân khấu Hội trường A, nhóm 4 người (A, B, C, D), đã bàn giao vận hành ổn định.</i>\n\n` +
            `✅ Tin nhắn tiếp theo của bạn sẽ tự động đóng công việc sang trạng thái <b>🟢 ĐÃ HOÀN THÀNH</b> và đồng bộ về Hệ thống Quản lý Thiết bị DUE.`
        })
      ]);
      return;
    }

    // 2. Technician clicked [🎉 Đã Khắc Phục Xong]
    if (data.startsWith('resolve:')) {
      const incidentId = data.slice('resolve:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      const nowIso = new Date().toISOString();
      const defaultNotes = 'Đã kiểm tra và khắc phục sự cố, thiết bị hoạt động bình thường';

      const ackPromise = telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: '✅ Đã đánh dấu sự cố khắc phục hoàn tất!'
      });

      let incident = await getIncidentById(incidentId);
      if (!incident) {
        incident = {
          id: incidentId,
          deviceName: 'Thiết bị phòng học',
          room: 'Phòng học DUE',
          reporterName: 'Cán Bộ Khoa / Giảng Đường',
          severity: 'low'
        };
      }

      const resolvedIncident = {
        ...incident,
        responderName: technicianName,
        resolvedAt: nowIso,
        resolutionNotes: defaultNotes,
        telegramMessageId: messageId,
        telegramChatId: chatId
      };
      rememberIncident(incidentId, resolvedIncident);

      const resolvedHTML = buildIncidentTelegramHTML(resolvedIncident, 'resolved', {
        technicianName,
        resolutionNotes: defaultNotes,
        timestamp: nowIso
      });

      await Promise.all([
        ackPromise,
        telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          text: resolvedHTML,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '📝 Nhập chi tiết kết quả xử lý', callback_data: `note:${incidentId}` }]
            ]
          }
        }),
        persistIncidentUpdate(
          incidentId,
          {
            status: 'resolved',
            resolvedAt: nowIso,
            responderName: technicianName,
            resolutionNotes: defaultNotes
          },
          incident.deviceSn,
          true
        )
      ]);
      return;
    }

    // 3. Technician wants to add detailed resolution notes after resolving
    if (data.startsWith('note:')) {
      const incidentId = data.slice('note:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      pendingNoteSessions.set(`${chatId}:${userId}`, {
        incidentId,
        chatId,
        messageId,
        technicianName,
        createdAt: Date.now()
      });

      await Promise.all([
        telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Hãy gửi tin nhắn mô tả kết quả xử lý!'
        }),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: messageId,
          parse_mode: 'HTML',
          text:
            `📝 <b>Nhập kết quả xử lý chi tiết</b> (Ví dụ: <i>Đã thay cáp tín hiệu HDMI và kiểm tra máy chiếu hoạt động bình thường</i>).\n` +
            `Tin nhắn tiếp theo của bạn sẽ được cập nhật trực tiếp vào biên bản sự cố trên Telegram &amp; Hệ thống DUE.`
        })
      ]);
      return;
    }

    // 4. QR Wizard: Device Selection -> Custom Input or Select Fault Condition
    if (data.startsWith('qrdev:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR.'
        });
        return;
      }

      const parts = data.split(':');
      const titleBanner =
        session.roomType === 'department'
          ? `🏢 <b>BÁO HỎNG NHANH PHÒNG BAN - DUE</b>`
          : `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>`;

      if (parts[1] === 'other') {
        session.step = 'enter_custom_device';
        qrSessions.set(sessionKey, session);

        await telegramApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: 'HTML',
          text:
            `${titleBanner}\n\n` +
            `📍 <b>Vị trí đã định danh:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))}\n\n` +
            `✏️ <b>Vui lòng nhắn tên thiết bị cần báo hỏng</b>\n` +
            `<i>Ví dụ: Máy hủy tài liệu, Điện thoại bàn, Bộ lưu điện UPS...</i>`
        });

        await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
        return;
      }

      if (parts[1] === 'idx') {
        const dev = session.devicesInRoom[Number(parts[2])];
        if (dev) {
          session.selectedDevice = {
            id: dev.id,
            name: dev.name,
            serialNumber: dev.serialNumber,
            assignedUser: dev.assignedUser
          };
        }
      } else if (parts[1] === 'std') {
        const presets = getEquipmentPresetsForType(session.roomType);
        const stdName = presets[Number(parts[2])] || 'Thiết bị';
        session.selectedDevice = { id: 'custom', name: stdName, serialNumber: 'N/A' };
      }

      session.step = 'select_condition';
      qrSessions.set(sessionKey, session);

      const conditions = getConditionPresetsForType(
        session.roomType,
        session.selectedDevice?.name
      );

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `${titleBanner}\n\n` +
          `📍 <b>Vị trí đã định danh:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n\n` +
          `👇 <b>Bước 2/3:</b> Chọn <b>tình trạng hư hỏng</b> bên dưới (hoặc gõ trực tiếp mô tả sự cố):`,
        reply_markup: {
          inline_keyboard: conditions.map((cond, idx) => [
            { text: `${cond.includes('Đổ mực') ? '🖨️' : '⚠️'} ${cond}`, callback_data: `qrcond:${idx}` }
          ])
        }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 4b. QR Wizard: Fault Condition Selection -> Choose Severity & Send Immediately (or type optional notes)
    if (data.startsWith('qrcond:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR.'
        });
        return;
      }

      const condIdx = Number(data.slice('qrcond:'.length));
      const conditions = getConditionPresetsForType(
        session.roomType,
        session.selectedDevice?.name
      );
      session.faultCondition = conditions[condIdx] || 'Sự cố khác';
      session.step = 'confirm_or_describe';
      qrSessions.set(sessionKey, session);

      const titleBanner =
        session.roomType === 'department'
          ? `🏢 <b>BÁO HỎNG NHANH PHÒNG BAN - DUE</b>`
          : `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>`;

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `${titleBanner}\n\n` +
          `📍 <b>Vị trí:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n` +
          `⚠️ <b>Tình trạng:</b> ${escapeTelegramHTML(session.faultCondition)}\n\n` +
          `👇 <b>Bước 3/3:</b> Chọn mức độ để <b>GỬI NGAY (không cần nhập mô tả)</b>, hoặc nhắn thêm mô tả chi tiết rồi gửi:`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: '⚪ Thấp · Gửi ngay', callback_data: 'qrsend:low' },
              { text: '🟡 Trung bình · Gửi ngay', callback_data: 'qrsend:medium' }
            ],
            [
              { text: '🔴 Cao · Gửi ngay', callback_data: 'qrsend:high' },
              { text: '🚨 Khẩn cấp · Gửi ngay', callback_data: 'qrsend:urgent' }
            ]
          ]
        }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 4c. QR Wizard: Instant Send with Chosen Severity (no description required)
    if (data.startsWith('qrsend:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR.'
        });
        return;
      }

      const sev = data.slice('qrsend:'.length) as 'low' | 'medium' | 'high' | 'urgent';
      session.severity = ['low', 'medium', 'high', 'urgent'].includes(sev) ? sev : 'medium';
      const conditionText = session.faultCondition || 'Cần kiểm tra thiết bị';

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: '🚀 Đang gửi báo cáo sự cố...'
      });

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `✅ <b>Đã tiếp nhận thông tin báo hỏng!</b>\n` +
          `📍 ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))} — ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n` +
          `⚠️ ${escapeTelegramHTML(conditionText)} (${formatSeverityBadge(session.severity)})`
      });

      await finalizeTelegramQrIncident(chatId, userId, session, conditionText, {
        faultCondition: conditionText
      });
      return;
    }

    // 5. Legacy QR Wizard: Severity Selection (kept for older inline messages)
    if (data.startsWith('qrsev:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR.'
        });
        return;
      }

      const sev = data.slice('qrsev:'.length) as 'low' | 'medium' | 'high' | 'urgent';
      session.severity = ['low', 'medium', 'high', 'urgent'].includes(sev) ? sev : 'medium';
      session.step = 'describe_fault';
      qrSessions.set(sessionKey, session);

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>\n\n` +
          `📍 <b>Vị trí:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n\n` +
          `👇 <b>Bước 3/3:</b> Chọn nhanh tình trạng lỗi bên dưới <b>HOẶC gõ trực tiếp mô tả sự cố rồi gửi</b>:`,
        reply_markup: {
          inline_keyboard: getConditionPresetsForType(
            session.roomType,
            session.selectedDevice?.name
          ).map((fault, idx) => [
            { text: `⚠️ ${fault}`, callback_data: `qrfault:${idx}` }
          ])
        }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 6. Legacy QR Wizard: Quick Fault Button
    if (data.startsWith('qrfault:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR.'
        });
        return;
      }

      const idx = Number(data.slice('qrfault:'.length));
      const dynamicConditions = getConditionPresetsForType(
        session.roomType,
        session.selectedDevice?.name
      );
      const faultDesc =
        dynamicConditions[idx] || QUICK_FAULTS[idx] || 'Thiết bị gặp sự cố cần kiểm tra';
      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: '🚀 Đang gửi báo cáo sự cố...'
      });

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `✅ <b>Đã tiếp nhận thông tin báo hỏng!</b>\n` +
          `📍 ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))} — ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n` +
          `⚠️ ${escapeTelegramHTML(faultDesc)}`
      });

      await finalizeTelegramQrIncident(chatId, userId, session, faultDesc, {
        faultCondition: faultDesc
      });
      return;
    }

    await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
  }

  async function handleTextMessage(msg: any) {
    const chatId = String(msg.chat.id);
    const userId = String(msg.from?.id || chatId);
    const text = sanitizePlainText(msg.text, 1000);
    if (!text) return;

    const sessionKey = `${chatId}:${userId}`;

    // Clean expired sessions (>15 min)
    const now = Date.now();
    for (const [k, s] of qrSessions.entries()) {
      if (now - s.createdAt > 15 * 60 * 1000) qrSessions.delete(k);
    }
    for (const [k, s] of pendingNoteSessions.entries()) {
      if (now - s.createdAt > 15 * 60 * 1000) pendingNoteSessions.delete(k);
    }
    for (const [k, s] of pendingAssignSessions.entries()) {
      if (now - s.createdAt > 15 * 60 * 1000) pendingAssignSessions.delete(k);
    }
    for (const [k, s] of teamDraftSessions.entries()) {
      if (now - s.createdAt > 15 * 60 * 1000) teamDraftSessions.delete(k);
    }

    // If this is a photo-only/photo-caption message, only process when user has an active completion report session
    if (msg.hasPhotoAttachment && !pendingNoteSessions.has(sessionKey)) {
      return;
    }

    // Command: /start [payload]
    if (text.startsWith('/start')) {
      const startParam = text.replace(/^\/start(@\S+)?/i, '').trim();
      await handleStartCommand(chatId, userId, msg.from, startParam);
      return;
    }

    // Command: /id
    if (text.startsWith('/id')) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: `🔑 <b>Chat ID của cuộc trò chuyện này:</b> <code>${escapeTelegramHTML(chatId)}</code>`
      });
      return;
    }

    // Command: /dangky [optional custom Name @username]
    if (text.toLowerCase().startsWith('/dangky')) {
      const argText = text.replace(/^\/dangky(@\S+)?/i, '').trim();
      const usernameMatch = argText.match(/@([A-Za-z0-9_]{3,})/);
      const parsedUsername = usernameMatch ? usernameMatch[1] : msg.from?.username || '';
      const parsedName = argText
        ? argText.replace(/@[A-Za-z0-9_]+/g, '').trim()
        : [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim();
      const finalName =
        parsedName || (parsedUsername ? `@${parsedUsername}` : `Kỹ thuật viên #${userId}`);

      const { member } = await upsertTeamMember({
        name: finalName,
        username: parsedUsername,
        telegramUserId: msg.from?.id ? String(msg.from.id) : undefined
      });

      await telegramApi('sendMessage', {
        chat_id: chatId,
        reply_to_message_id: msg.message_id,
        parse_mode: 'HTML',
        text:
          `✅ Đã thêm ${formatTelegramMentionHTML(member.name, member.username, member.telegramUserId)} vào danh sách <b>Thành viên nhóm cho nút Phân công tiếp nhận</b>!\n` +
          `Từ giờ khi có sự cố mới hoặc công việc nhóm, quản trị viên có thể chọn tên bạn làm kỹ thuật viên hoặc Trưởng nhóm ngay trên Telegram &amp; Web.`
      });
      return;
    }

    // Command: /giaoviec [Vị trí] - [Nội dung công việc] - [Số người (tùy chọn)]
    if (text.toLowerCase().startsWith('/giaoviec')) {
      const content = text.replace(/^\/giaoviec(@\S+)?/i, '').trim();
      const parts = content.split(/[-|]/).map(s => s.trim()).filter(Boolean);
      if (parts.length < 2) {
        await telegramApi('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            `👥 <b>CÚ PHÁP TẠO &amp; GIAO CÔNG VIỆC PHÁT SINH THEO NHÓM:</b>\n\n` +
            `<code>/giaoviec [Vị trí] - [Nội dung công việc] - [Số người (2/4/6)]</code>\n\n` +
            `<i>Ví dụ 1:</i> <code>/giaoviec Hội trường A - Lắp đặt sân khấu &amp; âm thanh - 6</code>\n` +
            `<i>Ví dụ 2:</i> <code>/giaoviec Khu Giảng đường B - Di dời 10 bộ máy tính phòng máy - 4</code>\n\n` +
            `Sau khi tạo thẻ công việc, hãy bấm nút <b>[👥 Giao nhóm (2/4/6 người)]</b> để chỉ định <b>1 Trưởng nhóm</b> nhận việc và báo cáo hoàn thành.`
        });
        return;
      }

      const locationPart = parts[0];
      let parsedTeamSize = 4;
      let taskParts = parts.slice(1);
      const lastPart = taskParts[taskParts.length - 1];
      const sizeMatch = lastPart?.match(/^(\d{1,2})\s*(người|nguoi|tv|nhóm|nhom)?$/i);
      if (sizeMatch && taskParts.length >= 2) {
        parsedTeamSize = Math.min(20, Math.max(2, Number(sizeMatch[1]) || 4));
        taskParts = taskParts.slice(0, -1);
      }
      const taskContent = taskParts.join(' - ').trim() || 'Công việc phát sinh theo nhóm';
      const nowIso = new Date().toISOString();
      const creatorName = getTelegramReporterName(msg.from);
      const db = getFirestoreDb();

      const newTaskDoc: Record<string, any> = {
        deviceId: 'adhoc-team-task',
        deviceSn: 'PHÁT SINH',
        deviceName: `Công việc phát sinh (Nhóm ${parsedTeamSize} người)`,
        reporterName: creatorName,
        faculty: 'Phòng Cơ sở vật chất',
        lectureHall: '',
        room: locationPart,
        roomType: detectRoomLocationKind({ room: locationPart }),
        severity: 'high',
        status: 'open',
        faultCondition: `Công việc phát sinh — Cần nhóm ${parsedTeamSize} người`,
        description: taskContent,
        reportedAt: nowIso,
        assignmentMode: 'team',
        teamSize: parsedTeamSize,
        leaderConfirmed: false,
        telegramBot: `@${botUsername}`,
        telegramSent: true
      };

      let createdIncidentId = `TASK-${Date.now().toString().slice(-6)}`;
      let saveTaskPromise: Promise<any> = Promise.resolve();
      if (db) {
        const newDocRef = doc(collection(db, 'incidents'));
        createdIncidentId = newDocRef.id;
        saveTaskPromise = setDoc(newDocRef, newTaskDoc).catch(err => {
          console.error('[Telegram] Failed creating ad-hoc team task in Firestore:', err);
        });
      }

      const targetTechChatId = resolveChatId() || chatId;
      rememberIncident(createdIncidentId, { ...newTaskDoc, id: createdIncidentId });

      const tasks: Array<Promise<any>> = [
        saveTaskPromise,
        sendIncidentCard({
          incident: {
            ...newTaskDoc,
            id: createdIncidentId
          },
          eventType: 'new',
          chatId: targetTechChatId
        })
      ];

      if (String(targetTechChatId) !== String(chatId)) {
        tasks.push(
          telegramApi('sendMessage', {
            chat_id: chatId,
            parse_mode: 'HTML',
            text:
              `✅ Đã tạo công việc phát sinh <b>nhóm ${parsedTeamSize} người</b> tại <b>${escapeTelegramHTML(locationPart)}</b> và gửi tới nhóm kỹ thuật!\n` +
              `👉 Vào nhóm bấm <b>[👥 Giao nhóm (2/4/6 người)]</b> để chỉ định 1 Trưởng nhóm nhận việc.`
          })
        );
      }
      await Promise.all(tasks);
      return;
    }

    // Pending custom technician / team assignment
    const pendingAssign = pendingAssignSessions.get(sessionKey);
    if (pendingAssign && !text.startsWith('/')) {
      pendingAssignSessions.delete(sessionKey);
      if (pendingAssign.mode === 'team') {
        const [leaderSegment, ...memberSegments] = text.split(/[-|]/).map(s => s.trim()).filter(Boolean);
        const leaderRaw = leaderSegment || text;
        const usernameMatch = leaderRaw.match(/@([A-Za-z0-9_]{3,})/);
        const parsedUsername = usernameMatch ? usernameMatch[1] : '';
        const parsedLeaderName = leaderRaw.replace(/@[A-Za-z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
        const finalLeaderName = parsedLeaderName || (parsedUsername ? `@${parsedUsername}` : leaderRaw);
        const parsedMembers = memberSegments
          .join(', ')
          .split(/[,;]+/)
          .map(s => s.trim())
          .filter(Boolean);

        await assignIncidentAndNotify({
          incidentId: pendingAssign.incidentId,
          assigneeName: finalLeaderName,
          assigneeUsername: parsedUsername || undefined,
          assignerName: pendingAssign.assignerName,
          chatId: pendingAssign.chatId,
          messageId: pendingAssign.messageId,
          source: 'telegram',
          assignmentMode: 'team',
          teamSize: Math.max(pendingAssign.teamSize || 4, parsedMembers.length + 1),
          teamMembers: parsedMembers,
          leaderConfirmed: false
        });
        return;
      }

      const usernameMatch = text.match(/@([A-Za-z0-9_]{3,})/);
      const parsedUsername = usernameMatch ? usernameMatch[1] : '';
      const parsedName = text.replace(/@[A-Za-z0-9_]+/g, '').replace(/\s+/g, ' ').trim();
      const finalName = parsedName || (parsedUsername ? `@${parsedUsername}` : text);

      await assignIncidentAndNotify({
        incidentId: pendingAssign.incidentId,
        assigneeName: finalName,
        assigneeUsername: parsedUsername || undefined,
        assignerName: pendingAssign.assignerName,
        chatId: pendingAssign.chatId,
        messageId: pendingAssign.messageId,
        source: 'telegram'
      });
      return;
    }

    // Pending technician / Team Leader resolution report update
    const pendingNote = pendingNoteSessions.get(sessionKey);
    if (pendingNote && !text.startsWith('/')) {
      pendingNoteSessions.delete(sessionKey);
      const incident = await getIncidentById(pendingNote.incidentId);
      const nowIso = new Date().toISOString();
      const finalReportText = msg.hasPhotoAttachment
        ? text === '[Đính kèm ảnh nghiệm thu trên Telegram]'
          ? 'Đã hoàn thành công việc (đính kèm ảnh nghiệm thu trên Telegram)'
          : `${text} (kèm ảnh nghiệm thu trên Telegram)`
        : text;

      const resolvePayload: Record<string, any> = {
        status: 'resolved',
        resolutionNotes: finalReportText,
        responderName: pendingNote.technicianName,
        resolvedAt: incident?.resolvedAt || nowIso,
        repairHistory: arrayUnion({
          id: `hist-${Date.now()}`,
          timestamp: nowIso,
          action: pendingNote.isTeamLeaderReport
            ? `Trưởng nhóm báo cáo hoàn thành (Nhóm ${incident?.teamSize || 2} người)`
            : 'Cập nhật kết quả hoàn thành trên Telegram',
          actor: pendingNote.technicianName,
          notes: finalReportText
        })
      };

      if (pendingNote.isTeamLeaderReport || incident?.assignmentMode === 'team') {
        resolvePayload.leaderConfirmed = true;
        resolvePayload.leaderConfirmedAt = incident?.leaderConfirmedAt || nowIso;
      }

      const tasks: Array<Promise<any>> = [
        persistIncidentUpdate(
          pendingNote.incidentId,
          resolvePayload,
          incident?.deviceSn,
          true
        ),
        telegramApi('sendMessage', {
          chat_id: chatId,
          reply_to_message_id: msg.message_id,
          parse_mode: 'HTML',
          text: pendingNote.isTeamLeaderReport
            ? `✅ <b>Đã ghi nhận báo cáo hoàn thành của Trưởng nhóm!</b>\nTrạng thái công việc đã chuyển sang <b>🟢 ĐÃ HOÀN THÀNH</b> và đồng bộ về Hệ thống Quản lý Thiết bị DUE.`
            : `✅ Đã cập nhật kết quả xử lý vào biên bản sự cố &amp; đồng bộ về Hệ thống Quản lý Thiết bị DUE!`
        })
      ];

      if (incident) {
        const updated = {
          ...incident,
          resolutionNotes: finalReportText,
          responderName: pendingNote.technicianName,
          resolvedAt: incident.resolvedAt || nowIso,
          ...(pendingNote.isTeamLeaderReport || incident.assignmentMode === 'team'
            ? { leaderConfirmed: true, leaderConfirmedAt: incident.leaderConfirmedAt || nowIso }
            : {})
        };
        rememberIncident(pendingNote.incidentId, updated);

        const resolvedHTML = buildIncidentTelegramHTML(updated, 'resolved', {
          technicianName: pendingNote.technicianName,
          resolutionNotes: finalReportText,
          timestamp: updated.resolvedAt || nowIso
        });

        tasks.push(
          telegramApi('editMessageText', {
            chat_id: pendingNote.chatId,
            message_id: pendingNote.messageId,
            text: resolvedHTML,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [] }
          })
        );
      }

      await Promise.all(tasks);
      return;
    }

    // Active QR Wizard waiting for custom device name or optional fault description
    const activeQrSession = qrSessions.get(sessionKey);
    if (activeQrSession && activeQrSession.step === 'enter_custom_device' && !text.startsWith('/')) {
      activeQrSession.selectedDevice = {
        id: 'custom',
        name: sanitizePlainText(text, 120),
        serialNumber: 'N/A'
      };
      activeQrSession.step = 'select_condition';
      qrSessions.set(sessionKey, activeQrSession);

      const conditions = getConditionPresetsForType(
        activeQrSession.roomType,
        activeQrSession.selectedDevice.name
      );
      const titleBanner =
        activeQrSession.roomType === 'department'
          ? `🏢 <b>BÁO HỎNG NHANH PHÒNG BAN - DUE</b>`
          : `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>`;

      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `${titleBanner}\n\n` +
          `📍 <b>Vị trí đã định danh:</b> ${escapeTelegramHTML(formatRoomLocation(activeQrSession.room, activeQrSession.lectureHall, activeQrSession.faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(activeQrSession.selectedDevice.name)}\n\n` +
          `👇 <b>Bước 2/3:</b> Chọn <b>tình trạng hư hỏng</b> bên dưới (hoặc gõ trực tiếp mô tả sự cố):`,
        reply_markup: {
          inline_keyboard: conditions.map((cond, idx) => [
            { text: `${cond.includes('Đổ mực') ? '🖨️' : '⚠️'} ${cond}`, callback_data: `qrcond:${idx}` }
          ])
        }
      });
      return;
    }

    if (
      activeQrSession &&
      (activeQrSession.step === 'describe_fault' ||
        activeQrSession.step === 'select_condition' ||
        activeQrSession.step === 'confirm_or_describe') &&
      !text.startsWith('/')
    ) {
      const condition = activeQrSession.faultCondition || '';
      const combined = condition ? `${condition} — ${text}` : text;
      await finalizeTelegramQrIncident(chatId, userId, activeQrSession, combined, {
        faultCondition: condition || undefined,
        faultNotes: text
      });
      return;
    }

    // Command: /baohong Room - Device - [Condition] - [Description]
    if (text.toLowerCase().startsWith('/baohong')) {
      const content = text.replace(/^\/baohong(@\S+)?/i, '').trim();
      const parts = content.split(/[-|]/).map(s => s.trim()).filter(Boolean);
      if (parts.length < 2) {
        await telegramApi('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            `ℹ️ <b>Cú pháp báo hỏng nhanh:</b>\n` +
            `<code>/baohong [Phòng/Đơn vị] - [Thiết bị] - [Tình trạng] - [Mô tả (tùy chọn)]</code>\n` +
            `<i>Ví dụ: /baohong Phòng Đào tạo - Máy in - Đổ mực</i>`
        });
        return;
      }

      const [roomPart, devicePart, ...restParts] = parts;
      let faultCondition = '';
      let faultNotes = '';
      const allKnownConditions = ALL_KNOWN_FAULT_CONDITIONS;

      if (restParts.length === 1) {
        const matchedCond = allKnownConditions.find(
          c => c.toLowerCase() === restParts[0].toLowerCase()
        );
        if (matchedCond) {
          faultCondition = matchedCond;
        } else {
          faultNotes = restParts[0];
        }
      } else if (restParts.length >= 2) {
        const matchedCond = allKnownConditions.find(
          c => c.toLowerCase() === restParts[0].toLowerCase()
        );
        if (matchedCond) {
          faultCondition = matchedCond;
          faultNotes = restParts.slice(1).join(' - ');
        } else {
          faultCondition = restParts[0];
          faultNotes = restParts.slice(1).join(' - ');
        }
      }

      const combinedDesc =
        faultCondition && faultNotes
          ? `${faultCondition} — ${faultNotes}`
          : faultCondition || faultNotes || 'Yêu cầu kỹ thuật viên kiểm tra sự cố';

      const devicesInRoom = await fetchDevicesInRoom(roomPart);
      const matchedDev = devicesInRoom.find(d =>
        d.name.toLowerCase().includes(devicePart.toLowerCase())
      );

      const resolvedRoomStr = matchedDev?.room || formatRoomDisplay(roomPart);
      const resolvedHallStr = matchedDev?.lectureHall || '';
      const resolvedFacultyStr = matchedDev?.faculty || 'Phòng Cơ sở vật chất';
      const detectedType = detectRoomLocationKind({
        room: resolvedRoomStr,
        lectureHall: resolvedHallStr,
        faculty: resolvedFacultyStr
      });

      const quickSession: QrReportSession = {
        step: 'describe_fault',
        room: resolvedRoomStr,
        lectureHall: resolvedHallStr,
        faculty: resolvedFacultyStr,
        roomType: detectedType,
        reporterName: getTelegramReporterName(msg.from),
        devicesInRoom,
        selectedDevice: matchedDev
          ? {
              id: matchedDev.id,
              name: matchedDev.name,
              serialNumber: matchedDev.serialNumber,
              assignedUser: matchedDev.assignedUser
            }
          : { id: 'custom', name: devicePart, serialNumber: 'N/A' },
        faultCondition: faultCondition || undefined,
        severity: 'medium',
        createdAt: Date.now()
      };

      await finalizeTelegramQrIncident(chatId, userId, quickSession, combinedDesc, {
        faultCondition: faultCondition || undefined,
        faultNotes: faultNotes || undefined
      });
    }
  }

  async function handleTelegramUpdate(update: any) {
    if (!update || typeof update !== 'object') return;
    try {
      if (update.callback_query) {
        await handleCallbackQuery(update.callback_query);
        return;
      }
      const msg = update.message || update.channel_post || update.edited_message;
      if (msg) {
        recordChatFromMessage(msg);
        const hasPhoto = Array.isArray(msg.photo) && msg.photo.length > 0;
        const effectiveText =
          msg.text ||
          msg.caption ||
          (hasPhoto ? '[Đính kèm ảnh nghiệm thu trên Telegram]' : '');
        if (effectiveText) {
          await handleTextMessage({
            ...msg,
            text: effectiveText,
            hasPhotoAttachment: hasPhoto
          });
        }
      }
    } catch (err) {
      console.error('[Telegram] Error handling update:', err);
    }
  }

  function stopPolling() {
    pollingActive = false;
    if (pollingTimer) {
      clearTimeout(pollingTimer);
      pollingTimer = null;
    }
  }

  async function pollOnce() {
    if (!pollingActive || pollingPaused || webhookUrlActive) return;
    const { token } = resolveToken();
    if (!token) {
      pollingActive = false;
      return;
    }

    let hadError = false;
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/getUpdates?offset=${pollingOffset}&timeout=25&allowed_updates=${encodeURIComponent(
          JSON.stringify(['message', 'callback_query'])
        )}`
      );
      const data: any = await res.json();

      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          if (typeof update.update_id === 'number') {
            pollingOffset = Math.max(pollingOffset, update.update_id + 1);
          }
          // Dispatch non-blocking so button clicks and reports process concurrently and next poll starts immediately
          void handleTelegramUpdate(update);
        }
      } else if (data.error_code === 409) {
        // Webhook is active elsewhere or another poller is running; stop polling gracefully
        pollingActive = false;
        return;
      } else {
        hadError = true;
      }
    } catch {
      // Transient network error, back off cleanly
      hadError = true;
    }

    if (pollingActive && !webhookUrlActive) {
      pollingTimer = setTimeout(() => {
        void pollOnce();
      }, hadError ? 1500 : 10);
    }
  }

  async function syncBotIdentityAndTransport() {
    await loadConfigFromFirestore();
    const { token } = resolveToken();
    if (!token) return;

    const me = await telegramApi('getMe');
    if (me.ok && me.result?.username) {
      botUsername = me.result.username;
    }

    const wh = await telegramApi('getWebhookInfo');
    if (wh.ok && wh.result?.url) {
      webhookUrlActive = wh.result.url;
      stopPolling();
    } else {
      webhookUrlActive = '';
      if (!pollingActive) {
        pollingActive = true;
        void pollOnce();
      }
    }
  }

  function registerRoutes(app: Express) {
    // 1. Server Telegram Status (Never leaks secret token!)
    app.get('/api/telegram/status', async (_req: Request, res: Response) => {
      await loadConfigFromFirestore(true);
      let { token, source } = resolveToken();
      let webhookInfo: any = null;
      let botInfo: any = null;
      let tokenError = '';

      if (token) {
        let meRes = await telegramApi('getMe', undefined, token);

        // If config token failed Unauthorized, try valid env token as fallback
        if (!meRes.ok && source === 'config') {
          const envFallback = normalizeTelegramToken(process.env.TELEGRAM_BOT_TOKEN);
          if (isValidTelegramTokenFormat(envFallback) && envFallback !== token) {
            const envMe = await telegramApi('getMe', undefined, envFallback);
            if (envMe.ok) {
              token = envFallback;
              source = 'env';
              meRes = envMe;
            }
          }
        }

        if (meRes.ok) {
          botInfo = { username: meRes.result.username, first_name: meRes.result.first_name };
          botUsername = meRes.result.username || botUsername;
          const whRes = await telegramApi('getWebhookInfo', undefined, token);
          if (whRes.ok) {
            webhookInfo = whRes.result;
            webhookUrlActive = whRes.result?.url || '';
          }
        } else {
          tokenError = formatTelegramApiError(meRes.description);
        }
      } else if ((process.env.TELEGRAM_BOT_TOKEN || '').trim()) {
        tokenError =
          'Biến môi trường TELEGRAM_BOT_TOKEN không đúng định dạng token của Telegram (phải có dạng 123456789:AA...). Hãy dán đúng token từ @BotFather vào ô Bot Token bên dưới.';
      }

      res.json({
        success: true,
        botUsername,
        botInfo,
        tokenConfigured: Boolean(token),
        tokenValid: Boolean(botInfo),
        tokenError,
        tokenSource: source,
        chatId: resolveChatId(),
        mode: !botInfo ? 'idle' : webhookUrlActive ? 'webhook' : pollingActive ? 'polling' : 'idle',
        webhookInfo,
        recentChats: Array.from(recentChats.values()),
        teamMembers: cachedTeamMembers
      });
    });

    // 2. Save Telegram Configuration (Chat ID + optional Bot Token + optional Team Members -> Firestore & memory)
    app.post('/api/telegram/config', async (req: Request, res: Response) => {
      try {
        const incomingChatId = sanitizePlainText(req.body?.chatId, 64);
        const incomingToken = normalizeTelegramToken(req.body?.botToken);
        const hasTeamMembers = Array.isArray(req.body?.teamMembers);

        if (incomingChatId && !isValidTelegramChatId(incomingChatId)) {
          return res.status(400).json({
            error:
              'Chat ID không hợp lệ. Chat ID của Telegram phải là dãy số (VD: 123456789 hoặc -1001234567890) hoặc @tenkenh.'
          });
        }

        if (incomingToken) {
          if (!isValidTelegramTokenFormat(incomingToken)) {
            return res.status(400).json({
              error:
                'Định dạng Bot Token không hợp lệ. Token do @BotFather cấp phải có dạng 1234567890:AA...'
            });
          }
          const checkMe = await telegramApi('getMe', undefined, incomingToken);
          if (!checkMe.ok) {
            return res.status(400).json({
              error: formatTelegramApiError(checkMe.description)
            });
          }
          cachedRuntimeToken = incomingToken;
          botUsername = checkMe.result?.username || TELEGRAM_BOT_USERNAME;
        }

        if (incomingChatId) {
          cachedChatId = incomingChatId;
        }

        if (hasTeamMembers) {
          cachedTeamMembers = normalizeTeamMembersList(req.body.teamMembers);
        }
        lastConfigLoadedAt = Date.now();

        const db = getFirestoreDb();
        if (db) {
          try {
            const payload: Record<string, any> = { updatedAt: new Date().toISOString() };
            if (incomingChatId) payload.telegramChatId = incomingChatId;
            if (incomingToken) payload.telegramBotToken = incomingToken;
            if (hasTeamMembers) payload.telegramTeamMembers = cachedTeamMembers;
            await setDoc(doc(db, 'settings', 'app_config'), payload, { merge: true });
          } catch (dbErr) {
            console.warn('[Telegram] Saved in runtime memory; Firestore sync warning:', dbErr);
          }
        }

        await syncBotIdentityAndTransport();

        res.json({
          success: true,
          botUsername,
          chatId: resolveChatId(),
          tokenConfigured: Boolean(resolveToken().token),
          tokenValid: Boolean(resolveToken().token),
          mode: webhookUrlActive ? 'webhook' : pollingActive ? 'polling' : 'idle',
          teamMembers: cachedTeamMembers
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Không thể lưu cấu hình Telegram' });
      }
    });

    // 2b. Assign Incident from Web UI -> Update Telegram card + tag @username
    app.post('/api/telegram/assign', async (req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const {
          incident,
          incidentId,
          technicianName,
          technicianUsername,
          technicianTelegramUserId,
          assignedBy,
          chatId,
          assignmentMode,
          teamSize,
          teamMembers,
          leaderConfirmed
        } = req.body || {};

        const cleanTechName = sanitizePlainText(technicianName, 100);
        const cleanTechUsername = normalizeTelegramUsername(technicianUsername);
        if (!cleanTechName && !cleanTechUsername) {
          return res.status(400).json({ error: 'Vui lòng cung cấp tên hoặc @username kỹ thuật viên / Trưởng nhóm.' });
        }

        const targetIncidentId =
          sanitizePlainText(incidentId || incident?.id, 80) || `INC-${Date.now().toString().slice(-6)}`;
        const assignerLabel = sanitizePlainText(assignedBy, 120) || 'Quản trị viên (Web DUE)';

        const result = await assignIncidentAndNotify({
          incidentId: targetIncidentId,
          incident,
          assigneeName: cleanTechName || `@${cleanTechUsername}`,
          assigneeUsername: cleanTechUsername || undefined,
          assigneeTelegramUserId: sanitizePlainText(technicianTelegramUserId, 32) || undefined,
          assignerName: assignerLabel,
          chatId,
          source: 'web',
          assignmentMode: assignmentMode === 'team' ? 'team' : 'individual',
          teamSize: typeof teamSize === 'number' ? teamSize : Number(teamSize) || undefined,
          teamMembers: Array.isArray(teamMembers) ? teamMembers : undefined,
          leaderConfirmed: typeof leaderConfirmed === 'boolean' ? leaderConfirmed : undefined
        });

        if (!result.ok) {
          return res.status(400).json({
            error: formatTelegramApiError((result as any).error),
            noChatId: (result as any).noChatId || false
          });
        }

        res.json({
          success: true,
          sentToChatId: (result as any).sentToChatId,
          messageId: (result as any).messageId,
          assignedTo: (result as any).assignedTo
        });
      } catch (err: any) {
        console.error('[Telegram] /api/telegram/assign error:', err);
        res.status(500).json({ error: err?.message || 'Lỗi đồng bộ phân công sang Telegram' });
      }
    });

    // 3. Send Incident Alert (New / Accepted / Resolved) or Test Message
    app.post('/api/telegram/send', async (req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const { chatId, message, incident, eventType, resolutionNotes, updatedBy } = req.body || {};

        if (incident) {
          const normalizedEvent: 'new' | 'accepted' | 'resolved' =
            eventType === 'accepted' || eventType === 'resolved' ? eventType : 'new';

          const result = await sendIncidentCard({
            incident,
            eventType: normalizedEvent,
            chatId,
            technicianName: sanitizePlainText(updatedBy, 120) || undefined,
            resolutionNotes: sanitizePlainText(resolutionNotes, 800) || undefined
          });

          if (!result.ok) {
            return res.status(400).json({
              error: formatTelegramApiError(result.error),
              noChatId: result.noChatId || false
            });
          }

          return res.json({
            success: true,
            sentToChatId: result.sentToChatId,
            result: result.result
          });
        }

        const targetChatId = resolveChatId(chatId);
        if (!targetChatId) {
          return res.status(400).json({
            error: 'Chưa cấu hình Telegram Chat ID hợp lệ (dạng số như -100... hoặc 123456789). Hãy bấm Tự động quét Chat ID.',
            noChatId: true
          });
        }

        const safeText =
          sanitizePlainText(message, 2000) ||
          `🚨 <b>KIỂM TRA KẾT NỐI BOT @${escapeTelegramHTML(botUsername)}</b>\nHệ thống Quản lý Thiết bị DUE đã kết nối thành công!`;

        const sendRes = await telegramApi('sendMessage', {
          chat_id: targetChatId,
          text: safeText,
          parse_mode: 'HTML'
        });

        if (!sendRes.ok) {
          return res.status(400).json({ error: formatTelegramApiError(sendRes.description) });
        }

        res.json({ success: true, sentToChatId: targetChatId, result: sendRes.result });
      } catch (err: any) {
        console.error('[Telegram] /api/telegram/send error:', err);
        res.status(500).json({ error: err?.message || 'Lỗi kết nối tới Telegram API' });
      }
    });

    // 4. Scan Recent Chats (Conflict-Free!)
    app.post('/api/telegram/get-updates', async (_req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const { token } = resolveToken();
        if (!token) {
          return res.status(400).json({
            error:
              `Chưa cấu hình TELEGRAM_BOT_TOKEN cho bot @${botUsername}. Vui lòng thiết lập token trước khi quét.`
          });
        }

        // If no webhook is active, briefly pause background polling to read any unread updates
        if (!webhookUrlActive) {
          pollingPaused = true;
          try {
            const data = await telegramApi('getUpdates', { timeout: 1, limit: 30 });
            if (data.ok && Array.isArray(data.result)) {
              for (const u of data.result) {
                const msg = u.message || u.channel_post || u.edited_message || u.callback_query?.message;
                if (msg) recordChatFromMessage(msg);
              }
            }
          } finally {
            pollingPaused = false;
          }
        }

        res.json({ success: true, chats: Array.from(recentChats.values()) });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi quét Chat ID từ Telegram' });
      }
    });

    // 5. Webhook Info
    app.get('/api/telegram/webhook-info', async (_req: Request, res: Response) => {
      await loadConfigFromFirestore();
      const { token } = resolveToken();
      if (!token) {
        return res.json({
          success: true,
          tokenConfigured: false,
          botUsername,
          mode: 'idle',
          info: null
        });
      }
      const data = await telegramApi('getWebhookInfo');
      if (!data.ok) {
        return res.status(400).json({ error: data.description || 'Không thể kiểm tra Webhook' });
      }
      webhookUrlActive = data.result?.url || '';
      res.json({
        success: true,
        tokenConfigured: true,
        botUsername,
        mode: webhookUrlActive ? 'webhook' : pollingActive ? 'polling' : 'idle',
        info: data.result
      });
    });

    // 6. Set Webhook
    app.post('/api/telegram/set-webhook', async (req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const { token } = resolveToken();
        if (!token) {
          return res.status(400).json({
            error: 'Chưa cấu hình TELEGRAM_BOT_TOKEN. Vui lòng cấu hình token trước khi bật Webhook.'
          });
        }

        const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
        const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
        const baseUrl =
          (process.env.APP_PUBLIC_URL || '').replace(/\/+$/, '') ||
          (host ? `${proto}://${host}` : '');

        if (!baseUrl || !baseUrl.startsWith('https://')) {
          return res.status(400).json({
            error:
              'Telegram Webhook yêu cầu tên miền HTTPS công khai. Hiện tại hệ thống đã tự động bật chế độ Polling 2 chiều hoạt động tức thì mà không cần Webhook!'
          });
        }

        const webhookUrl = `${baseUrl}/api/telegram/webhook`;
        stopPolling();

        const setRes = await telegramApi('setWebhook', {
          url: webhookUrl,
          allowed_updates: ['message', 'callback_query'],
          secret_token: webhookSecret
        });

        if (!setRes.ok) {
          return res.status(400).json({ error: setRes.description || 'Không thể thiết lập Webhook' });
        }

        webhookUrlActive = webhookUrl;
        res.json({ success: true, webhookUrl, mode: 'webhook' });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi cài đặt Webhook' });
      }
    });

    // 7. Reset Webhook (and resume clean 2-way polling)
    app.post('/api/telegram/reset-webhook', async (_req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const { token } = resolveToken();
        if (!token) {
          return res.status(400).json({ error: 'Chưa cấu hình TELEGRAM_BOT_TOKEN' });
        }

        const delRes = await telegramApi('deleteWebhook', { drop_pending_updates: false });
        if (!delRes.ok) {
          return res.status(400).json({ error: delRes.description || 'Không thể reset Webhook' });
        }

        webhookUrlActive = '';
        if (!process.env.VERCEL && !pollingActive) {
          pollingActive = true;
          void pollOnce();
        }

        res.json({ success: true, mode: process.env.VERCEL ? 'idle' : 'polling' });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi reset Webhook' });
      }
    });

    // 8. Inbound Telegram Webhook Receiver
    app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
      if (process.env.VERCEL) {
        await loadConfigFromFirestore();
      }
      const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
      if (webhookUrlActive && headerSecret && headerSecret !== webhookSecret) {
        return res.status(403).json({ error: 'Invalid webhook secret' });
      }
      if (process.env.VERCEL) {
        try {
          await handleTelegramUpdate(req.body);
        } catch (err) {
          console.error('[Telegram] Webhook processing error:', err);
        }
        return res.status(200).json({ ok: true });
      }
      // On persistent servers, respond 200 OK immediately so Telegram does not retry while processing
      res.status(200).json({ ok: true });
      await handleTelegramUpdate(req.body);
    });

    // 9. Public Room Devices Lookup (for QR Quick Web Report without requiring login)
    app.get('/api/public/room-devices', async (req: Request, res: Response) => {
      try {
        const room = sanitizePlainText(req.query.room, 80);
        const hall = sanitizePlainText(req.query.hall, 80);
        const facultyParam = sanitizePlainText(req.query.faculty || req.query.unit, 150);
        const typeParam = sanitizePlainText(req.query.type || req.query.roomType, 24);
        if (!room) {
          return res.status(400).json({ error: 'Thiếu thông tin phòng' });
        }
        const roomDevices = await fetchDevicesInRoom(room, hall);
        const resolvedRoom = roomDevices[0]?.room || formatRoomDisplay(room);
        const resolvedHall = hall || roomDevices[0]?.lectureHall || '';
        const resolvedFaculty =
          facultyParam ||
          roomDevices[0]?.faculty ||
          (typeParam.toLowerCase() === 'dept' || typeParam.toLowerCase() === 'department'
            ? resolvedRoom
            : resolvedHall || 'Phòng Cơ sở vật chất');
        const roomType = detectRoomLocationKind({
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          roomType: typeParam
        });
        res.json({
          success: true,
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          roomType,
          devices: roomDevices
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi tải danh sách thiết bị phòng' });
      }
    });

    // 9b. Public Barcode / QR Code Resolver (resolves Room/Department QR, Telegram QR, 1D Room Barcode, or Device SN Barcode without login)
    app.get('/api/public/resolve-scan', async (req: Request, res: Response) => {
      try {
        const rawCode = sanitizePlainText(req.query.code, 400);
        if (!rawCode) {
          return res.status(400).json({ error: 'Thiếu dữ liệu mã vạch / QR cần tra cứu.' });
        }

        const parsed = parseScannedQrPayload(rawCode);

        if (parsed.type === 'room') {
          const roomDevices = await fetchDevicesInRoom(parsed.value, parsed.lectureHall);
          const resolvedRoom = roomDevices[0]?.room || formatRoomDisplay(parsed.value);
          const resolvedHall = parsed.lectureHall || roomDevices[0]?.lectureHall || '';
          const resolvedFaculty =
            parsed.faculty ||
            roomDevices[0]?.faculty ||
            (parsed.roomType === 'department'
              ? resolvedRoom
              : resolvedHall || 'Phòng Cơ sở vật chất');
          const roomType = detectRoomLocationKind({
            room: resolvedRoom,
            lectureHall: resolvedHall,
            faculty: resolvedFaculty,
            roomType: parsed.roomType
          });
          return res.json({
            success: true,
            mode: 'room',
            room: resolvedRoom,
            lectureHall: resolvedHall,
            faculty: resolvedFaculty,
            roomType,
            matchedDevice: null,
            devices: roomDevices
          });
        }

        // Try matching a registered device Serial Number / ID first
        const matchedDevice = await findDeviceByCode(parsed.value);
        if (matchedDevice) {
          const roomDevices = matchedDevice.room
            ? await fetchDevicesInRoom(matchedDevice.room, matchedDevice.lectureHall)
            : [matchedDevice];
          const resolvedRoom = matchedDevice.room || 'Chưa rõ phòng';
          const resolvedHall = matchedDevice.lectureHall || '';
          const resolvedFaculty = matchedDevice.faculty || resolvedHall || 'Phòng Cơ sở vật chất';
          const roomType = detectRoomLocationKind({
            room: resolvedRoom,
            lectureHall: resolvedHall,
            faculty: resolvedFaculty
          });
          return res.json({
            success: true,
            mode: 'device',
            room: resolvedRoom,
            lectureHall: resolvedHall,
            faculty: resolvedFaculty,
            roomType,
            matchedDevice,
            devices: roomDevices.length > 0 ? roomDevices : [matchedDevice]
          });
        }

        // Otherwise treat as a classroom / department label
        const roomDevices = await fetchDevicesInRoom(parsed.value);
        const resolvedRoom = roomDevices[0]?.room || formatRoomDisplay(parsed.value);
        const resolvedHall = roomDevices[0]?.lectureHall || '';
        const resolvedFaculty = roomDevices[0]?.faculty || 'Phòng Cơ sở vật chất';
        const roomType = detectRoomLocationKind({
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty
        });
        return res.json({
          success: true,
          mode: 'room',
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          roomType,
          matchedDevice: null,
          devices: roomDevices
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Không thể nhận diện mã vừa quét.' });
      }
    });

    // 9c. Public Classroom & Functional Units List (for desktop direct selection without QR scan)
    app.get('/api/public/rooms', async (_req: Request, res: Response) => {
      try {
        const [rooms, units] = await Promise.all([
          listAvailableRooms(),
          listPublicFunctionalUnits()
        ]);
        res.json({ success: true, rooms, units });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Không thể tải danh sách phòng.' });
      }
    });

    // 9d. Public Incident Live Status (safe progress fields only, for real-time technician replies in quick chat)
    app.get('/api/public/incident-status/:id', async (req: Request, res: Response) => {
      try {
        const incidentId = sanitizePlainText(req.params.id, 120);
        if (!incidentId) {
          return res.status(400).json({ error: 'Thiếu mã phiếu sự cố.' });
        }
        const inc: any = await getIncidentById(incidentId, { forceRefresh: true });
        if (!inc) {
          return res.status(404).json({ error: 'Không tìm thấy phiếu sự cố.' });
        }
        res.json({
          success: true,
          incident: {
            id: inc.id || incidentId,
            status: inc.status || 'open',
            deviceName: inc.deviceName || '',
            room: inc.room || '',
            lectureHall: inc.lectureHall || '',
            acceptedBy: inc.acceptedBy || '',
            acceptedAt: inc.acceptedAt || '',
            responderName: inc.responderName || '',
            resolvedAt: inc.resolvedAt || '',
            resolutionNotes: inc.resolutionNotes || ''
          }
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Không thể kiểm tra trạng thái sự cố.' });
      }
    });

    // 10. Public Quick Room/Department Incident Submit (from Web QR -> Firestore + Telegram @phongcsvc_bot)
    app.post('/api/public/room-incident', async (req: Request, res: Response) => {
      try {
        const room = sanitizePlainText(req.body?.room, 80);
        const lectureHall = sanitizePlainText(req.body?.lectureHall, 80);
        const faculty = sanitizePlainText(req.body?.faculty, 120) || lectureHall || 'Phòng Cơ sở vật chất';
        const deviceId = sanitizePlainText(req.body?.deviceId, 80) || 'custom';
        const deviceName = sanitizePlainText(req.body?.deviceName, 160);
        const deviceSn = sanitizePlainText(req.body?.deviceSn, 80) || 'N/A';
        const assignedUser = sanitizePlainText(req.body?.assignedUser, 150);
        const reporterName = sanitizePlainText(req.body?.reporterName, 120) || 'Cán Bộ Khoa / Giảng Đường';
        const faultCondition = sanitizePlainText(req.body?.faultCondition, 120);
        const faultNotes = sanitizePlainText(req.body?.faultNotes, 1000);
        const rawDescription = sanitizePlainText(req.body?.description, 1000);
        const roomType = detectRoomLocationKind({
          room,
          lectureHall,
          faculty,
          roomType: sanitizePlainText(req.body?.roomType, 24)
        });
        const description =
          rawDescription ||
          (faultCondition && faultNotes
            ? `${faultCondition} — ${faultNotes}`
            : faultCondition || faultNotes);

        const rawSeverity = sanitizePlainText(req.body?.severity, 20).toLowerCase();
        const severity: 'low' | 'medium' | 'high' | 'urgent' = ['low', 'medium', 'high', 'urgent'].includes(rawSeverity)
          ? (rawSeverity as any)
          : 'medium';

        if (!room || !deviceName || !description) {
          return res.status(400).json({
            error: 'Vui lòng chọn Thiết bị và Tình trạng hư hỏng (hoặc nhập Mô tả).'
          });
        }

        const nowIso = new Date().toISOString();
        const db = getFirestoreDb();
        let createdId = `QR-${Date.now().toString().slice(-6)}`;

        const newIncidentDoc: Record<string, any> = {
          deviceId,
          deviceSn,
          deviceName,
          reporterName,
          faculty,
          lectureHall,
          room,
          roomType,
          ...(assignedUser ? { assignedUser } : {}),
          severity,
          status: 'open',
          ...(faultCondition ? { faultCondition } : {}),
          description,
          reportedAt: nowIso,
          telegramBot: `@${botUsername}`,
          telegramSent: false
        };

        if (db) {
          const docRef = await addDoc(collection(db, 'incidents'), newIncidentDoc);
          createdId = docRef.id;

          if (deviceId && deviceId !== 'custom') {
            try {
              await updateDoc(doc(db, 'devices', deviceId), {
                status: 'damaged',
                updatedAt: nowIso
              });
            } catch {
              // Non-fatal if device ID was custom
            }
          }
        }

        const tgRes = await sendIncidentCard({
          incident: {
            ...newIncidentDoc,
            ...(faultNotes ? { faultNotes } : {}),
            id: createdId
          },
          eventType: 'new'
        });

        res.status(201).json({
          success: true,
          incidentId: createdId,
          telegramSent: tgRes.ok,
          telegramError: tgRes.ok ? undefined : tgRes.error
        });
      } catch (err: any) {
        console.error('[Public Room Incident] Error:', err);
        res.status(500).json({ error: err?.message || 'Không thể gửi báo cáo sự cố' });
      }
    });
  }

  return {
    registerRoutes,
    start: () => {
      void syncBotIdentityAndTransport();
    },
    stop: stopPolling,
    sendIncidentCard
  };
}
