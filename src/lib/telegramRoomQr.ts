export const TELEGRAM_BOT_USERNAME = 'phongcsvc_bot';
export const TELEGRAM_BOT_LINK = `https://t.me/${TELEGRAM_BOT_USERNAME}`;
export const TELEGRAM_BOT_DISPLAY_NAME = 'Phòng CSVC';

export type RoomLocationKind = 'classroom' | 'department';

export const STANDARD_ROOM_EQUIPMENT = [
  'Máy chiếu',
  'Màn chiếu',
  'Cáp tín hiệu',
  'Âm thanh',
  'Thiết bị điện',
  'Bàn ghế',
  'Điều hoà',
  'Màn hình Led HT'
] as const;

export const STANDARD_DEPARTMENT_EQUIPMENT = [
  'Máy tính',
  'Máy in',
  'Máy scan',
  'Máy photocopy',
  'Thiết bị điện',
  'Bàn ghế',
  'Điều hoà'
] as const;

export const STANDARD_FAULT_CONDITIONS = [
  'Không lên / không hoạt động',
  'Hoạt động bất thường',
  'Hư hỏng vật lý'
] as const;

export const STANDARD_DEPARTMENT_FAULT_CONDITIONS = [
  'Đổ mực / hết mực',
  'Không lên / không hoạt động',
  'Hoạt động bất thường'
] as const;

export interface DeviceFaultPresetGroup {
  groupKey: string;
  groupLabel: string;
  conditions: readonly string[];
}

export const DEVICE_FAULT_CONDITION_GROUPS: Record<string, DeviceFaultPresetGroup> = {
  projector: {
    groupKey: 'projector',
    groupLabel: 'Máy chiếu',
    conditions: [
      'Không lên',
      'Không kết nối được',
      'Kết nối không xuất tín hiệu'
    ]
  },
  screen: {
    groupKey: 'screen',
    groupLabel: 'Màn chiếu',
    conditions: [
      'Không kéo xuống / cuộn lên được',
      'Động cơ / remote không hoạt động',
      'Kẹt màn / rách màn chiếu'
    ]
  },
  cable: {
    groupKey: 'cable',
    groupLabel: 'Cáp tín hiệu',
    conditions: [
      'Không nhận tín hiệu',
      'Tín hiệu chập chờn / mất màu',
      'Lỏng đầu cắm / đứt cáp'
    ]
  },
  audio: {
    groupKey: 'audio',
    groupLabel: 'Âm thanh / Micro',
    conditions: [
      'Không có âm thanh',
      'Âm thanh rè / hú / nhiễu',
      'Micro không bắt tiếng / hết pin'
    ]
  },
  display: {
    groupKey: 'display',
    groupLabel: 'Màn hình / Tivi / LED',
    conditions: [
      'Không lên màn hình',
      'Không nhận tín hiệu đầu vào',
      'Màn hình bị sọc / nhấp nháy'
    ]
  },
  ac: {
    groupKey: 'ac',
    groupLabel: 'Điều hoà',
    conditions: [
      'Không lên nguồn',
      'Chạy nhưng không mát',
      'Chảy nước dàn lạnh'
    ]
  },
  electrical: {
    groupKey: 'electrical',
    groupLabel: 'Thiết bị điện',
    conditions: [
      'Mất điện / nhảy CB',
      'Đèn không sáng / nhấp nháy',
      'Quạt không quay / ổ cắm hỏng'
    ]
  },
  furniture: {
    groupKey: 'furniture',
    groupLabel: 'Bàn ghế',
    conditions: [
      'Gãy chân / bung mối hàn',
      'Lỏng ốc vít / lung lay',
      'Mặt bàn / ghế nứt vỡ'
    ]
  },
  computer: {
    groupKey: 'computer',
    groupLabel: 'Máy tính',
    conditions: [
      'Không lên nguồn',
      'Lên nguồn không lên màn hình',
      'Lỗi Windows / không vào được mạng'
    ]
  },
  printer: {
    groupKey: 'printer',
    groupLabel: 'Máy in',
    conditions: [
      'Đổ mực / hết mực',
      'Kẹt giấy / không kéo giấy',
      'Không kết nối / không in được'
    ]
  },
  scanner: {
    groupKey: 'scanner',
    groupLabel: 'Máy scan',
    conditions: [
      'Không kết nối được máy tính',
      'Kẹt giấy / không kéo giấy',
      'Bản scan bị sọc / mờ'
    ]
  },
  photocopier: {
    groupKey: 'photocopier',
    groupLabel: 'Máy photocopy',
    conditions: [
      'Đổ mực / hết mực',
      'Kẹt giấy',
      'Bản photo mờ / sọc / báo lỗi'
    ]
  },
  network: {
    groupKey: 'network',
    groupLabel: 'Thiết bị Mạng',
    conditions: [
      'Mất kết nối Internet / Wi-Fi',
      'Mạng chập chờn / chậm',
      'Không nhận dây mạng LAN'
    ]
  }
};

