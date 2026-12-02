import { CampusArea, CampusAreaType, Device } from '../types';
import { LECTURE_HALLS } from '../data/mockData';
import { stripVietnameseDiacritics } from './unitUtils';

export const AREA_LIMITS = {
  codeMax: 32,
  nameMin: 2,
  nameMax: 150,
  floorsMax: 120,
  descriptionMax: 500
} as const;

export const AREA_TYPE_LABELS: Record<CampusAreaType, string> = {
  lecture_hall: 'Khu Giảng đường',
  functional_zone: 'Khu Chức năng'
};

export const AREA_TYPE_OPTIONS: Array<{ value: CampusAreaType; label: string }> = [
  { value: 'lecture_hall', label: AREA_TYPE_LABELS.lecture_hall },
  { value: 'functional_zone', label: AREA_TYPE_LABELS.functional_zone }
];

export const DEFAULT_FUNCTIONAL_ZONES: string[] = [
  'Nhà Điều hành',
  'Khối Phòng ban / Hiệu bộ',
  'Khu Văn phòng Khoa',
  'Trung tâm / Viện',
  'Thư viện & Học liệu',
  'Hội trường'
];

export interface CampusAreaDraft {
  code: string;
  name: string;
  type: CampusAreaType;
  floors?: string;
  description?: string;
  isActive: boolean;
}

export interface AreaValidationResult {
  valid: boolean;
  errors: Partial<Record<'name' | 'code' | 'type' | 'floors' | 'description', string>>;
  normalized: CampusAreaDraft;
}

export function normalizeAreaName(name: string): string {
  return (name || '').trim().replace(/\s+/g, ' ');
}

export function normalizeAreaCompareKey(name: string): string {
  return normalizeAreaName(name).toLowerCase();
}

export function inferAreaType(name: string): CampusAreaType {
  const normalized = normalizeAreaCompareKey(name);
  const ascii = stripVietnameseDiacritics(normalized);
  if (
    /(nha dieu hanh|phong ban|hieu bo|van phong|trung tam|vien|hanh chinh|thu vien|hoi truong|khu chuc nang|ky tuc xa|nha thi dau|bai xe)/i.test(
      ascii
    )
  ) {
    return 'functional_zone';
  }
  return 'lecture_hall';
}

export function generateAreaCode(name: string, explicitType?: CampusAreaType): string {
  const clean = normalizeAreaName(name);
  if (!clean) return '';

  const type = explicitType || inferAreaType(clean);
  const ascii = stripVietnameseDiacritics(clean);
  const prefix = type === 'lecture_hall' ? 'GD' : 'CN';

  let remainder = ascii;
  if (type === 'lecture_hall') {
    remainder = ascii.replace(/^(giang duong|khu giang duong|toa nha|toa)\s+/i, '');
  } else {
    remainder = ascii.replace(/^(khu chuc nang|khu)\s+/i, '');
  }

  const tokens = remainder
    .split(/[^A-Za-z0-9]+/)
    .map(t => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) return prefix;

  if (tokens.length === 1 && tokens[0].length <= 10) {
    return `${prefix}-${tokens[0].toUpperCase()}`.slice(0, AREA_LIMITS.codeMax);
  }

  const abbr = tokens
    .map(token => (token.length >= 2 && token === token.toUpperCase() ? token : token[0].toUpperCase()))
    .join('');

  return `${prefix}-${abbr}`.slice(0, AREA_LIMITS.codeMax);
}

