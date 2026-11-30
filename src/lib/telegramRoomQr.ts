export const TELEGRAM_BOT_USERNAME = 'CSVC_DUE_bot';
export const TELEGRAM_BOT_LINK = `https://t.me/${TELEGRAM_BOT_USERNAME}`;

export const STANDARD_ROOM_EQUIPMENT = [
  'Máy chiếu',
  'Dây cáp HDMI',
  'Dây VGA',
  'Thiết bị điện',
  'Điều hoà',
  'Âm thanh / Micro',
  'Bàn ghế',
  'Mạng / Wi-Fi'
] as const;

export function normalizeRoomName(roomName: string): string {
  if (!roomName) return '';
  return roomName
    .toLowerCase()
    .replace(/^(phòng|phong|p\.|p)\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatRoomDisplay(room: string): string {
  const cleaned = (room || '').trim();
  if (!cleaned) return 'Không rõ phòng';
  if (/^phòng\b/i.test(cleaned)) return cleaned;
  return `Phòng ${cleaned}`;
}

export function formatRoomLocation(room?: string, lectureHall?: string, faculty?: string): string {
  const parts: string[] = [];
  if (room && room.trim()) {
    parts.push(formatRoomDisplay(room));
  }
  const cleanHall = (lectureHall || '').trim();
  const cleanFaculty = (faculty || '').trim();

  if (cleanHall && !parts.some(p => p.toLowerCase().includes(cleanHall.toLowerCase()))) {
    parts.push(cleanHall);
  }
  if (
    cleanFaculty &&
    cleanFaculty.toLowerCase() !== cleanHall.toLowerCase() &&
    !parts.some(p => p.toLowerCase().includes(cleanFaculty.toLowerCase()))
  ) {
    parts.push(cleanFaculty);
  }

  return parts.length > 0 ? parts.join(' - ') : 'Không rõ vị trí';
}

// Compact UTF-8 <-> Base64URL helpers that work in both Browser and Node.js
function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64url: string): string {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) {
    b64 += '=';
  }
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64, 'base64').toString('utf8');
}

function compressLocationTokens(value: string): string {
  return (value || '')
    .trim()
    .replace(/^Giảng đường\s+/i, '~G')
    .replace(/^Khu\s+/i, '~K')
    .replace(/^Phòng\s+/i, '~P')
    .replace(/^Tòa\s+/i, '~T');
}

function expandLocationTokens(value: string): string {
  return (value || '')
    .replace(/^~G/, 'Giảng đường ')
    .replace(/^~K/, 'Khu ')
    .replace(/^~P/, 'Phòng ')
    .replace(/^~T/, 'Tòa ')
    .trim();
}

/**
 * Encodes classroom Room Name + Lecture Hall into a Telegram Bot deep-link `start` parameter
 * strictly adhering to Telegram's 64-character [A-Za-z0-9_-] limit.
 */
export function encodeRoomStartParam(room: string, lectureHall: string): string {
  const compactRoom = compressLocationTokens(room);
  const compactHall = compressLocationTokens(lectureHall);
  let raw = `${compactRoom}|${compactHall}`;
  let encoded = `r_${utf8ToBase64Url(raw)}`;

  // Guarantee <= 64 chars for Telegram deep link specification
  if (encoded.length > 64) {
    const trimmedRoom = compactRoom.slice(0, 20);
    const trimmedHall = compactHall.slice(0, 18);
    raw = `${trimmedRoom}|${trimmedHall}`;
    encoded = `r_${utf8ToBase64Url(raw)}`;
  }
  if (encoded.length > 64) {
    const fallbackSlug = `${room}_${lectureHall}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 61);
    return `s_${fallbackSlug}`;
  }
  return encoded;
}

export function decodeRoomStartParam(param: string): { room: string; lectureHall: string } | null {
  const cleaned = (param || '').trim();
  if (!cleaned) return null;

  if (cleaned.startsWith('r_')) {
    try {
      const decoded = base64UrlToUtf8(cleaned.slice(2));
      const [rawRoom = '', rawHall = ''] = decoded.split('|');
      const room = expandLocationTokens(rawRoom);
      const lectureHall = expandLocationTokens(rawHall);
      if (room || lectureHall) {
        return { room, lectureHall };
      }
    } catch {
      return null;
    }
  }

  if (cleaned.startsWith('s_')) {
    const text = cleaned.slice(2).replace(/_/g, ' ').trim();
    return text ? { room: text, lectureHall: '' } : null;
  }

  return null;
}

export function buildRoomTelegramLink(
  room: string,
  lectureHall: string,
  botUsername: string = TELEGRAM_BOT_USERNAME
): string {
  const startParam = encodeRoomStartParam(room, lectureHall);
  return `https://t.me/${botUsername}?start=${startParam}`;
}

export function buildRoomWebReportLink(origin: string, room: string, lectureHall: string): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('reportRoom', room.trim());
  if (lectureHall && lectureHall.trim()) {
    params.set('hall', lectureHall.trim());
  }
  return `${cleanOrigin}/?${params.toString()}`;
}