export const ALL_KNOWN_FAULT_CONDITIONS: readonly string[] = Array.from(
  new Set([
    ...STANDARD_FAULT_CONDITIONS,
    ...STANDARD_DEPARTMENT_FAULT_CONDITIONS,
    ...Object.values(DEVICE_FAULT_CONDITION_GROUPS).flatMap(g => g.conditions)
  ])
);

export function getFaultConditionsForDevice(params: {
  deviceName?: string;
  category?: string;
  roomType?: RoomLocationKind;
}): DeviceFaultPresetGroup {
  const combined = `${params.category || ''} ${params.deviceName || ''}`.trim().toLowerCase();

  if (combined) {
    if (/(màn chiếu|man chieu|projection screen)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.screen;
    }
    if (/(máy chiếu|may chieu|projector|sony vpl|viewsonic|epson|panasonic pt)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.projector;
    }
    if (/(cáp tín hiệu|cap tin hieu|hdmi|vga|displayport|dây cáp|day cap|cáp kết nối)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.cable;
    }
    if (/(âm thanh|am thanh|amply|ampli|loa|micro|mic\b|mixer)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.audio;
    }
    if (/(màn hình|man hinh|led ht|bảng tương tác|bang tuong tac|tivi|\btv\b|monitor)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.display;
    }
    if (/(điều hoà|điều hòa|dieu hoa|máy lạnh|may lanh)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.ac;
    }
    if (/(photocopy|máy photo|may photo|ricoh|toshiba e-studio|xerox)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.photocopier;
    }
    if (/(máy in|may in|printer|laserjet|canon lbp|brother hl)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.printer;
    }
    if (/(máy scan|may scan|máy quét|may quet|scanner)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.scanner;
    }
    if (/(máy tính|may tinh|\bpc\b|laptop|desktop|workstation|case\b)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.computer;
    }
    if (/(thiết bị điện|thiet bi dien|đèn|den\b|quạt|quat|ổ cắm|o cam|aptomat|\bcb\b|công tắc|cong tac)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.electrical;
    }
    if (/(bàn ghế|ban ghe|\bbàn\b|\bghế\b|bục giảng|buc giang|\btủ\b)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.furniture;
    }
    if (/(thiết bị mạng|thiet bi mang|\bmạng\b|wifi|wi-fi|router|switch|access point|\bap\b)/i.test(combined)) {
      return DEVICE_FAULT_CONDITION_GROUPS.network;
    }
  }

  return {
    groupKey: 'general',
    groupLabel: params.roomType === 'department' ? 'Thiết bị phòng ban' : 'Thiết bị chung',
    conditions:
      params.roomType === 'department'
        ? STANDARD_DEPARTMENT_FAULT_CONDITIONS
        : STANDARD_FAULT_CONDITIONS
  };
}