export function slugifyAreaId(name: string, fallbackIndex?: number): string {
  const ascii = stripVietnameseDiacritics(normalizeAreaName(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  if (ascii) {
    return `area-${ascii}`;
  }
  return `area-${fallbackIndex ?? Date.now()}`;
}

export function ensureUniqueAreaCode(baseCode: string, usedCodes: Set<string>): string {
  const cleanBase = (baseCode || 'KV').trim().toUpperCase().slice(0, AREA_LIMITS.codeMax);
  if (!usedCodes.has(cleanBase)) {
    usedCodes.add(cleanBase);
    return cleanBase;
  }
  let suffix = 2;
  while (true) {
    const suffixStr = String(suffix);
    const candidate = `${cleanBase.slice(0, AREA_LIMITS.codeMax - suffixStr.length)}${suffixStr}`;
    if (!usedCodes.has(candidate)) {
      usedCodes.add(candidate);
      return candidate;
    }
    suffix++;
  }
}

export function normalizeUniqueAreaCodes(areas: CampusArea[]): {
  areas: CampusArea[];
  changed: boolean;
} {
  const usedCodes = new Set<string>();
  let changed = false;

  const updated = areas.map(area => {
    const validType: CampusAreaType =
      area.type === 'lecture_hall' || area.type === 'functional_zone'
        ? area.type
        : inferAreaType(area.name);
    const rawCode = (area.code || generateAreaCode(area.name, validType)).trim().toUpperCase();
    const uniqueCode = ensureUniqueAreaCode(rawCode, usedCodes);
    if (uniqueCode !== area.code || validType !== area.type) {
      changed = true;
      return { ...area, type: validType, code: uniqueCode };
    }
    return area;
  });

  return { areas: updated, changed };
}

export function buildDefaultCampusAreas(
  lectureHalls: string[] = LECTURE_HALLS,
  functionalZones: string[] = DEFAULT_FUNCTIONAL_ZONES,
  timestamp: string = new Date().toISOString()
): CampusArea[] {
  const seenNames = new Set<string>();
  const usedCodes = new Set<string>();
  const areas: CampusArea[] = [];

  const appendBatch = (names: string[], type: CampusAreaType) => {
    names.forEach((rawName, idx) => {
      const name = normalizeAreaName(rawName);
      const key = normalizeAreaCompareKey(name);
      if (!name || seenNames.has(key)) return;
      seenNames.add(key);

      const code = ensureUniqueAreaCode(generateAreaCode(name, type), usedCodes);
      areas.push({
        id: slugifyAreaId(name, areas.length + idx + 1),
        code,
        name,
        type,
        floors: '',
        description:
          type === 'lecture_hall'
            ? 'Khu vực phòng học, giảng đường đào tạo'
            : 'Khu vực làm việc hành chính, phòng ban, chức năng',
        isActive: true,
        createdAt: timestamp,
        updatedAt: timestamp
      });
    });
  };

  appendBatch(lectureHalls, 'lecture_hall');
  appendBatch(functionalZones, 'functional_zone');

  return areas;
}

export function validateAreaInput(
  input: CampusAreaDraft,
  existingAreas: CampusArea[],
  editingId?: string | null
): AreaValidationResult {
  const normalizedName = normalizeAreaName(input.name);
  const normalizedCode = (input.code || '').trim().toUpperCase();
  const normalizedFloors = (input.floors || '').trim();
  const normalizedDescription = (input.description || '').trim();
  const validTypes: CampusAreaType[] = ['lecture_hall', 'functional_zone'];

  const errors: AreaValidationResult['errors'] = {};

  if (!normalizedName) {
    errors.name = 'Vui lòng nhập tên khu vực.';
  } else if (normalizedName.length < AREA_LIMITS.nameMin) {
    errors.name = `Tên khu vực phải có ít nhất ${AREA_LIMITS.nameMin} ký tự.`;
  } else if (normalizedName.length > AREA_LIMITS.nameMax) {
    errors.name = `Tên khu vực không được vượt quá ${AREA_LIMITS.nameMax} ký tự.`;
  } else {
    const targetKey = normalizeAreaCompareKey(normalizedName);
    const duplicateName = existingAreas.find(
      a => a.id !== editingId && normalizeAreaCompareKey(a.name) === targetKey
    );
    if (duplicateName) {
      errors.name = `Khu vực "${duplicateName.name}" đã tồn tại trong danh mục.`;
    }
  }

  if (normalizedCode.length > AREA_LIMITS.codeMax) {
    errors.code = `Mã khu vực không được vượt quá ${AREA_LIMITS.codeMax} ký tự.`;
  } else if (normalizedCode && !/^[A-Z0-9._\-/]+$/.test(normalizedCode)) {
    errors.code = 'Mã khu vực chỉ gồm chữ không dấu, số và ký tự -, _, ., /.';
  } else if (normalizedCode) {
    const duplicateCode = existingAreas.find(
      a => a.id !== editingId && (a.code || '').trim().toUpperCase() === normalizedCode
    );
    if (duplicateCode) {
      errors.code = `Mã khu vực "${normalizedCode}" đang được dùng bởi "${duplicateCode.name}".`;
    }
  }

  if (!validTypes.includes(input.type)) {
    errors.type = 'Loại khu vực không hợp lệ.';
  }

  if (normalizedFloors.length > AREA_LIMITS.floorsMax) {
    errors.floors = `Thông tin tầng / phạm vi không được vượt quá ${AREA_LIMITS.floorsMax} ký tự.`;
  }

  if (normalizedDescription.length > AREA_LIMITS.descriptionMax) {
    errors.description = `Mô tả không được vượt quá ${AREA_LIMITS.descriptionMax} ký tự.`;
  }

  const resolvedType = validTypes.includes(input.type) ? input.type : inferAreaType(normalizedName);

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      code: normalizedCode || generateAreaCode(normalizedName, resolvedType),
      name: normalizedName,
      type: resolvedType,
      floors: normalizedFloors,
      description: normalizedDescription,
      isActive: Boolean(input.isActive)
    }
  };
}

