import { CampusArea, Device, FunctionalUnit, FunctionalUnitType } from '../types';
import { LECTURE_HALLS } from '../data/mockData';
import {
  RoomLocationKind,
  detectRoomLocationKind,
  formatRoomDisplay,
  normalizeRoomName
} from '../lib/telegramRoomQr';
import {
  inferUnitType,
  normalizeUnitCompareKey,
  normalizeUnitName,
  stripVietnameseDiacritics
} from './unitUtils';

export interface QrLocationEntry {
  key: string;
  room: string;
  lectureHall: string;
  faculty: string;
  roomType: RoomLocationKind;
  deviceCount: number;
  source: 'device' | 'unit' | 'custom';
  isCustom?: boolean;
  unitType?: FunctionalUnitType;
  unitCode?: string;
}

export interface CustomQrLocationInput {
  key?: string;
  room: string;
  lectureHall: string;
  faculty: string;
  roomType?: RoomLocationKind;
  unitType?: FunctionalUnitType;
  unitCode?: string;
  deviceCount?: number;
  isCustom?: boolean;
}

export const DEPARTMENT_ONLY_ZONES = [
  'Nhà Điều hành',
  'Khối Phòng ban / Hiệu bộ',
  'Khu Văn phòng Khoa',
  'Trung tâm / Viện'
] as const;

export const DEFAULT_DEPARTMENT_ZONES: string[] = [
  ...DEPARTMENT_ONLY_ZONES,
  ...LECTURE_HALLS
];

export const DEFAULT_CLASSROOM_HALLS: string[] = [...LECTURE_HALLS];

export function isDepartmentOnlyZone(hall?: string): boolean {
  const clean = (hall || '').trim().toLowerCase();
  if (!clean) return false;
  return /(nhà điều hành|nha dieu hanh|phòng ban|phong ban|hiệu bộ|hieu bo|văn phòng|van phong|trung tâm|trung tam|viện|vien|hành chính|hanh chinh)/i.test(
    clean
  );
}

export function getDefaultZoneForUnitType(unitType?: FunctionalUnitType): string {
  switch (unitType) {
    case 'phong':
      return 'Nhà Điều hành';
    case 'khoa':
      return 'Khu Văn phòng Khoa';
    case 'trung_tam':
    case 'vien':
      return 'Trung tâm / Viện';
    case 'khac':
    default:
      return 'Khối Phòng ban / Hiệu bộ';
  }
}

export function makeQrLocationKey(
  roomType: RoomLocationKind,
  room: string,
  lectureHall: string,
  faculty?: string
): string {
  const normRoom = normalizeRoomName(room || '') || (room || '').trim().toLowerCase();
  const normHall = (lectureHall || '').trim().toLowerCase();
  const normFaculty = normalizeUnitCompareKey(faculty || '');
  if (roomType === 'department') {
    return `dept__${normRoom}__${normHall}__${normFaculty}`;
  }
  return `room__${normRoom}__${normHall}`;
}

export interface QrLocationCatalog {
  classrooms: QrLocationEntry[];
  departments: QrLocationEntry[];
}