export interface ParsedQrResult {
  type: 'device' | 'room';
  value: string;
  lectureHall?: string;
}

export function parseScannedQrPayload(rawValue: string): ParsedQrResult {
  const raw = (rawValue || '').trim();

  // 1. URL formats (Telegram deep link OR Web quick report URL OR Device URL)
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase();

      // Telegram Bot deep link: https://t.me/CSVC_DUE_bot?start=r_...
      if (host === 't.me' || host === 'telegram.me' || host.endsWith('.t.me')) {
        const startParam = url.searchParams.get('start');
        if (startParam) {
          const decoded = decodeRoomStartParam(startParam);
          if (decoded && decoded.room) {
            return {
              type: 'room',
              value: decoded.room,
              lectureHall: decoded.lectureHall || undefined
            };
          }
        }
      }

      const snParam = url.searchParams.get('sn') || url.searchParams.get('serialNumber');
      if (snParam) return { type: 'device', value: snParam };

      const roomParam =
        url.searchParams.get('reportRoom') ||
        url.searchParams.get('room') ||
        url.searchParams.get('roomName');
      const hallParam =
        url.searchParams.get('hall') ||
        url.searchParams.get('lectureHall') ||
        undefined;
      if (roomParam) {
        return { type: 'room', value: roomParam, lectureHall: hallParam };
      }

      const idParam = url.searchParams.get('id') || url.searchParams.get('deviceId');
      if (idParam) return { type: 'device', value: idParam };
    } catch {
      // Fall through to JSON / text parsing
    }
  }

  // 2. JSON format
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (parsed.room) {
        return {
          type: 'room',
          value: String(parsed.room),
          lectureHall: parsed.lectureHall ? String(parsed.lectureHall) : undefined
        };
      }
      if (parsed.sn) {
        return { type: 'device', value: String(parsed.sn) };
      }
    }
  } catch {
    // Not JSON
  }

  // 3. Explicit ROOM: prefix
  if (raw.toUpperCase().startsWith('ROOM:')) {
    const rest = raw.slice(5).trim();
    const [roomPart, hallPart] = rest.split('|');
    return {
      type: 'room',
      value: (roomPart || '').trim(),
      lectureHall: hallPart ? hallPart.trim() : undefined
    };
  }

  // 4. Plain text fallback (treated as device SN/ID unless matched to room by caller)
  return { type: 'device', value: raw };
}

export function escapeTelegramHTML(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function formatVietnamTimestamp(dateInput?: string | Date): string {
  const date = dateInput ? new Date(dateInput) : new Date();
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      hour12: false
    }).formatToParts(safeDate);

    const get = (type: string) => parts.find(p => p.type === type)?.value || '';
    const hour = get('hour').padStart(2, '0');
    const minute = get('minute').padStart(2, '0');
    const second = get('second').padStart(2, '0');
    const day = Number(get('day'));
    const month = Number(get('month'));
    const year = get('year');

    return `${hour}:${minute}:${second} ${day}/${month}/${year}`;
  } catch {
    return safeDate.toLocaleString('vi-VN');
  }
}

export function formatSeverityBadge(severity?: string): string {
  switch ((severity || 'low').toLowerCase()) {
    case 'urgent':
      return '🚨 KHẨN CẤP';
    case 'high':
      return '🔴 CAO';
    case 'medium':
      return '🟡 TRUNG BÌNH';
    case 'low':
    default:
      return '⚪ THẤP';
  }
}

export interface TelegramTeamMember {
  id: string;
  name: string;
  username?: string;
  telegramUserId?: string;
  addedAt?: string;
}

export function normalizeTelegramUsername(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().replace(/^@+/, '').replace(/\s+/g, '');
}

export function formatTelegramMentionHTML(
  name: string,
  username?: string,
  telegramUserId?: string
): string {
  const cleanName = (name || 'Kỹ thuật viên').trim();
  const cleanUser = normalizeTelegramUsername(username);
  if (cleanUser) {
    return `@${escapeTelegramHTML(cleanUser)} (<b>${escapeTelegramHTML(cleanName)}</b>)`;
  }
  if (telegramUserId && /^\d+$/.test(telegramUserId.trim())) {
    return `<a href="tg://user?id=${escapeTelegramHTML(telegramUserId.trim())}">${escapeTelegramHTML(cleanName)}</a>`;
  }
  return `<b>${escapeTelegramHTML(cleanName)}</b>`;
}

