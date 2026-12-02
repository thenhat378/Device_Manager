import { Device, FunctionalUnit, FunctionalUnitType } from '../types';

export const UNIT_LIMITS = {
  codeMax: 32,
  nameMin: 2,
  nameMax: 150,
  locationMax: 150,
  phoneMax: 40,
  notesMax: 500
} as const;

export const UNIT_TYPE_LABELS: Record<FunctionalUnitType, string> = {
  phong: 'Phòng chức năng',
  khoa: 'Khoa chuyên môn',
  trung_tam: 'Trung tâm',
  vien: 'Viện',
  khac: 'Tổ / Đơn vị khác'
};

export const UNIT_TYPE_OPTIONS: Array<{ value: FunctionalUnitType; label: string }> = [
  { value: 'phong', label: UNIT_TYPE_LABELS.phong },
  { value: 'khoa', label: UNIT_TYPE_LABELS.khoa },
  { value: 'trung_tam', label: UNIT_TYPE_LABELS.trung_tam },
  { value: 'vien', label: UNIT_TYPE_LABELS.vien },
  { value: 'khac', label: UNIT_TYPE_LABELS.khac }
];

export interface FunctionalUnitDraft {
  code: string;
  name: string;
  type: FunctionalUnitType;
  location?: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
}

export interface UnitValidationResult {
  valid: boolean;
  errors: Partial<Record<'name' | 'code' | 'type' | 'location' | 'phone' | 'notes', string>>;
  normalized: FunctionalUnitDraft;
}

export function normalizeUnitName(name: string): string {
  return (name || '').trim().replace(/\s+/g, ' ');
}

export function normalizeUnitCompareKey(name: string): string {
  return normalizeUnitName(name).toLowerCase();
}