export function buildQrLocationCatalog(params: {
  devices: Device[];
  units?: FunctionalUnit[];
  customRooms?: CustomQrLocationInput[];
  fallbackFaculties?: string[];
}): QrLocationCatalog {
  const { devices, units = [], customRooms = [], fallbackFaculties = [] } = params;

  const unitByNameKey = new Map<string, FunctionalUnit>();
  const activeUnits: FunctionalUnit[] = [];

  units.forEach(u => {
    const key = normalizeUnitCompareKey(u.name);
    if (!key) return;
    unitByNameKey.set(key, u);
    if (u.isActive) {
      activeUnits.push(u);
    }
  });

  // Count devices per faculty for unit entries
  const deviceCountByFaculty = new Map<string, number>();
  devices.forEach(dev => {
    const fKey = normalizeUnitCompareKey(dev.location?.faculty || '');
    if (fKey) {
      deviceCountByFaculty.set(fKey, (deviceCountByFaculty.get(fKey) || 0) + 1);
    }
  });

  const classroomMap = new Map<string, QrLocationEntry>();
  const departmentMap = new Map<string, QrLocationEntry>();
  const coveredDepartmentUnitKeys = new Set<string>();

  // 1. Classify device rooms
  devices.forEach(dev => {
    const rawRoom = (dev.location?.room || '').trim();
    if (!rawRoom) return;
    const rawHall = (dev.location?.lectureHall || '').trim();
    const rawFaculty = normalizeUnitName(dev.location?.faculty || '');
    const matchedUnit = rawFaculty ? unitByNameKey.get(normalizeUnitCompareKey(rawFaculty)) : undefined;

    const inferredKind = detectRoomLocationKind({
      room: rawRoom,
      lectureHall: rawHall,
      faculty: rawFaculty
    });

    if (inferredKind === 'department' || isDepartmentOnlyZone(rawHall)) {
      const resolvedFaculty = rawFaculty || rawRoom;
      const resolvedHall =
        rawHall ||
        (matchedUnit?.location || '').trim() ||
        getDefaultZoneForUnitType(matchedUnit?.type || inferUnitType(resolvedFaculty));
      const key = makeQrLocationKey('department', rawRoom, resolvedHall, resolvedFaculty);
      const existing = departmentMap.get(key);
      if (existing) {
        existing.deviceCount += 1;
      } else {
        departmentMap.set(key, {
          key,
          room: rawRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          roomType: 'department',
          deviceCount: 1,
          source: 'device',
          unitType: matchedUnit?.type || inferUnitType(resolvedFaculty),
          unitCode: matchedUnit?.code
        });
      }
      if (rawFaculty) {
        coveredDepartmentUnitKeys.add(normalizeUnitCompareKey(rawFaculty));
      }
    } else {
      const resolvedHall = rawHall || 'Khu Giảng đường';
      const key = makeQrLocationKey('classroom', rawRoom, resolvedHall, rawFaculty);
      const existing = classroomMap.get(key);
      if (existing) {
        existing.deviceCount += 1;
        if (!existing.faculty && rawFaculty) existing.faculty = rawFaculty;
      } else {
        classroomMap.set(key, {
          key,
          room: rawRoom,
          lectureHall: resolvedHall,
          faculty: rawFaculty || 'Phòng Cơ sở vật chất',
          roomType: 'classroom',
          deviceCount: 1,
          source: 'device',
          unitType: matchedUnit?.type,
          unitCode: matchedUnit?.code
        });
      }
    }
  });

  // 2. Populate all active Functional Units into Department mode
  const unitRecordsToSeed: Array<{
    name: string;
    type: FunctionalUnitType;
    location: string;
    code?: string;
  }> =
    activeUnits.length > 0
      ? activeUnits.map(u => ({
          name: normalizeUnitName(u.name),
          type: u.type,
          location: (u.location || '').trim(),
          code: u.code
        }))
      : fallbackFaculties
          .map(name => normalizeUnitName(name))
          .filter(Boolean)
          .map(name => ({
            name,
            type: inferUnitType(name),
            location: ''
          }));

  unitRecordsToSeed.forEach(u => {
    const unitKey = normalizeUnitCompareKey(u.name);
    if (!unitKey) return;

    // Ensure every active unit has a clean unit-level QR entry in department mode
    const resolvedZone = u.location || getDefaultZoneForUnitType(u.type);
    const key = makeQrLocationKey('department', u.name, resolvedZone, u.name);
    if (!departmentMap.has(key) && !coveredDepartmentUnitKeys.has(unitKey)) {
      departmentMap.set(key, {
        key,
        room: u.name,
        lectureHall: resolvedZone,
        faculty: u.name,
        roomType: 'department',
        deviceCount: deviceCountByFaculty.get(unitKey) || 0,
        source: 'unit',
        unitType: u.type,
        unitCode: u.code
      });
    }
  });

  // 3. Merge custom rooms into their strict mode bucket
  customRooms.forEach(cr => {
    const cleanRoom = (cr.room || '').trim();
    if (!cleanRoom) return;
    const inferredType: RoomLocationKind =
      cr.roomType ||
      detectRoomLocationKind({
        room: cleanRoom,
        lectureHall: cr.lectureHall,
        faculty: cr.faculty
      });

    if (inferredType === 'department') {
      const cleanFaculty = normalizeUnitName(cr.faculty || cleanRoom);
      const matchedUnit = unitByNameKey.get(normalizeUnitCompareKey(cleanFaculty));
      const resolvedUnitType = cr.unitType || matchedUnit?.type || inferUnitType(cleanFaculty);
      const cleanHall =
        (cr.lectureHall || '').trim() ||
        (matchedUnit?.location || '').trim() ||
        getDefaultZoneForUnitType(resolvedUnitType);
      const key = makeQrLocationKey('department', cleanRoom, cleanHall, cleanFaculty);
      departmentMap.set(key, {
        key,
        room: cleanRoom,
        lectureHall: cleanHall,
        faculty: cleanFaculty,
        roomType: 'department',
        deviceCount: cr.deviceCount || 0,
        source: 'custom',
        isCustom: true,
        unitType: resolvedUnitType,
        unitCode: cr.unitCode || matchedUnit?.code
      });
    } else {
      const cleanHall =
        (cr.lectureHall || '').trim() && !isDepartmentOnlyZone(cr.lectureHall)
          ? cr.lectureHall.trim()
          : DEFAULT_CLASSROOM_HALLS[0] || 'Giảng đường A';
      const cleanFaculty = normalizeUnitName(cr.faculty || '') || 'Phòng Cơ sở vật chất';
      const key = makeQrLocationKey('classroom', cleanRoom, cleanHall, cleanFaculty);
      classroomMap.set(key, {
        key,
        room: cleanRoom,
        lectureHall: cleanHall,
        faculty: cleanFaculty,
        roomType: 'classroom',
        deviceCount: cr.deviceCount || 0,
        source: 'custom',
        isCustom: true
      });
    }
  });

  const classrooms = Array.from(classroomMap.values()).sort((a, b) => {
    const hallCmp = a.lectureHall.localeCompare(b.lectureHall, 'vi');
    if (hallCmp !== 0) return hallCmp;
    return a.room.localeCompare(b.room, 'vi');
  });

  const unitTypeRank: Record<FunctionalUnitType, number> = {
    phong: 1,
    trung_tam: 2,
    vien: 3,
    khoa: 4,
    khac: 5
  };

  const departments = Array.from(departmentMap.values()).sort((a, b) => {
    const rankA = unitTypeRank[a.unitType || 'khac'] || 9;
    const rankB = unitTypeRank[b.unitType || 'khac'] || 9;
    if (rankA !== rankB) return rankA - rankB;
    const facCmp = a.faculty.localeCompare(b.faculty, 'vi');
    if (facCmp !== 0) return facCmp;
    return a.room.localeCompare(b.room, 'vi');
  });

  return { classrooms, departments };
}