export function detectRoomLocationKind(params: {
  room?: string;
  lectureHall?: string;
  faculty?: string;
  roomType?: string | null;
}): RoomLocationKind {
  const explicit = (params.roomType || '').trim().toLowerCase();
  if (explicit === 'department' || explicit === 'dept' || explicit === 'phongban') {
    return 'department';
  }
  if (explicit === 'classroom' || explicit === 'room' || explicit === 'phonghoc') {
    return 'classroom';
  }

  const room = (params.room || '').trim().toLowerCase();
  const hall = (params.lectureHall || '').trim().toLowerCase();

  if (
    /^(giảng đường|khu h|khu giảng đường)\b/i.test(hall) &&
    /^((phòng|p\.?)\s*)?[a-z]{1,2}\d{2,4}$/i.test(room)
  ) {
    return 'classroom';
  }

  const deptKeywords =
    /(phòng ban|khối phòng ban|văn phòng|hành chính|khu hiệu bộ|nhà điều hành|ban giám hiệu|phòng đào tạo|phòng tổ chức|phòng ctsv|phòng kh|phòng qlcl|phòng khtc|phòng cơ sở vật chất|phòng csvc|tổ ngoại ngữ|trung tâm|viện |bộ phận)/i;

  if (deptKeywords.test(hall) || deptKeywords.test(room)) {
    return 'department';
  }

  if (
    /^phòng\s+/i.test(room) &&
    !/^phòng\s+(học|lab|thực hành|[a-z]{1,2}\d{2,4}|\d{3,4})/i.test(room)
  ) {
    return 'department';
  }

  return 'classroom';
}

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
  if (/^(phòng|văn phòng|vp|ban|khoa|trung tâm|viện|tổ|bộ môn|hội trường|lab|xưởng|khu)\b/i.test(cleaned)) {
    return cleaned;
  }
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
    !parts.some(p => p.toLowerCase().includes(cleanFaculty.toLowerCase())) &&
    !cleanFaculty.toLowerCase().includes((room || '').trim().toLowerCase())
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
 * Encodes Room/Department Name + Lecture Hall/Building into a Telegram Bot deep-link `start` parameter
 * strictly adhering to Telegram's 64-character [A-Za-z0-9_-] limit.
 * Prefix `d_` denotes a Department (`roomType = 'department'`); `r_` denotes a Classroom (`'classroom'`).
 */