export interface IncidentTelegramPayload {
  id?: string;
  deviceName?: string;
  deviceSn?: string;
  room?: string;
  lectureHall?: string;
  faculty?: string;
  severity?: string;
  reporterName?: string;
  description?: string;
  reportedAt?: string;
  acceptedBy?: string;
  acceptedAt?: string;
  responderName?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
}

function formatDeviceLine(deviceName?: string, deviceSn?: string): string {
  const name = (deviceName || 'Thiết bị phòng học').trim();
  const sn = (deviceSn || '').trim();
  if (sn && sn.toUpperCase() !== 'N/A' && sn !== 'Không rõ SN' && !sn.startsWith('SN-CB-')) {
    return `${escapeTelegramHTML(name)} (SN: <code>${escapeTelegramHTML(sn)}</code>)`;
  }
  return escapeTelegramHTML(name);
}

/**
 * Formats the exact Telegram notification templates for New, Accepted, and Resolved incidents.
 */
export function buildIncidentTelegramHTML(
  incident: IncidentTelegramPayload,
  eventType: 'new' | 'accepted' | 'resolved',
  options?: {
    technicianName?: string;
    resolutionNotes?: string;
    timestamp?: string | Date;
  }
): string {
  const deviceDisplay = formatDeviceLine(incident.deviceName, incident.deviceSn);
  const locationDisplay = escapeTelegramHTML(
    formatRoomLocation(incident.room, incident.lectureHall, incident.faculty)
  );
  const severityDisplay = formatSeverityBadge(incident.severity);
  const reporterDisplay = escapeTelegramHTML(incident.reporterName || 'Cán Bộ Khoa / Giảng Đường');
  const timeDisplay = formatVietnamTimestamp(options?.timestamp || new Date());

  if (eventType === 'accepted') {
    const techDisplay = escapeTelegramHTML(
      options?.technicianName || incident.acceptedBy || 'Kỹ thuật viên (Kỹ thuật DUE)'
    );
    return (
      `⚙️ <b>TIẾP NHẬN XỬ LÝ SỰ CỐ</b> ⚙️\n\n` +
      `💻 <b>Thiết bị:</b> ${deviceDisplay}\n` +
      `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
      `⚠️ <b>Mức độ:</b> ${severityDisplay}\n` +
      `👤 <b>Người báo cáo:</b> ${reporterDisplay}\n` +
      `👨‍🔧 <b>Kỹ thuật viên tiếp nhận:</b> ${techDisplay}\n` +
      `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
      `⚠️ <b>Trạng thái:</b> 🟡 Đang kiểm tra &amp; sửa chữa\n\n` +
      `💻 Hệ thống Quản lý Thiết bị DUE`
    );
  }

  if (eventType === 'resolved') {
    const resolverDisplay = escapeTelegramHTML(
      options?.technicianName || incident.responderName || incident.acceptedBy || 'Kỹ thuật viên (Kỹ thuật DUE)'
    );
    const notesDisplay = escapeTelegramHTML(
      options?.resolutionNotes || incident.resolutionNotes || 'Đã kiểm tra và khắc phục sự cố, thiết bị hoạt động bình thường'
    );
    return (
      `✅ <b>SỰ CỐ ĐÃ ĐƯỢC KHẮC PHỤC HOÀN TẤT</b> ✅\n\n` +
      `💻 <b>Thiết bị:</b> ${deviceDisplay}\n` +
      `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
      `👤 <b>Người báo cáo:</b> ${reporterDisplay}\n` +
      `👨‍🔧 <b>Người xử lý:</b> ${resolverDisplay}\n` +
      `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
      `📝 <b>Kết quả xử lý:</b>\n` +
      `${notesDisplay}\n\n` +
      `⚠️ <b>Trạng thái:</b> 🟢 Đã xử lý thành công (Hoạt động bình thường)\n\n` +
      `💻 Hệ thống Quản lý Thiết bị DUE`
    );
  }

  // Default: 'new'
  const descDisplay = escapeTelegramHTML(incident.description || 'Cần kỹ thuật viên kiểm tra trực tiếp');
  return (
    `🚨 <b>BÁO CÁO SỰ CỐ THIẾT BỊ MỚI</b> 🚨\n\n` +
    `💻 <b>Thiết bị:</b> ${deviceDisplay}\n` +
    `📍 <b>Vị trí:</b> ${locationDisplay}\n` +
    `⚠️ <b>Mức độ:</b> ${severityDisplay}\n` +
    `👤 <b>Người báo cáo:</b> ${reporterDisplay}\n` +
    `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
    `📝 <b>Mô tả chi tiết sự cố:</b>\n` +
    `${descDisplay}\n\n` +
    `💻 Hệ thống Quản lý Thiết bị DUE`
  );
}