export function getClassroomHallOptions(
  classrooms: QrLocationEntry[],
  areas?: CampusArea[]
): string[] {
  const activeLectureHalls = (areas || [])
    .filter(a => a.isActive && a.type === 'lecture_hall')
    .map(a => a.name.trim())
    .filter(Boolean);
  const baseHalls = activeLectureHalls.length > 0 ? activeLectureHalls : DEFAULT_CLASSROOM_HALLS;
  const set = new Set<string>(baseHalls);
  classrooms.forEach(c => {
    const h = (c.lectureHall || '').trim();
    if (h && !isDepartmentOnlyZone(h)) {
      set.add(h);
    }
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
}

export function getDepartmentZoneOptions(
  departments: QrLocationEntry[],
  areas?: CampusArea[]
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  const pushUnique = (value: string) => {
    const clean = (value || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(clean);
  };

  const activeFunctionalZones = (areas || [])
    .filter(a => a.isActive && a.type === 'functional_zone')
    .map(a => a.name);
  const activeLectureHalls = (areas || [])
    .filter(a => a.isActive && a.type === 'lecture_hall')
    .map(a => a.name);

  if (activeFunctionalZones.length > 0 || activeLectureHalls.length > 0) {
    activeFunctionalZones.forEach(pushUnique);
    activeLectureHalls.forEach(pushUnique);
  } else {
    DEFAULT_DEPARTMENT_ZONES.forEach(pushUnique);
  }
  departments.forEach(d => pushUnique(d.lectureHall));

  return ordered;
}

export function filterClassroomEntries(
  classrooms: QrLocationEntry[],
  filters: {
    hallFilter: string;
    facultyFilter: string;
    searchQuery: string;
  }
): QrLocationEntry[] {
  const q = normalizeUnitCompareKey(filters.searchQuery);
  const qAscii = stripVietnameseDiacritics(q);

  return classrooms.filter(entry => {
    if (filters.hallFilter !== 'ALL' && entry.lectureHall !== filters.hallFilter) {
      return false;
    }
    if (
      filters.facultyFilter !== 'ALL' &&
      normalizeUnitCompareKey(entry.faculty) !== normalizeUnitCompareKey(filters.facultyFilter)
    ) {
      return false;
    }
    if (!q) return true;
    const haystack = `${entry.room} ${formatRoomDisplay(entry.room)} ${entry.lectureHall} ${entry.faculty}`.toLowerCase();
    return haystack.includes(q) || stripVietnameseDiacritics(haystack).includes(qAscii);
  });
}

export type DepartmentUnitTypeFilter = 'ALL' | FunctionalUnitType;

export function filterDepartmentEntries(
  departments: QrLocationEntry[],
  filters: {
    unitTypeFilter: DepartmentUnitTypeFilter;
    zoneFilter: string;
    searchQuery: string;
  }
): QrLocationEntry[] {
  const q = normalizeUnitCompareKey(filters.searchQuery);
  const qAscii = stripVietnameseDiacritics(q);

  return departments.filter(entry => {
    if (filters.unitTypeFilter !== 'ALL' && (entry.unitType || 'khac') !== filters.unitTypeFilter) {
      return false;
    }
    if (filters.zoneFilter !== 'ALL' && entry.lectureHall !== filters.zoneFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = `${entry.room} ${entry.lectureHall} ${entry.faculty} ${entry.unitCode || ''}`.toLowerCase();
    return haystack.includes(q) || stripVietnameseDiacritics(haystack).includes(qAscii);
  });
}

export interface QrCardLocationLines {
  roomLine: string;
  hallLine: string;
  unitLine: string;
}

/**
 * Formats the 3 explicit location tiers displayed on every printed QR sticker:
 * 1. Room / Office Name
 * 2. Lecture Hall / Building Area
 * 3. Managing Department / Functional Unit
 */
export function formatQrCardLocationLines(entry: Pick<QrLocationEntry, 'room' | 'lectureHall' | 'faculty' | 'roomType'>): QrCardLocationLines {
  const roomLine = formatRoomDisplay(entry.room);
  const hallLine =
    (entry.lectureHall || '').trim() ||
    (entry.roomType === 'department' ? 'Khối Phòng ban / Hiệu bộ' : 'Khu Giảng đường');
  const unitLine =
    (entry.faculty || '').trim() ||
    (entry.roomType === 'department' ? roomLine : 'Phòng Cơ sở vật chất');

  return {
    roomLine,
    hallLine,
    unitLine
  };
}