export function stripVietnameseDiacritics(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function inferUnitType(name: string): FunctionalUnitType {
  const normalized = normalizeUnitCompareKey(name);
  if (normalized.startsWith('phòng ') || normalized.startsWith('phong ')) {
    return 'phong';
  }
  if (normalized.startsWith('khoa ')) {
    return 'khoa';
  }
  if (
    normalized.startsWith('trung tâm ') ||
    normalized.startsWith('trung tam ') ||
    normalized.startsWith('tt ')
  ) {
    return 'trung_tam';
  }
  if (normalized.startsWith('viện ') || normalized.startsWith('vien ')) {
    return 'vien';
  }
  return 'khac';
}

export function generateUnitCode(name: string): string {
  const clean = normalizeUnitName(name);
  if (!clean) return '';

  const type = inferUnitType(clean);
  const asciiOriginalCase = stripVietnameseDiacritics(clean);

  let prefix = 'DV';
  let remainderOriginal = asciiOriginalCase;

  if (type === 'phong') {
    prefix = 'P';
    remainderOriginal = asciiOriginalCase.replace(/^phong\s+/i, '');
  } else if (type === 'khoa') {
    prefix = 'K';
    remainderOriginal = asciiOriginalCase.replace(/^khoa\s+/i, '');
  } else if (type === 'trung_tam') {
    prefix = 'TT';
    remainderOriginal = asciiOriginalCase.replace(/^(trung tam|tt)\s+/i, '');
  } else if (type === 'vien') {
    prefix = 'V';
    remainderOriginal = asciiOriginalCase.replace(/^vien\s+/i, '');
  }

  const rawTokens = remainderOriginal
    .split(/[^A-Za-z0-9]+/)
    .map(t => t.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return prefix;
  }

  // Single short word or acronym (e.g. "QLCL", "KHTC", "Fintech", "Luat")
  if (rawTokens.length === 1 && rawTokens[0].length <= 10) {
    return `${prefix}-${rawTokens[0].toUpperCase()}`.slice(0, UNIT_LIMITS.codeMax);
  }

  // Multi-word: preserve tokens that are already all-uppercase acronyms (len >= 2), take first letter otherwise
  const abbr = rawTokens
    .map(token => (token.length >= 2 && token === token.toUpperCase() ? token : token[0].toUpperCase()))
    .join('');

  return `${prefix}-${abbr}`.slice(0, UNIT_LIMITS.codeMax);
}

export function slugifyUnitId(name: string, fallbackIndex?: number): string {
  const ascii = stripVietnameseDiacritics(normalizeUnitName(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  if (ascii) {
    return `unit-${ascii}`;
  }
  return `unit-${fallbackIndex ?? Date.now()}`;
}

export function ensureUniqueUnitCode(baseCode: string, usedCodes: Set<string>): string {
  const cleanBase = (baseCode || 'DV').trim().toUpperCase().slice(0, UNIT_LIMITS.codeMax);
  if (!usedCodes.has(cleanBase)) {
    usedCodes.add(cleanBase);
    return cleanBase;
  }
  let suffix = 2;
  while (true) {
    const suffixStr = String(suffix);
    const candidate = `${cleanBase.slice(0, UNIT_LIMITS.codeMax - suffixStr.length)}${suffixStr}`;
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
    suffix++;
  }
}

export function normalizeUniqueUnitCodes(units: FunctionalUnit[]): {
  units: FunctionalUnit[];
  changed: boolean;
} {
  const usedCodes = new Set<string>();
  let changed = false;

  const updated = units.map(unit => {
    const rawCode = (unit.code || generateUnitCode(unit.name)).trim().toUpperCase();
    const uniqueCode = ensureUniqueUnitCode(rawCode, usedCodes);
    if (uniqueCode !== unit.code) {
      changed = true;
      return { ...unit, code: uniqueCode };
    }
    return unit;
  });

  return { units: updated, changed };
}

export function buildDefaultFunctionalUnits(
  defaultNames: string[],
  timestamp: string = new Date().toISOString()
): FunctionalUnit[] {
  const seenNames = new Set<string>();
  const usedCodes = new Set<string>();
  const units: FunctionalUnit[] = [];

  defaultNames.forEach((rawName, idx) => {
    const name = normalizeUnitName(rawName);
    const key = normalizeUnitCompareKey(name);
    if (!name || seenNames.has(key)) return;
    seenNames.add(key);

    const code = ensureUniqueUnitCode(generateUnitCode(name), usedCodes);

    units.push({
      id: slugifyUnitId(name, idx + 1),
      code,
      name,
      type: inferUnitType(name),
      location: '',
      phone: '',
      notes: '',
      isActive: true,
      createdAt: timestamp,
      updatedAt: timestamp
    });
  });

  return units;
}

export function validateUnitInput(
  input: FunctionalUnitDraft,
  existingUnits: FunctionalUnit[],
  editingId?: string | null
): UnitValidationResult {
  const normalizedName = normalizeUnitName(input.name);
  const normalizedCode = (input.code || '').trim().toUpperCase();
  const normalizedLocation = (input.location || '').trim();
  const normalizedPhone = (input.phone || '').trim();
  const normalizedNotes = (input.notes || '').trim();
  const validTypes: FunctionalUnitType[] = ['phong', 'khoa', 'trung_tam', 'vien', 'khac'];

  const errors: UnitValidationResult['errors'] = {};

  if (!normalizedName) {
    errors.name = 'Vui lòng nhập tên đơn vị chức năng.';
  } else if (normalizedName.length < UNIT_LIMITS.nameMin) {
    errors.name = `Tên đơn vị phải có ít nhất ${UNIT_LIMITS.nameMin} ký tự.`;
  } else if (normalizedName.length > UNIT_LIMITS.nameMax) {
    errors.name = `Tên đơn vị không được vượt quá ${UNIT_LIMITS.nameMax} ký tự.`;
  } else {
    const targetKey = normalizeUnitCompareKey(normalizedName);
    const duplicateName = existingUnits.find(
      u => u.id !== editingId && normalizeUnitCompareKey(u.name) === targetKey
    );
    if (duplicateName) {
      errors.name = `Đơn vị "${duplicateName.name}" đã tồn tại trong danh sách.`;
    }
  }

  if (normalizedCode.length > UNIT_LIMITS.codeMax) {
    errors.code = `Mã đơn vị không được vượt quá ${UNIT_LIMITS.codeMax} ký tự.`;
  } else if (normalizedCode && !/^[A-Z0-9._\-/]+$/.test(normalizedCode)) {
    errors.code = 'Mã đơn vị chỉ gồm chữ không dấu, số và ký tự -, _, ., /.';
  } else if (normalizedCode) {
    const duplicateCode = existingUnits.find(
      u => u.id !== editingId && (u.code || '').trim().toUpperCase() === normalizedCode
    );
    if (duplicateCode) {
      errors.code = `Mã đơn vị "${normalizedCode}" đang được dùng bởi "${duplicateCode.name}".`;
    }
  }

  if (!validTypes.includes(input.type)) {
    errors.type = 'Loại đơn vị không hợp lệ.';
  }

  if (normalizedLocation.length > UNIT_LIMITS.locationMax) {
    errors.location = `Vị trí không được vượt quá ${UNIT_LIMITS.locationMax} ký tự.`;
  }

  if (normalizedPhone.length > UNIT_LIMITS.phoneMax) {
    errors.phone = `Số điện thoại không được vượt quá ${UNIT_LIMITS.phoneMax} ký tự.`;
  }

  if (normalizedNotes.length > UNIT_LIMITS.notesMax) {
    errors.notes = `Ghi chú không được vượt quá ${UNIT_LIMITS.notesMax} ký tự.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      code: normalizedCode || generateUnitCode(normalizedName),
      name: normalizedName,
      type: validTypes.includes(input.type) ? input.type : inferUnitType(normalizedName),
      location: normalizedLocation,
      phone: normalizedPhone,
      notes: normalizedNotes,
      isActive: Boolean(input.isActive)
    }
  };
}

export function countDevicesByUnit(
  units: FunctionalUnit[],
  devices: Device[]
): Record<string, number> {
  const countsByNameKey = new Map<string, number>();
  devices.forEach(dev => {
    const key = normalizeUnitCompareKey(dev.location?.faculty || '');
    if (!key) return;
    countsByNameKey.set(key, (countsByNameKey.get(key) || 0) + 1);
  });

  const result: Record<string, number> = {};
  units.forEach(unit => {
    result[unit.id] = countsByNameKey.get(normalizeUnitCompareKey(unit.name)) || 0;
  });
  return result;
}

export type UnitTypeFilterValue = 'ALL' | 'other_group' | FunctionalUnitType;

export function filterFunctionalUnits(
  units: FunctionalUnit[],
  searchQuery: string,
  typeFilter: UnitTypeFilterValue,
  statusFilter: 'ALL' | 'active' | 'inactive' = 'ALL'
): FunctionalUnit[] {
  const q = normalizeUnitCompareKey(searchQuery);
  const qAscii = stripVietnameseDiacritics(q);

  return units
    .filter(unit => {
      if (typeFilter === 'other_group') {
        if (unit.type === 'phong' || unit.type === 'khoa') return false;
      } else if (typeFilter !== 'ALL' && unit.type !== typeFilter) {
        return false;
      }
      if (statusFilter === 'active' && !unit.isActive) return false;
      if (statusFilter === 'inactive' && unit.isActive) return false;

      if (!q) return true;

      const haystack = [
        unit.name,
        unit.code,
        unit.location || '',
        unit.phone || '',
        unit.notes || '',
        UNIT_TYPE_LABELS[unit.type] || ''
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q) || stripVietnameseDiacritics(haystack).includes(qAscii);
    })
    .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      const typeOrder: Record<FunctionalUnitType, number> = {
        phong: 1,
        trung_tam: 2,
        vien: 3,
        khoa: 4,
        khac: 5
      };
      const orderDiff = (typeOrder[a.type] || 9) - (typeOrder[b.type] || 9);
      if (orderDiff !== 0) return orderDiff;
      return a.name.localeCompare(b.name, 'vi');
    });
}

export function mergeUnitNames(
  units: FunctionalUnit[],
  devices: Device[],
  fallbackDefaults: string[] = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const clean = normalizeUnitName(raw);
    const key = normalizeUnitCompareKey(clean);
    if (!clean || seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  if (units.length > 0) {
    units
      .filter(u => u.isActive)
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .forEach(u => pushUnique(u.name));
  } else {
    fallbackDefaults.forEach(pushUnique);
  }

  devices.forEach(dev => {
    if (dev.location?.faculty) {
      pushUnique(dev.location.faculty);
    }
  });

  return result;
}

export function buildUnitStats(units: FunctionalUnit[], devices: Device[]) {
  const deviceCounts = countDevicesByUnit(units, devices);
  const totalUnits = units.length;
  const activeUnits = units.filter(u => u.isActive).length;
  const phongCount = units.filter(u => u.type === 'phong').length;
  const khoaCount = units.filter(u => u.type === 'khoa').length;
  const otherCount = units.filter(u => u.type !== 'phong' && u.type !== 'khoa').length;
  const totalLinkedDevices = Object.values(deviceCounts).reduce((sum, n) => sum + n, 0);

  return {
    totalUnits,
    activeUnits,
    phongCount,
    khoaCount,
    otherCount,
    totalLinkedDevices,
    deviceCounts
  };
}