export function encodeRoomStartParam(
  room: string,
  lectureHall: string,
  roomType?: RoomLocationKind
): string {
  const kindPrefix = roomType === 'department' ? 'd_' : 'r_';
  const compactRoom = compressLocationTokens(room);
  const compactHall = compressLocationTokens(lectureHall);
  let raw = `${compactRoom}|${compactHall}`;
  let encoded = `${kindPrefix}${utf8ToBase64Url(raw)}`;

  // Guarantee <= 64 chars for Telegram deep link specification
  if (encoded.length > 64) {
    const trimmedRoom = compactRoom.slice(0, 20);
    const trimmedHall = compactHall.slice(0, 18);
    raw = `${trimmedRoom}|${trimmedHall}`;
    encoded = `${kindPrefix}${utf8ToBase64Url(raw)}`;
  }
  if (encoded.length > 64) {
    const fallbackSlug = `${room}_${lectureHall}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 61);
    return `${roomType === 'department' ? 'sd_' : 's_'}${fallbackSlug}`.slice(0, 64);
  }
  return encoded;
}

export function decodeRoomStartParam(
  param: string
): { room: string; lectureHall: string; roomType?: RoomLocationKind } | null {
  const cleaned = (param || '').trim();
  if (!cleaned) return null;

  if (cleaned.startsWith('r_') || cleaned.startsWith('d_')) {
    const roomType: RoomLocationKind = cleaned.startsWith('d_') ? 'department' : 'classroom';
    try {
      const decoded = base64UrlToUtf8(cleaned.slice(2));
      const [rawRoom = '', rawHall = ''] = decoded.split('|');
      const room = expandLocationTokens(rawRoom);
      const lectureHall = expandLocationTokens(rawHall);
      if (room || lectureHall) {
        return { room, lectureHall, roomType };
      }
    } catch {
      return null;
    }
  }

  if (cleaned.startsWith('sd_')) {
    const text = cleaned.slice(3).replace(/_/g, ' ').trim();
    return text ? { room: text, lectureHall: '', roomType: 'department' } : null;
  }

  if (cleaned.startsWith('s_')) {
    const text = cleaned.slice(2).replace(/_/g, ' ').trim();
    return text ? { room: text, lectureHall: '', roomType: 'classroom' } : null;
  }

  return null;
}

export function buildRoomTelegramLink(
  room: string,
  lectureHall: string,
  botUsername: string = TELEGRAM_BOT_USERNAME,
  roomType?: RoomLocationKind
): string {
  const startParam = encodeRoomStartParam(room, lectureHall, roomType);
  return `https://t.me/${botUsername}?start=${startParam}`;
}

export function buildRoomWebReportLink(
  origin: string,
  room: string,
  lectureHall: string,
  roomType?: RoomLocationKind,
  faculty?: string
): string {
  const cleanOrigin = (origin || '').replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('reportRoom', room.trim());
  if (lectureHall && lectureHall.trim()) {
    params.set('hall', lectureHall.trim());
  }
  if (faculty && faculty.trim()) {
    params.set('faculty', faculty.trim());
  }
  if (roomType === 'department') {
    params.set('type', 'dept');
  } else if (roomType === 'classroom') {
    params.set('type', 'classroom');
  }
  return `${cleanOrigin}/?${params.toString()}`;
}

export interface ParsedQrResult {
  type: 'device' | 'room';
  value: string;
  lectureHall?: string;
  faculty?: string;
  roomType?: RoomLocationKind;
}

export function parseScannedQrPayload(rawValue: string): ParsedQrResult {
  const raw = (rawValue || '').trim();

  // 1. URL formats (Telegram deep link OR Web quick report URL OR Device URL)
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase();

      // Telegram Bot deep link: https://t.me/phongcsvc_bot?start=r_... or d_...
      if (host === 't.me' || host === 'telegram.me' || host.endsWith('.t.me')) {
        const startParam = url.searchParams.get('start');
        if (startParam) {
          const decoded = decodeRoomStartParam(startParam);
          if (decoded && decoded.room) {
            return {
              type: 'room',
              value: decoded.room,
              lectureHall: decoded.lectureHall || undefined,
              roomType: decoded.roomType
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
      const facultyParam =
        url.searchParams.get('faculty') ||
        url.searchParams.get('unit') ||
        undefined;
      const typeParam = (url.searchParams.get('type') || url.searchParams.get('roomType') || '').toLowerCase();
      const parsedRoomType: RoomLocationKind | undefined =
        typeParam === 'dept' || typeParam === 'department' || typeParam === 'phongban'
          ? 'department'
          : typeParam === 'classroom' || typeParam === 'room' || typeParam === 'phonghoc'
          ? 'classroom'
          : undefined;
      if (roomParam) {
        return {
          type: 'room',
          value: roomParam,
          lectureHall: hallParam,
          faculty: facultyParam,
          ...(parsedRoomType ? { roomType: parsedRoomType } : {})
        };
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
          lectureHall: parsed.lectureHall ? String(parsed.lectureHall) : undefined,
          faculty: parsed.faculty
            ? String(parsed.faculty)
            : parsed.unit
            ? String(parsed.unit)
            : undefined,
          roomType:
            parsed.roomType === 'department' || parsed.roomType === 'classroom'
              ? parsed.roomType
              : undefined
        };
      }
      if (parsed.sn) {
        return { type: 'device', value: String(parsed.sn) };
      }
    }
  } catch {
    // Not JSON
  }

  // 3. Explicit ROOM: prefix (supports ROOM:room|hall|faculty)
  if (raw.toUpperCase().startsWith('ROOM:')) {
    const rest = raw.slice(5).trim();
    const [roomPart, hallPart, facultyPart] = rest.split('|');
    return {
      type: 'room',
      value: (roomPart || '').trim(),
      lectureHall: hallPart ? hallPart.trim() : undefined,
      faculty: facultyPart ? facultyPart.trim() : undefined
    };
  }

  // 4. Multi-line detailed device QR payload (e.g. "Mã SN: PC-D105-01\nThiết bị: ...")
  const snLineMatch = raw.match(/^(?:Mã\s*(?:SN|Serial\s*Number)|SN)\s*:\s*([^\r\n]+)/im);
  if (snLineMatch && snLineMatch[1]) {
    const extractedSn = snLineMatch[1].trim();
    if (extractedSn) {
      return { type: 'device', value: extractedSn };
    }
  }

  // 5. Plain text fallback (treated as device SN/ID unless matched to room by caller)
  return { type: 'device', value: raw };
}

export interface DeviceQrSource {
  serialNumber: string;
  name: string;
  category?: string;
  specs?: string;
  assignedUser?: string;
  purchaseDate?: string;
  location?: {
    faculty?: string;
    lectureHall?: string;
    room?: string;
  };
  hardwareProfile?: {
    cpu?: string;
    ram?: string;
    mainboard?: string;
    storage?: string;
    gpu?: string;
    hostname?: string;
    biosSerial?: string;
    os?: string;
  };
}

export function isDetailedSpecQrCategory(category?: string, name?: string): boolean {
  const cat = (category || '').trim().toLowerCase();
  const devName = (name || '').trim().toLowerCase();
  const combined = `${cat} ${devName}`;
  return (
    combined.includes('máy tính') ||
    combined.includes('may tinh') ||
    combined.includes('máy in') ||
    combined.includes('may in') ||
    combined.includes('máy scan') ||
    combined.includes('may scan') ||
    combined.includes('máy quét') ||
    combined.includes('photocopy') ||
    combined.includes('máy photo') ||
    combined.includes('may photo') ||
    combined.includes('printer') ||
    combined.includes('scanner') ||
    combined.includes('laptop') ||
    /\bpc\b/.test(combined)
  );
}

export function formatDeviceSpecsForQr(device: Pick<DeviceQrSource, 'specs' | 'hardwareProfile'>): string {
  const rawSpecs = (device.specs || '').trim();
  if (rawSpecs) {
    return rawSpecs;
  }

  const hw = device.hardwareProfile;
  if (!hw) return '';

  const parts: string[] = [];
  if (hw.cpu?.trim()) parts.push(`CPU: ${hw.cpu.trim()}`);
  if (hw.ram?.trim()) parts.push(`RAM: ${hw.ram.trim()}`);
  if (hw.mainboard?.trim()) parts.push(`Main: ${hw.mainboard.trim()}`);
  if (hw.storage?.trim()) parts.push(`Ổ cứng: ${hw.storage.trim()}`);
  if (hw.gpu?.trim()) parts.push(`GPU: ${hw.gpu.trim()}`);
  if (hw.hostname?.trim()) parts.push(`Tên máy: ${hw.hostname.trim()}`);
  if (hw.biosSerial?.trim()) parts.push(`Serial: ${hw.biosSerial.trim()}`);
  if (hw.os?.trim()) parts.push(`HĐH: ${hw.os.trim()}`);
  return parts.join('\n');
}

export function buildDeviceQrPayload(device: DeviceQrSource): string {
  const sn = (device.serialNumber || '').trim();
  if (!isDetailedSpecQrCategory(device.category, device.name)) {
    return sn;
  }

  const lines: string[] = [];
  if (sn) lines.push(`Mã SN: ${sn}`);
  if (device.name?.trim()) lines.push(`Thiết bị: ${device.name.trim()}`);
  if (device.category?.trim()) lines.push(`Phân loại: ${device.category.trim()}`);

  const fullSpecs = formatDeviceSpecsForQr(device)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .join(' | ');

  if (fullSpecs) {
    const compactSpecs = fullSpecs.length > 260 ? `${fullSpecs.slice(0, 257)}...` : fullSpecs;
    lines.push(`Thông số kỹ thuật: ${compactSpecs}`);
  }

  if (device.assignedUser?.trim()) {
    lines.push(`Người sử dụng: ${device.assignedUser.trim()}`);
  }

  const loc = formatRoomLocation(
    device.location?.room,
    device.location?.lectureHall,
    device.location?.faculty
  );
  if (loc && loc !== 'Không rõ vị trí') {
    lines.push(`Vị trí: ${loc}`);
  }

  if (device.purchaseDate?.trim()) {
    lines.push(`Ngày sử dụng: ${device.purchaseDate.trim()}`);
  }

  return lines.join('\n') || sn;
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
  roomType?: RoomLocationKind;
  assignedUser?: string;
  severity?: string;
  reporterName?: string;
  faultCondition?: string;
  faultNotes?: string;
  description?: string;
  reportedAt?: string;
  acceptedBy?: string;
  acceptedAt?: string;
  responderName?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  assignmentMode?: 'individual' | 'team';
  teamSize?: number;
  teamLeadName?: string;
  teamLeadUsername?: string;
  teamLeadTelegramUserId?: string;
  teamMembers?: string[];
  leaderConfirmed?: boolean;
  leaderConfirmedAt?: string;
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
 * Formats the exact Telegram notification templates for New, Accepted, and Resolved incidents
 * across both Classrooms and Offices/Departments.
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
  const kind = detectRoomLocationKind({
    room: incident.room,
    lectureHall: incident.lectureHall,
    faculty: incident.faculty,
    roomType: incident.roomType
  });
  const isDept = kind === 'department';
  const deviceDisplay = formatDeviceLine(incident.deviceName, incident.deviceSn);
  const locationLabel = isDept ? 'Đơn vị / Phòng' : 'Vị trí';
  const locationDisplay = escapeTelegramHTML(
    formatRoomLocation(incident.room, incident.lectureHall, incident.faculty)
  );
  const severityDisplay = formatSeverityBadge(incident.severity);
  const reporterDisplay = escapeTelegramHTML(incident.reporterName || 'Cán Bộ Khoa / Giảng Đường');
  const assignedUserDisplay = (incident.assignedUser || '').trim()
    ? escapeTelegramHTML(incident.assignedUser!.trim())
    : '';
  const rawCondition = (incident.faultCondition || '').trim();
  const conditionDisplay = rawCondition ? escapeTelegramHTML(rawCondition) : '';
  const timeDisplay = formatVietnamTimestamp(options?.timestamp || new Date());

  const isTeamTask =
    incident.assignmentMode === 'team' ||
    Boolean(incident.teamLeadName) ||
    (Array.isArray(incident.teamMembers) && incident.teamMembers.length > 0) ||
    (typeof incident.teamSize === 'number' && incident.teamSize >= 2);
  const cleanMembers = Array.isArray(incident.teamMembers)
    ? incident.teamMembers.map(m => String(m || '').trim()).filter(Boolean)
    : [];
  const effectiveTeamSize =
    typeof incident.teamSize === 'number' && incident.teamSize >= 2
      ? incident.teamSize
      : cleanMembers.length > 0
      ? cleanMembers.length + 1
      : 0;
  const teamMembersLine =
    cleanMembers.length > 0
      ? `🤝 <b>Thành viên phối hợp:</b> ${escapeTelegramHTML(cleanMembers.join(', '))}\n`
      : '';
  const teamSizeLine =
    effectiveTeamSize >= 2
      ? `👥 <b>Quy mô nhóm:</b> ${effectiveTeamSize} người\n`
      : '';

  if (eventType === 'accepted') {
    const techDisplay = escapeTelegramHTML(
      options?.technicianName || incident.teamLeadName || incident.acceptedBy || 'Kỹ thuật viên (Kỹ thuật DUE)'
    );
    const leadMention = incident.teamLeadName
      ? formatTelegramMentionHTML(
          incident.teamLeadName,
          incident.teamLeadUsername,
          incident.teamLeadTelegramUserId
        )
      : techDisplay;

    if (isTeamTask) {
      const statusLine = incident.leaderConfirmed
        ? `📌 <b>Trạng thái:</b> 🟡 Trưởng nhóm đã nhận việc &amp; đang triển khai`
        : `📌 <b>Trạng thái:</b> 🟠 Đã giao nhóm — Chờ Trưởng nhóm bấm nhận việc`;
      const headerTitle = incident.leaderConfirmed
        ? `👥 <b>NHÓM ĐANG TRIỂN KHAI CÔNG VIỆC</b> 👥`
        : `👥 <b>PHÂN CÔNG NHÓM THỰC HIỆN CÔNG VIỆC</b> 👥`;
      return (
        `${headerTitle}\n\n` +
        `📍 <b>${locationLabel}:</b> ${locationDisplay}\n` +
        `💻 <b>Hạng mục / Thiết bị:</b> ${deviceDisplay}\n` +
        (assignedUserDisplay ? `🧑‍💼 <b>Người sử dụng:</b> ${assignedUserDisplay}\n` : '') +
        (conditionDisplay ? `⚠️ <b>Tình trạng:</b> ${conditionDisplay}\n` : '') +
        `🚦 <b>Mức độ:</b> ${severityDisplay}\n` +
        `👤 <b>Người báo / Giao:</b> ${reporterDisplay}\n` +
        `👑 <b>Trưởng nhóm phụ trách:</b> ${leadMention}\n` +
        teamSizeLine +
        teamMembersLine +
        `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
        `${statusLine}\n\n` +
        `💻 Hệ thống Quản lý Thiết bị DUE`
      );
    }

    return (
      `⚙️ <b>TIẾP NHẬN XỬ LÝ SỰ CỐ</b> ⚙️\n\n` +
      `📍 <b>${locationLabel}:</b> ${locationDisplay}\n` +
      `💻 <b>Thiết bị:</b> ${deviceDisplay}\n` +
      (assignedUserDisplay ? `🧑‍💼 <b>Người sử dụng:</b> ${assignedUserDisplay}\n` : '') +
      (conditionDisplay ? `⚠️ <b>Tình trạng:</b> ${conditionDisplay}\n` : '') +
      `🚦 <b>Mức độ:</b> ${severityDisplay}\n` +
      `👤 <b>Người báo:</b> ${reporterDisplay}\n` +
      `👨‍🔧 <b>Kỹ thuật tiếp nhận:</b> ${techDisplay}\n` +
      `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
      `📌 <b>Trạng thái:</b> 🟡 Đang kiểm tra &amp; xử lý\n\n` +
      `💻 Hệ thống Quản lý Thiết bị DUE`
    );
  }

  if (eventType === 'resolved') {
    const resolverDisplay = escapeTelegramHTML(
      options?.technicianName || incident.responderName || incident.teamLeadName || incident.acceptedBy || 'Kỹ thuật viên (Kỹ thuật DUE)'
    );
    const notesDisplay = escapeTelegramHTML(
      options?.resolutionNotes || incident.resolutionNotes || 'Đã kiểm tra và khắc phục sự cố, thiết bị hoạt động bình thường'
    );
    return (
      `✅ <b>${isTeamTask ? 'CÔNG VIỆC NHÓM ĐÃ HOÀN THÀNH' : 'SỰ CỐ ĐÃ ĐƯỢC KHẮC PHỤC HOÀN TẤT'}</b> ✅\n\n` +
      `📍 <b>${locationLabel}:</b> ${locationDisplay}\n` +
      `💻 <b>${isTeamTask ? 'Hạng mục / Thiết bị' : 'Thiết bị'}:</b> ${deviceDisplay}\n` +
      (assignedUserDisplay ? `🧑‍💼 <b>Người sử dụng:</b> ${assignedUserDisplay}\n` : '') +
      (conditionDisplay ? `⚠️ <b>Tình trạng ban đầu:</b> ${conditionDisplay}\n` : '') +
      `👤 <b>Người báo:</b> ${reporterDisplay}\n` +
      (isTeamTask
        ? `👑 <b>Trưởng nhóm báo cáo:</b> ${resolverDisplay}\n` + teamSizeLine + teamMembersLine
        : `👨‍🔧 <b>Kỹ thuật xử lý:</b> ${resolverDisplay}\n`) +
      `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
      `📝 <b>${isTeamTask ? 'Báo cáo kết quả hoàn thành' : 'Kết quả xử lý'}:</b>\n` +
      `${notesDisplay}\n\n` +
      `📌 <b>Trạng thái:</b> 🟢 Đã hoàn thành\n\n` +
      `💻 Hệ thống Quản lý Thiết bị DUE`
    );
  }

  // Default: 'new'
  const rawNotes = (incident.faultNotes || '').trim();
  const rawDesc = (incident.description || '').trim();
  const extraDescText =
    rawNotes || (rawCondition && rawDesc === rawCondition ? '' : rawDesc);
  const descDisplay = extraDescText ? escapeTelegramHTML(extraDescText) : '';
  const headerTitle = isDept
    ? `🚨 <b>BÁO HỎNG THIẾT BỊ PHÒNG BAN</b> 🚨`
    : `🚨 <b>BÁO HỎNG THIẾT BỊ PHÒNG HỌC</b> 🚨`;

  return (
    `${headerTitle}\n\n` +
    `📍 <b>${locationLabel}:</b> ${locationDisplay}\n` +
    `💻 <b>Thiết bị:</b> ${deviceDisplay}\n` +
    (assignedUserDisplay ? `🧑‍💼 <b>Người sử dụng:</b> ${assignedUserDisplay}\n` : '') +
    (conditionDisplay ? `⚠️ <b>Tình trạng:</b> ${conditionDisplay}\n` : '') +
    `🚦 <b>Mức độ:</b> ${severityDisplay}\n` +
    `👤 <b>Người báo:</b> ${reporterDisplay}\n` +
    `⏰ <b>Thời gian:</b> ${timeDisplay}\n\n` +
    (descDisplay
      ? `📝 <b>Mô tả thêm:</b> ${descDisplay}\n\n`
      : !conditionDisplay
      ? `📝 <b>Mô tả:</b> Yêu cầu kỹ thuật viên kiểm tra trực tiếp\n\n`
      : '') +
    `💻 Hệ thống Quản lý Thiết bị DUE`
  );
}

function formatPlainDeviceLine(deviceName?: string, deviceSn?: string): string {
  const name = (deviceName || 'Thiết bị phòng học').trim();
  const sn = (deviceSn || '').trim();
  if (sn && sn.toUpperCase() !== 'N/A' && sn !== 'Không rõ SN' && !sn.startsWith('SN-CB-')) {
    return `${name} (SN: ${sn})`;
  }
  return name;
}
