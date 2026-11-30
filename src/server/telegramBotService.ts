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
  query,
  where
} from 'firebase/firestore';
import {
  TELEGRAM_BOT_USERNAME,
  STANDARD_ROOM_EQUIPMENT,
  normalizeRoomName,
  formatRoomDisplay,
  formatRoomLocation,
  decodeRoomStartParam,
  escapeTelegramHTML,
  buildIncidentTelegramHTML,
  type IncidentTelegramPayload
} from '../lib/telegramRoomQr.ts';

interface TelegramChatSummary {
  id: string;
  name: string;
  type: string;
  username?: string;
  lastSeenAt: string;
}

interface QrReportSession {
  step: 'select_device' | 'select_severity' | 'describe_fault';
  room: string;
  lectureHall: string;
  faculty: string;
  reporterName: string;
  devicesInRoom: Array<{ id: string; name: string; serialNumber: string; faculty: string; lectureHall: string; room: string }>;
  selectedDevice?: { id: string; name: string; serialNumber: string };
  severity?: 'low' | 'medium' | 'high' | 'urgent';
  createdAt: number;
}

interface PendingNoteSession {
  incidentId: string;
  chatId: string;
  messageId: number;
  technicianName: string;
  createdAt: number;
}

interface TelegramTechnician {
  id: string;
  name: string;
  username?: string;
  telegramUserId?: string;
}

interface PendingAssignSession {
  incidentId: string;
  chatId: string;
  messageId: number;
  assignerName: string;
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
    return 'Không tìm thấy Chat ID nhận tin. Hãy mở @CSVC_DUE_bot trên Telegram bấm START (hoặc thêm bot vào nhóm kỹ thuật và gửi /id) rồi bấm Quét Chat ID Tự Động.';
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
  const assignPickerCache = new Map<string, { candidates: TelegramTechnician[]; createdAt: number }>();
  const knownGroupMembers = new Map<string, TelegramTechnician>();
  let configuredTechnicians: TelegramTechnician[] = [];