export function countDevicesByArea(
  areas: CampusArea[],
  devices: Device[]
): Record<string, number> {
  const countsByNameKey = new Map<string, number>();
  devices.forEach(dev => {
    const key = normalizeAreaCompareKey(dev.location?.lectureHall || '');
    if (!key) return;
    countsByNameKey.set(key, (countsByNameKey.get(key) || 0) + 1);
  });

  const result: Record<string, number> = {};
  areas.forEach(area => {
    result[area.id] = countsByNameKey.get(normalizeAreaCompareKey(area.name)) || 0;
  });
  return result;
}

export type AreaTypeFilterValue = 'ALL' | CampusAreaType;

export function filterCampusAreas(
  areas: CampusArea[],
  searchQuery: string,
  typeFilter: AreaTypeFilterValue,
  statusFilter: 'ALL' | 'active' | 'inactive' = 'ALL'
): CampusArea[] {
  const q = normalizeAreaCompareKey(searchQuery);
  const qAscii = stripVietnameseDiacritics(q);

  return areas
    .filter(area => {
      if (typeFilter !== 'ALL' && area.type !== typeFilter) return false;
      if (statusFilter === 'active' && !area.isActive) return false;
      if (statusFilter === 'inactive' && area.isActive) return false;

      if (!q) return true;

      const haystack = [
        area.name,
        area.code,
        area.floors || '',
        area.description || '',
        AREA_TYPE_LABELS[area.type] || ''
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q) || stripVietnameseDiacritics(haystack).includes(qAscii);
    })
    .sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.type !== b.type) return a.type === 'lecture_hall' ? -1 : 1;
      return a.name.localeCompare(b.name, 'vi');
    });
}

export function mergeAreaNames(
  areas: CampusArea[],
  devices: Device[] = [],
  options?: {
    type?: CampusAreaType;
    fallbackDefaults?: string[];
    includeDeviceHalls?: boolean;
  }
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const clean = normalizeAreaName(raw);
    const key = normalizeAreaCompareKey(clean);
    if (!clean || seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  const activeAreas = areas.filter(a => a.isActive && (!options?.type || a.type === options.type));

  if (activeAreas.length > 0) {
    // Lecture halls first, then functional zones, alphabetically within each group
    [...activeAreas]
      .sort((a, b) => {
        if (a.type !== b.type) return a.type === 'lecture_hall' ? -1 : 1;
        return a.name.localeCompare(b.name, 'vi');
      })
      .forEach(a => pushUnique(a.name));
  } else if (options?.fallbackDefaults && options.fallbackDefaults.length > 0) {
    options.fallbackDefaults.forEach(pushUnique);
  } else if (options?.type === 'functional_zone') {
    DEFAULT_FUNCTIONAL_ZONES.forEach(pushUnique);
  } else if (options?.type === 'lecture_hall') {
    LECTURE_HALLS.forEach(pushUnique);
  } else {
    LECTURE_HALLS.forEach(pushUnique);
    DEFAULT_FUNCTIONAL_ZONES.forEach(pushUnique);
  }

  if (options?.includeDeviceHalls !== false) {
    devices.forEach(dev => {
      const h = dev.location?.lectureHall || '';
      if (!h) return;
      if (options?.type === 'lecture_hall' && inferAreaType(h) === 'functional_zone') return;
      pushUnique(h);
    });
  }

  return result;
}

export function buildAreaStats(areas: CampusArea[], devices: Device[]) {
  const deviceCounts = countDevicesByArea(areas, devices);
  const totalAreas = areas.length;
  const activeAreas = areas.filter(a => a.isActive).length;
  const lectureHallCount = areas.filter(a => a.type === 'lecture_hall').length;
  const functionalZoneCount = areas.filter(a => a.type === 'functional_zone').length;
  const totalLinkedDevices = Object.values(deviceCounts).reduce((sum, n) => sum + n, 0);

  return {
    totalAreas,
    activeAreas,
    lectureHallCount,
    functionalZoneCount,
    totalLinkedDevices,
    deviceCounts
  };
}