  function sanitizeTechniciansList(input: unknown): TelegramTechnician[] {
    if (!Array.isArray(input)) return [];
    const seen = new Set<string>();
    const result: TelegramTechnician[] = [];
    for (const item of input) {
      if (!item || typeof item !== 'object') continue;
      const name = sanitizePlainText((item as any).name, 80);
      if (!name) continue;
      const rawUser = sanitizePlainText((item as any).username, 64).replace(/^@+/, '');
      const tgId = sanitizePlainText((item as any).telegramUserId, 32);
      const key = (rawUser || name).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: sanitizePlainText((item as any).id, 64) || `tech_${result.length + 1}_${Date.now()}`,
        name,
        username: rawUser || undefined,
        telegramUserId: tgId || undefined
      });
      if (result.length >= 30) break;
    }
    return result;
  }

  function formatTechnicianLabel(name: string, username?: string): string {
    const cleanName = sanitizePlainText(name, 100) || 'Kỹ thuật viên';
    const cleanUser = sanitizePlainText(username, 64).replace(/^@+/, '');
    const withTag =
      cleanUser && !cleanName.toLowerCase().includes(`@${cleanUser.toLowerCase()}`)
        ? `${cleanName} (@${cleanUser})`
        : cleanName;
    return withTag.includes('Kỹ thuật DUE') ? withTag : `${withTag} (Kỹ thuật DUE)`;
  }

  function recordMemberFromUser(from: any) {
    if (!from || from.is_bot || !from.id) return;
    const tgId = String(from.id);
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
    const username = typeof from.username === 'string' ? from.username.replace(/^@+/, '').trim() : '';
    const displayName = fullName || (username ? `@${username}` : `KTV #${tgId}`);
    knownGroupMembers.set(tgId, {
      id: `tg_${tgId}`,
      name: displayName,
      username: username || undefined,
      telegramUserId: tgId
    });
  }

  async function getCandidateTechnicians(chatId?: string): Promise<TelegramTechnician[]> {
    const merged: TelegramTechnician[] = [];
    const seen = new Set<string>();

    const pushUnique = (tech: TelegramTechnician) => {
      const key = (tech.telegramUserId || tech.username || tech.name).toLowerCase();
      if (!tech.name || seen.has(key)) return;
      seen.add(key);
      merged.push(tech);
    };

    // 1. Admin-configured technicians (stored in settings/app_config)
    for (const t of configuredTechnicians) pushUnique(t);

    // 2. Group admins fetched live from Telegram (if in a group/supergroup)
    if (chatId && chatId.startsWith('-')) {
      try {
        const adminsRes = await telegramApi('getChatAdministrators', { chat_id: chatId });
        if (adminsRes.ok && Array.isArray(adminsRes.result)) {
          for (const member of adminsRes.result) {
            if (member?.user && !member.user.is_bot) {
              recordMemberFromUser(member.user);
            }
          }
        }
      } catch {
        // Ignore if not a group or insufficient permissions
      }
    }

    // 3. Auto-discovered group members who interacted with the bot
    for (const m of knownGroupMembers.values()) pushUnique(m);

    return merged.slice(0, 12);
  }

  function buildIncidentKeyboard(incId: string, eventType: 'new' | 'accepted' | 'resolved') {
    if (eventType === 'new') {
      return [
        [
          { text: '✅ Tiếp Nhận Xử Lý', callback_data: `accept:${incId}` },
          { text: '🎉 Đã Khắc Phục Xong', callback_data: `resolve:${incId}` }
        ],
        [{ text: '👤 Phân công tiếp nhận', callback_data: `assign:${incId}` }]
      ];
    }
    if (eventType === 'accepted') {
      return [
        [{ text: '🎉 Đã Khắc Phục Xong', callback_data: `resolve:${incId}` }],
        [{ text: '👤 Phân công lại', callback_data: `assign:${incId}` }]
      ];
    }
    return [];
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
    if (msg?.from) {
      recordMemberFromUser(msg.from);
    }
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

  async function loadConfigFromFirestore() {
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
        if (Array.isArray(data?.telegramTechnicians)) {
          configuredTechnicians = sanitizeTechniciansList(data.telegramTechnicians);
        }
      }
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
          'Chưa cấu hình TELEGRAM_BOT_TOKEN cho bot @CSVC_DUE_bot. Vui lòng thêm TELEGRAM_BOT_TOKEN trong Settings -> Secrets hoặc Cấu hình Bot.'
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

  async function getIncidentById(incidentId: string): Promise<(IncidentTelegramPayload & { id: string; telegramMessageId?: number; telegramChatId?: string }) | null> {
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

      if (restoreDeviceActive && deviceSn && deviceSn !== 'N/A') {
        const qDev = query(collection(db, 'devices'), where('serialNumber', '==', deviceSn));
        const snapDev = await getDocs(qDev);
        for (const d of snapDev.docs) {
          await updateDoc(doc(db, 'devices', d.id), {
            status: 'active',
            updatedAt: new Date().toISOString()
          });
        }
      }
    } catch (err) {
      console.warn('[Telegram] Failed persisting incident update to Firestore:', err);
    }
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

    const inlineKeyboard = buildIncidentKeyboard(incId, eventType);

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
        return { ok: true, result: editRes.result, sentToChatId: targetChatId, edited: true };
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

    if (eventType === 'new' && messageId && !incId.startsWith('TEST-')) {
      await persistIncidentUpdate(incId, {
        telegramMessageId: messageId,
        telegramChatId: targetChatId,
        telegramBot: `@${botUsername}`,
        telegramSent: true
      });
    }

    return { ok: true, result: sendRes.result, sentToChatId: targetChatId };
  }

  async function finalizeTelegramQrIncident(
    chatId: string,
    userId: string,
    session: QrReportSession,
    description: string
  ) {
    const db = getFirestoreDb();
    const nowIso = new Date().toISOString();
    const deviceName = session.selectedDevice?.name || 'Thiết bị phòng học';
    const deviceSn = session.selectedDevice?.serialNumber || 'N/A';
    const deviceId = session.selectedDevice?.id || 'custom';
    const severity = session.severity || 'medium';
    const faculty = session.faculty || session.lectureHall || 'Phòng Cơ sở vật chất';

    let createdIncidentId = `TG-${Date.now().toString().slice(-6)}`;

    const newIncidentDoc: Record<string, any> = {
      deviceId,
      deviceSn,
      deviceName,
      reporterName: session.reporterName || 'Cán Bộ Khoa / Giảng Đường',
      faculty,
      lectureHall: session.lectureHall || '',
      room: session.room,
      severity,
      status: 'open',
      description,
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
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(deviceName)}${deviceSn !== 'N/A' ? ` (SN: <code>${escapeTelegramHTML(deviceSn)}</code>)` : ''}\n` +
          `📍 <b>Vị trí:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, faculty))}\n` +
          `📝 <b>Mô tả:</b> ${escapeTelegramHTML(description)}\n\n` +
          `🔔 Bộ phận kỹ thuật Phòng Cơ sở vật chất DUE đã nhận được thông báo và sẽ hỗ trợ trong thời gian sớm nhất!`
      });
    } else if (!sendRes.ok) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: `Đã ghi nhận sự cố vào hệ thống DUE nhưng chưa gửi được tới nhóm kỹ thuật: ${sendRes.error}`
      });
    }

    qrSessions.delete(`${chatId}:${userId}`);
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
          `1️⃣ Quét <b>Mã QR dán tại phòng học</b> bằng camera điện thoại để tự động nhận diện Phòng &amp; Giảng đường.\n` +
          `2️⃣ Hoặc nhắn nhanh theo cú pháp:\n` +
          `<code>/baohong [Tên phòng] - [Thiết bị] - [Mô tả lỗi]</code>\n` +
          `<i>Ví dụ: /baohong D105 - Máy chiếu - Không kết nối được</i>\n\n` +
          `🔑 <b>Chat ID của cuộc trò chuyện này:</b> <code>${escapeTelegramHTML(chatId)}</code>`
      });
      return;
    }

    const devicesInRoom = await fetchDevicesInRoom(decoded.room, decoded.lectureHall);
    const canonicalRoom = devicesInRoom[0]?.room || formatRoomDisplay(decoded.room);
    const canonicalHall = decoded.lectureHall || devicesInRoom[0]?.lectureHall || '';
    const canonicalFaculty = devicesInRoom[0]?.faculty || canonicalHall || 'Phòng Cơ sở vật chất';

    const sessionKey = `${chatId}:${userId}`;
    qrSessions.set(sessionKey, {
      step: 'select_device',
      room: canonicalRoom,
      lectureHall: canonicalHall,
      faculty: canonicalFaculty,
      reporterName: getTelegramReporterName(from),
      devicesInRoom,
      createdAt: Date.now()
    });

    const buttons: Array<Array<{ text: string; callback_data: string }>> = [];

    // Show registered devices in this room first (up to 6)
    devicesInRoom.slice(0, 6).forEach((dev, idx) => {
      buttons.push([
        {
          text: `📟 ${dev.name} (${dev.serialNumber})`.slice(0, 60),
          callback_data: `qrdev:idx:${idx}`
        }
      ]);
    });

    // Standard classroom equipment categories in pairs
    for (let i = 0; i < STANDARD_ROOM_EQUIPMENT.length; i += 2) {
      const row: Array<{ text: string; callback_data: string }> = [];
      row.push({
        text: `🔧 ${STANDARD_ROOM_EQUIPMENT[i]}`,
        callback_data: `qrdev:std:${i}`
      });
      if (STANDARD_ROOM_EQUIPMENT[i + 1]) {
        row.push({
          text: `🔧 ${STANDARD_ROOM_EQUIPMENT[i + 1]}`,
          callback_data: `qrdev:std:${i + 1}`
        });
      }
      buttons.push(row);
    }

    const locationHeader = formatRoomLocation(canonicalRoom, canonicalHall, canonicalFaculty);
    await telegramApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>\n\n` +
        `📍 <b>Phòng:</b> ${escapeTelegramHTML(formatRoomDisplay(canonicalRoom))}\n` +
        (canonicalHall ? `🏛️ <b>Giảng đường:</b> ${escapeTelegramHTML(canonicalHall)}\n` : '') +
        `🏢 <b>Vị trí đầy đủ:</b> ${escapeTelegramHTML(locationHeader)}\n\n` +
        `👇 <b>Bước 1/3:</b> Chọn thiết bị gặp sự cố bên dưới:`,
      reply_markup: { inline_keyboard: buttons }
    });
  }

  async function applyIncidentAssignment(params: {
    incidentId: string;
    assigneeName: string;
    assigneeUsername?: string;
    assigneeUserId?: string;
    assignerName: string;
    chatId?: string;
    messageId?: number;
  }) {
    const {
      incidentId,
      assigneeName,
      assigneeUsername,
      assigneeUserId,
      assignerName,
      chatId: overrideChatId,
      messageId: overrideMessageId
    } = params;

    const nowIso = new Date().toISOString();
    const formattedTech = formatTechnicianLabel(assigneeName, assigneeUsername);
    const assignNote = `Được phân công bởi ${assignerName} qua @${botUsername}`;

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

    await persistIncidentUpdate(incidentId, {
      status: 'in_progress',
      acceptedBy: formattedTech,
      acceptedAt: nowIso,
      acceptanceNotes: assignNote
    });

    const targetChatId = resolveChatId(overrideChatId || incident.telegramChatId);
    const targetMsgId = overrideMessageId || incident.telegramMessageId;

    const updatedIncident = {
      ...incident,
      status: 'in_progress',
      acceptedBy: formattedTech,
      acceptedAt: nowIso,
      acceptanceNotes: assignNote,
      telegramMessageId: targetMsgId,
      telegramChatId: targetChatId
    };
    rememberIncident(incidentId, updatedIncident);

    const acceptedHTML = buildIncidentTelegramHTML(updatedIncident, 'accepted', {
      technicianName: formattedTech,
      timestamp: nowIso
    });

    const acceptedKeyboard = { inline_keyboard: buildIncidentKeyboard(incidentId, 'accepted') };

    if (targetChatId) {
      if (targetMsgId) {
        await telegramApi('editMessageText', {
          chat_id: targetChatId,
          message_id: targetMsgId,
          text: acceptedHTML,
          parse_mode: 'HTML',
          reply_markup: acceptedKeyboard
        });
      } else {
        const sent = await telegramApi('sendMessage', {
          chat_id: targetChatId,
          text: acceptedHTML,
          parse_mode: 'HTML',
          reply_markup: acceptedKeyboard
        });
        if (sent.ok && sent.result?.message_id) {
          rememberIncident(incidentId, {
            ...updatedIncident,
            telegramMessageId: sent.result.message_id,
            telegramChatId: targetChatId
          });
        }
      }

      // Send a clear group mention ping so the assigned technician gets notified immediately
      const cleanUser = (assigneeUsername || '').replace(/^@+/, '').trim();
      const mentionHtml = cleanUser
        ? `@${escapeTelegramHTML(cleanUser)} (<b>${escapeTelegramHTML(assigneeName)}</b>)`
        : assigneeUserId
        ? `<a href="tg://user?id=${escapeTelegramHTML(assigneeUserId)}">${escapeTelegramHTML(assigneeName)}</a>`
        : `<b>${escapeTelegramHTML(assigneeName)}</b>`;

      const locText = formatRoomLocation(
        updatedIncident.room,
        updatedIncident.lectureHall,
        updatedIncident.faculty
      );

      await telegramApi('sendMessage', {
        chat_id: targetChatId,
        reply_to_message_id: targetMsgId || undefined,
        parse_mode: 'HTML',
        text:
          `📢 <b>PHÂN CÔNG TIẾP NHẬN SỰ CỐ</b>\n` +
          `👨‍🔧 Giao cho: ${mentionHtml}\n` +
          `📍 Vị trí: <b>${escapeTelegramHTML(locText)}</b>\n` +
          `💻 Thiết bị: ${escapeTelegramHTML(updatedIncident.deviceName || 'Thiết bị')}\n` +
          `👤 Người phân công: ${escapeTelegramHTML(assignerName)}\n\n` +
          `👉 <i>Sau khi sửa xong, bấm nút <b>[🎉 Đã Khắc Phục Xong]</b> ở biên bản phía trên để báo cáo hoàn tất!</i>`
      });
    }

    return { ok: true, technicianName: formattedTech, incident: updatedIncident };
  }

  async function handleCallbackQuery(callbackQuery: any) {
    const callbackId = callbackQuery.id;
    const data = String(callbackQuery.data || '');
    const msg = callbackQuery.message;
    const chatId = msg?.chat?.id ? String(msg.chat.id) : '';
    const messageId = msg?.message_id;
    const userId = callbackQuery.from?.id ? String(callbackQuery.from.id) : '';

    if (callbackQuery.from) {
      recordMemberFromUser(callbackQuery.from);
    }
    recordChatFromMessage(msg);

    // 0. Supervisor clicked [👤 Phân công tiếp nhận] or [👤 Phân công lại]
    if (data.startsWith('assign:')) {
      const incidentId = data.slice('assign:'.length).trim();
      const candidates = await getCandidateTechnicians(chatId);
      assignPickerCache.set(`${chatId}:${incidentId}`, {
        candidates,
        createdAt: Date.now()
      });

      const pickerRows: Array<Array<{ text: string; callback_data: string }>> = [];
      for (let i = 0; i < candidates.length; i += 2) {
        const row: Array<{ text: string; callback_data: string }> = [];
        const c1 = candidates[i];
        row.push({
          text: `👨‍🔧 ${c1.name}${c1.username ? ` (@${c1.username})` : ''}`.slice(0, 32),
          callback_data: `assign_pick:${incidentId}:${i}`
        });
        if (candidates[i + 1]) {
          const c2 = candidates[i + 1];
          row.push({
            text: `👨‍🔧 ${c2.name}${c2.username ? ` (@${c2.username})` : ''}`.slice(0, 32),
            callback_data: `assign_pick:${incidentId}:${i + 1}`
          });
        }
        pickerRows.push(row);
      }

      pickerRows.push([
        { text: '✍️ Nhập tên / @username khác', callback_data: `assign_custom:${incidentId}` }
      ]);
      pickerRows.push([
        { text: '⬅️ Quay lại', callback_data: `assign_back:${incidentId}` }
      ]);

      await telegramApi('editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: pickerRows }
      });

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text:
          candidates.length > 0
            ? '👇 Chọn thành viên phân công tiếp nhận bên dưới!'
            : 'Chưa có danh sách KTV — bấm "Nhập tên / @username khác" hoặc gõ /dangky trong nhóm!'
      });
      return;
    }

    // 0b. Supervisor picked a technician from inline list
    if (data.startsWith('assign_pick:')) {
      const rest = data.slice('assign_pick:'.length);
      const lastColon = rest.lastIndexOf(':');
      const incidentId = rest.slice(0, lastColon).trim();
      const idx = Number(rest.slice(lastColon + 1));
      const cachedPicker = assignPickerCache.get(`${chatId}:${incidentId}`);
      const chosen = cachedPicker?.candidates?.[idx];

      if (!chosen) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Danh sách phân công đã hết hạn, vui lòng bấm [👤 Phân công tiếp nhận] lại.'
        });
        return;
      }

      const assignerName = getTelegramReporterName(callbackQuery.from);
      await applyIncidentAssignment({
        incidentId,
        assigneeName: chosen.name,
        assigneeUsername: chosen.username,
        assigneeUserId: chosen.telegramUserId,
        assignerName,
        chatId,
        messageId
      });

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: `✅ Đã phân công cho ${chosen.name}!`
      });
      return;
    }

    // 0c. Supervisor wants to type a custom name or @username
    if (data.startsWith('assign_custom:')) {
      const incidentId = data.slice('assign_custom:'.length).trim();
      const assignerName = getTelegramReporterName(callbackQuery.from);
      pendingAssignSessions.set(`${chatId}:${userId}`, {
        incidentId,
        chatId,
        messageId,
        assignerName,
        createdAt: Date.now()
      });

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: 'Hãy nhập tên hoặc @username thành viên được phân công!'
      });

      await telegramApi('sendMessage', {
        chat_id: chatId,
        reply_to_message_id: messageId,
        parse_mode: 'HTML',
        text:
          `👤 <b>PHÂN CÔNG TIẾP NHẬN SỰ CỐ</b>\n` +
          `Vui lòng nhập <b>Họ tên</b> hoặc <b>@username Telegram</b> của thành viên được phân công xử lý (VD: <code>Nguyễn Văn A</code> hoặc <code>@nguyenvana</code>).`
      });
      return;
    }

    // 0d. Cancel assignment picker and restore buttons
    if (data.startsWith('assign_back:')) {
      const incidentId = data.slice('assign_back:'.length).trim();
      const inc = await getIncidentById(incidentId);
      const mode: 'new' | 'accepted' =
        (inc as any)?.status === 'in_progress' || inc?.acceptedBy ? 'accepted' : 'new';

      await telegramApi('editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: { inline_keyboard: buildIncidentKeyboard(incidentId, mode) }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 1. Technician clicked [✅ Tiếp Nhận Xử Lý]
    if (data.startsWith('accept:')) {
      const incidentId = data.slice('accept:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      const nowIso = new Date().toISOString();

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

      await persistIncidentUpdate(incidentId, {
        status: 'in_progress',
        acceptedBy: technicianName,
        acceptedAt: nowIso,
        acceptanceNotes: 'Đã tiếp nhận xử lý trực tiếp qua Telegram @CSVC_DUE_bot'
      });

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

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: acceptedHTML,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: buildIncidentKeyboard(incidentId, 'accepted')
        }
      });

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: `⚙️ ${technicianName} đã tiếp nhận xử lý sự cố!`
      });
      return;
    }

    // 2. Technician clicked [🎉 Đã Khắc Phục Xong]
    if (data.startsWith('resolve:')) {
      const incidentId = data.slice('resolve:'.length).trim();
      const technicianName = getTelegramUserDisplayName(callbackQuery.from);
      const nowIso = new Date().toISOString();
      const defaultNotes = 'Đã kiểm tra và khắc phục sự cố, thiết bị hoạt động bình thường';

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

      await persistIncidentUpdate(
        incidentId,
        {
          status: 'resolved',
          resolvedAt: nowIso,
          responderName: technicianName,
          resolutionNotes: defaultNotes
        },
        incident.deviceSn,
        true
      );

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

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: resolvedHTML,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📝 Nhập chi tiết kết quả xử lý', callback_data: `note:${incidentId}` }]
          ]
        }
      });

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: '✅ Đã đánh dấu sự cố khắc phục hoàn tất!'
      });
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

      await telegramApi('answerCallbackQuery', {
        callback_query_id: callbackId,
        text: 'Hãy gửi tin nhắn mô tả kết quả xử lý!'
      });

      await telegramApi('sendMessage', {
        chat_id: chatId,
        reply_to_message_id: messageId,
        parse_mode: 'HTML',
        text:
          `📝 <b>Nhập kết quả xử lý chi tiết</b> (Ví dụ: <i>Đã thay cáp tín hiệu HDMI và kiểm tra máy chiếu hoạt động bình thường</i>).\n` +
          `Tin nhắn tiếp theo của bạn sẽ được cập nhật trực tiếp vào biên bản sự cố trên Telegram &amp; Hệ thống DUE.`
      });
      return;
    }

    // 4. QR Wizard: Device Selection
    if (data.startsWith('qrdev:')) {
      const sessionKey = `${chatId}:${userId}`;
      const session = qrSessions.get(sessionKey);
      if (!session) {
        await telegramApi('answerCallbackQuery', {
          callback_query_id: callbackId,
          text: 'Phiên báo hỏng đã hết hạn, vui lòng quét lại mã QR phòng học.'
        });
        return;
      }

      const parts = data.split(':');
      if (parts[1] === 'idx') {
        const dev = session.devicesInRoom[Number(parts[2])];
        if (dev) {
          session.selectedDevice = { id: dev.id, name: dev.name, serialNumber: dev.serialNumber };
        }
      } else if (parts[1] === 'std') {
        const stdName = STANDARD_ROOM_EQUIPMENT[Number(parts[2])] || 'Thiết bị phòng học';
        session.selectedDevice = { id: 'custom', name: stdName, serialNumber: 'N/A' };
      }

      session.step = 'select_severity';
      qrSessions.set(sessionKey, session);

      await telegramApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text:
          `🏫 <b>BÁO HỎNG NHANH PHÒNG HỌC - DUE</b>\n\n` +
          `📍 <b>Vị trí:</b> ${escapeTelegramHTML(formatRoomLocation(session.room, session.lectureHall, session.faculty))}\n` +
          `💻 <b>Thiết bị:</b> ${escapeTelegramHTML(session.selectedDevice?.name || 'Thiết bị')}\n\n` +
          `👇 <b>Bước 2/3:</b> Chọn mức độ nghiêm trọng của sự cố:`,
        reply_markup: {
          inline_keyboard: [
            [
              { text: '⚪ THẤP', callback_data: 'qrsev:low' },
              { text: '🟡 TRUNG BÌNH', callback_data: 'qrsev:medium' }
            ],
            [
              { text: '🔴 CAO', callback_data: 'qrsev:high' },
              { text: '🚨 KHẨN CẤP', callback_data: 'qrsev:urgent' }
            ]
          ]
        }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 5. QR Wizard: Severity Selection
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
          inline_keyboard: QUICK_FAULTS.map((fault, idx) => [
            { text: `⚡ ${fault}`, callback_data: `qrfault:${idx}` }
          ])
        }
      });

      await telegramApi('answerCallbackQuery', { callback_query_id: callbackId });
      return;
    }

    // 6. QR Wizard: Quick Fault Button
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

      const faultDesc = QUICK_FAULTS[Number(data.slice('qrfault:'.length))] || 'Thiết bị gặp sự cố cần kiểm tra';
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
          `📝 ${escapeTelegramHTML(faultDesc)}`
      });

      await finalizeTelegramQrIncident(chatId, userId, session, faultDesc);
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
    for (const [k, s] of assignPickerCache.entries()) {
      if (now - s.createdAt > 15 * 60 * 1000) assignPickerCache.delete(k);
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

    // Command: /dangky or /ktv (register technician into [👤 Phân công tiếp nhận] quick list)
    if (text.toLowerCase().startsWith('/dangky') || text.toLowerCase().startsWith('/ktv')) {
      const customLabel = text.replace(/^\/(dangky|ktv)(@\S+)?/i, '').trim();
      const fromName =
        customLabel ||
        [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim() ||
        (msg.from?.username ? `@${msg.from.username}` : `KTV #${userId}`);
      const tgUsername = typeof msg.from?.username === 'string' ? msg.from.username.replace(/^@+/, '') : undefined;

      const updatedList = sanitizeTechniciansList([
        ...configuredTechnicians.filter(t => t.telegramUserId !== userId && t.name.toLowerCase() !== fromName.toLowerCase()),
        {
          id: `tg_${userId}`,
          name: fromName,
          username: tgUsername,
          telegramUserId: userId
        }
      ]);
      configuredTechnicians = updatedList;

      const db = getFirestoreDb();
      if (db) {
        try {
          await setDoc(
            doc(db, 'settings', 'app_config'),
            { telegramTechnicians: updatedList, updatedAt: new Date().toISOString() },
            { merge: true }
          );
        } catch (dbErr) {
          console.warn('[Telegram] Could not save registered technician:', dbErr);
        }
      }

      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text:
          `✅ Đã đăng ký <b>${escapeTelegramHTML(fromName)}</b>${tgUsername ? ` (@${escapeTelegramHTML(tgUsername)})` : ''} vào danh sách <b>[👤 Phân công tiếp nhận]</b>!\n` +
          `Từ giờ tổ trưởng có thể bấm chọn tên bạn ngay dưới mỗi tin báo sự cố.`
      });
      return;
    }

    // Pending custom assignee name / @username input
    const pendingAssign = pendingAssignSessions.get(sessionKey);
    if (pendingAssign && !text.startsWith('/')) {
      pendingAssignSessions.delete(sessionKey);
      const mentionMatch = text.match(/@([A-Za-z0-9_]{3,})/);
      const extractedUsername = mentionMatch ? mentionMatch[1] : undefined;
      const cleanedName = text.replace(/@[A-Za-z0-9_]{3,}/g, '').trim() || (extractedUsername ? `@${extractedUsername}` : text);

      await applyIncidentAssignment({
        incidentId: pendingAssign.incidentId,
        assigneeName: cleanedName,
        assigneeUsername: extractedUsername,
        assignerName: pendingAssign.assignerName,
        chatId: pendingAssign.chatId,
        messageId: pendingAssign.messageId
      });
      return;
    }

    // Pending technician resolution note update
    const pendingNote = pendingNoteSessions.get(sessionKey);
    if (pendingNote && !text.startsWith('/')) {
      pendingNoteSessions.delete(sessionKey);
      const incident = await getIncidentById(pendingNote.incidentId);
      const nowIso = new Date().toISOString();

      await persistIncidentUpdate(
        pendingNote.incidentId,
        {
          status: 'resolved',
          resolutionNotes: text,
          responderName: pendingNote.technicianName,
          resolvedAt: incident?.resolvedAt || nowIso
        },
        incident?.deviceSn,
        true
      );

      if (incident) {
        const updated = {
          ...incident,
          resolutionNotes: text,
          responderName: pendingNote.technicianName
        };
        rememberIncident(pendingNote.incidentId, updated);

        const resolvedHTML = buildIncidentTelegramHTML(updated, 'resolved', {
          technicianName: pendingNote.technicianName,
          resolutionNotes: text,
          timestamp: updated.resolvedAt || nowIso
        });

        await telegramApi('editMessageText', {
          chat_id: pendingNote.chatId,
          message_id: pendingNote.messageId,
          text: resolvedHTML,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [] }
        });
      }

      await telegramApi('sendMessage', {
        chat_id: chatId,
        parse_mode: 'HTML',
        text: `✅ Đã cập nhật kết quả xử lý vào biên bản sự cố &amp; đồng bộ về Hệ thống Quản lý Thiết bị DUE!`
      });
      return;
    }

    // Active QR Wizard waiting for free-text fault description
    const activeQrSession = qrSessions.get(sessionKey);
    if (activeQrSession && activeQrSession.step === 'describe_fault' && !text.startsWith('/')) {
      await finalizeTelegramQrIncident(chatId, userId, activeQrSession, text);
      return;
    }

    // Command: /baohong Room - Device - Description
    if (text.toLowerCase().startsWith('/baohong')) {
      const content = text.replace(/^\/baohong(@\S+)?/i, '').trim();
      const parts = content.split(/[-|]/).map(s => s.trim()).filter(Boolean);
      if (parts.length < 2) {
        await telegramApi('sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          text:
            `ℹ️ <b>Cú pháp báo hỏng nhanh:</b>\n` +
            `<code>/baohong Phòng D105 - Máy chiếu - Không kết nối được</code>`
        });
        return;
      }

      const [roomPart, devicePart, ...descParts] = parts;
      const devicesInRoom = await fetchDevicesInRoom(roomPart);
      const matchedDev = devicesInRoom.find(d =>
        d.name.toLowerCase().includes(devicePart.toLowerCase())
      );

      const quickSession: QrReportSession = {
        step: 'describe_fault',
        room: matchedDev?.room || formatRoomDisplay(roomPart),
        lectureHall: matchedDev?.lectureHall || '',
        faculty: matchedDev?.faculty || 'Phòng Cơ sở vật chất',
        reporterName: getTelegramReporterName(msg.from),
        devicesInRoom,
        selectedDevice: matchedDev
          ? { id: matchedDev.id, name: matchedDev.name, serialNumber: matchedDev.serialNumber }
          : { id: 'custom', name: devicePart, serialNumber: 'N/A' },
        severity: 'medium',
        createdAt: Date.now()
      };

      await finalizeTelegramQrIncident(
        chatId,
        userId,
        quickSession,
        descParts.join(' - ') || 'Cần kỹ thuật viên kiểm tra sự cố'
      );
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
        if (msg.text) {
          await handleTextMessage(msg);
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

    try {
      const res = await fetch(
        `https://api.telegram.org/bot${token}/getUpdates?offset=${pollingOffset}&timeout=12&allowed_updates=${encodeURIComponent(
          JSON.stringify(['message', 'callback_query'])
        )}`
      );
      const data: any = await res.json();

      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          if (typeof update.update_id === 'number') {
            pollingOffset = Math.max(pollingOffset, update.update_id + 1);
          }
          await handleTelegramUpdate(update);
        }
      } else if (data.error_code === 409) {
        // Webhook is active elsewhere or another poller is running; stop polling gracefully
        pollingActive = false;
        return;
      }
    } catch {
      // Transient network error, back off cleanly
    }

    if (pollingActive && !webhookUrlActive) {
      pollingTimer = setTimeout(() => {
        void pollOnce();
      }, 1500);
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
      await loadConfigFromFirestore();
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

      const mergedTechnicians = await getCandidateTechnicians(resolveChatId());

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
        technicians: configuredTechnicians,
        discoveredTechnicians: mergedTechnicians
      });
    });

    // 2. Save Telegram Configuration (Chat ID + optional Bot Token + Technicians list -> Firestore & memory)
    app.post('/api/telegram/config', async (req: Request, res: Response) => {
      try {
        const incomingChatId = sanitizePlainText(req.body?.chatId, 64);
        const incomingToken = normalizeTelegramToken(req.body?.botToken);
        const hasIncomingTechnicians = Array.isArray(req.body?.technicians);
        const incomingTechnicians = hasIncomingTechnicians
          ? sanitizeTechniciansList(req.body.technicians)
          : undefined;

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

        if (incomingTechnicians) {
          configuredTechnicians = incomingTechnicians;
        }

        const db = getFirestoreDb();
        if (db) {
          try {
            const payload: Record<string, any> = { updatedAt: new Date().toISOString() };
            if (incomingChatId) payload.telegramChatId = incomingChatId;
            if (incomingToken) payload.telegramBotToken = incomingToken;
            if (incomingTechnicians) payload.telegramTechnicians = incomingTechnicians;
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
          technicians: configuredTechnicians
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Không thể lưu cấu hình Telegram' });
      }
    });

    // 2b. Assign Incident to a Technician (Web -> Firestore + Telegram in-place update + mention ping)
    app.post('/api/telegram/assign', async (req: Request, res: Response) => {
      try {
        await loadConfigFromFirestore();
        const incidentId = sanitizePlainText(req.body?.incidentId, 120);
        const assigneeName = sanitizePlainText(req.body?.assigneeName, 100);
        const assigneeUsername = sanitizePlainText(req.body?.assigneeUsername, 64).replace(/^@+/, '');
        const assignerName = sanitizePlainText(req.body?.assignerName, 100) || 'Quản trị viên DUE';

        if (!incidentId || !assigneeName) {
          return res.status(400).json({ error: 'Thiếu mã sự cố hoặc tên kỹ thuật viên được phân công.' });
        }

        const result = await applyIncidentAssignment({
          incidentId,
          assigneeName,
          assigneeUsername: assigneeUsername || undefined,
          assignerName
        });

        res.json({ success: true, ...result });
      } catch (err: any) {
        console.error('[Telegram] /api/telegram/assign error:', err);
        res.status(500).json({ error: err?.message || 'Không thể phân công sự cố' });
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
              'Chưa cấu hình TELEGRAM_BOT_TOKEN cho bot @CSVC_DUE_bot. Vui lòng thiết lập token trước khi quét.'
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
        if (!pollingActive) {
          pollingActive = true;
          void pollOnce();
        }

        res.json({ success: true, mode: 'polling' });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi reset Webhook' });
      }
    });

    // 8. Inbound Telegram Webhook Receiver
    app.post('/api/telegram/webhook', async (req: Request, res: Response) => {
      const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
      if (webhookUrlActive && headerSecret && headerSecret !== webhookSecret) {
        return res.status(403).json({ error: 'Invalid webhook secret' });
      }
      // Respond 200 OK immediately so Telegram does not retry while processing
      res.status(200).json({ ok: true });
      await handleTelegramUpdate(req.body);
    });

    // 9. Public Room Devices Lookup (for QR Quick Web Report without requiring login)
    app.get('/api/public/room-devices', async (req: Request, res: Response) => {
      try {
        const room = sanitizePlainText(req.query.room, 80);
        const hall = sanitizePlainText(req.query.hall, 80);
        if (!room) {
          return res.status(400).json({ error: 'Thiếu thông tin phòng học' });
        }
        const roomDevices = await fetchDevicesInRoom(room, hall);
        res.json({
          success: true,
          room: roomDevices[0]?.room || formatRoomDisplay(room),
          lectureHall: hall || roomDevices[0]?.lectureHall || '',
          faculty: roomDevices[0]?.faculty || hall || 'Phòng Cơ sở vật chất',
          devices: roomDevices
        });
      } catch (err: any) {
        res.status(500).json({ error: err?.message || 'Lỗi tải danh sách thiết bị phòng' });
      }
    });

    // 10. Public Quick Room Incident Submit (from Web Room QR -> Firestore + Telegram @CSVC_DUE_bot)
    app.post('/api/public/room-incident', async (req: Request, res: Response) => {
      try {
        const room = sanitizePlainText(req.body?.room, 80);
        const lectureHall = sanitizePlainText(req.body?.lectureHall, 80);
        const faculty = sanitizePlainText(req.body?.faculty, 120) || lectureHall || 'Phòng Cơ sở vật chất';
        const deviceId = sanitizePlainText(req.body?.deviceId, 80) || 'custom';
        const deviceName = sanitizePlainText(req.body?.deviceName, 160);
        const deviceSn = sanitizePlainText(req.body?.deviceSn, 80) || 'N/A';
        const reporterName = sanitizePlainText(req.body?.reporterName, 120) || 'Cán Bộ Khoa / Giảng Đường';
        const description = sanitizePlainText(req.body?.description, 1000);
        const rawSeverity = sanitizePlainText(req.body?.severity, 20).toLowerCase();
        const severity: 'low' | 'medium' | 'high' | 'urgent' = ['low', 'medium', 'high', 'urgent'].includes(rawSeverity)
          ? (rawSeverity as any)
          : 'medium';

        if (!room || !deviceName || !description) {
          return res.status(400).json({
            error: 'Vui lòng cung cấp đầy đủ Tên phòng, Thiết bị và Mô tả sự cố.'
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
          severity,
          status: 'open',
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
          incident: { ...newIncidentDoc, id: createdId },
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
