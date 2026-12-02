import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferUnitType,
  generateUnitCode,
  slugifyUnitId,
  buildDefaultFunctionalUnits,
  validateUnitInput,
  countDevicesByUnit,
  filterFunctionalUnits,
  mergeUnitNames,
  buildUnitStats
} from './unitUtils';
import { Device, FunctionalUnit } from '../types';

const sampleDevices: Device[] = [
  {
    id: 'dev-1',
    serialNumber: 'SN-001',
    name: 'Máy chiếu Epson',
    category: 'Máy chiếu',
    location: { faculty: 'Phòng Cơ sở vật chất', lectureHall: 'Giảng đường A', room: 'A101' },
    status: 'active',
    purchaseDate: '2025-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'dev-2',
    serialNumber: 'SN-002',
    name: 'PC Dell',
    category: 'Máy tính',
    location: { faculty: '  phòng cơ sở vật chất  ', lectureHall: 'Khu H', room: 'H201' },
    status: 'active',
    purchaseDate: '2025-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'dev-3',
    serialNumber: 'SN-003',
    name: 'Loa phòng học',
    category: 'Âm thanh (Amply/Loa)',
    location: { faculty: 'Khoa Kinh tế', lectureHall: 'Giảng đường C', room: 'C102' },
    status: 'maintenance_needed',
    purchaseDate: '2025-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z'
  },
  {
    id: 'dev-4',
    serialNumber: 'SN-004',
    name: 'Máy in HP',
    category: 'Máy in',
    location: { faculty: 'Đơn vị cũ chưa có trong bảng', lectureHall: 'Khu H', room: 'H105' },
    status: 'active',
    purchaseDate: '2025-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z'
  }
];

test('inferUnitType detects Vietnamese functional unit prefixes accurately', () => {
  assert.equal(inferUnitType('Phòng Cơ sở vật chất'), 'phong');
  assert.equal(inferUnitType('Khoa Quản trị Kinh doanh'), 'khoa');
  assert.equal(inferUnitType('Trung tâm Tin học - Ngoại ngữ'), 'trung_tam');
  assert.equal(inferUnitType('TT Số & HL'), 'trung_tam');
  assert.equal(inferUnitType('Viện Fintech'), 'vien');
  assert.equal(inferUnitType('Tổ Ngoại ngữ Chuyên ngành'), 'khac');
});

test('generateUnitCode creates clean uppercase ASCII codes', () => {
  assert.equal(generateUnitCode('Phòng Cơ sở vật chất'), 'P-CSVC');
  assert.equal(generateUnitCode('Phòng QLCL'), 'P-QLCL');
  assert.equal(generateUnitCode('Khoa Kinh tế'), 'K-KT');
  assert.equal(generateUnitCode('Viện Fintech'), 'V-FINTECH');
  assert.equal(generateUnitCode('Trung tâm Đào tạo Quốc tế'), 'TT-DTQT');
});

test('slugifyUnitId generates valid Firestore document IDs', () => {
  const id = slugifyUnitId('Phòng Tổ chức - Hành chính');
  assert.equal(id, 'unit-phong-to-chuc-hanh-chinh');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
});

test('buildDefaultFunctionalUnits deduplicates and assigns deterministic IDs', () => {
  const units = buildDefaultFunctionalUnits(
    ['Phòng Cơ sở vật chất', '  phòng cơ sở vật chất ', 'Khoa Kinh tế'],
    '2026-01-01T00:00:00.000Z'
  );
  assert.equal(units.length, 2);
  assert.equal(units[0].id, 'unit-phong-co-so-vat-chat');
  assert.equal(units[0].code, 'P-CSVC');
  assert.equal(units[1].type, 'khoa');
});

test('validateUnitInput rejects empty, duplicate name, duplicate code, and invalid code characters', () => {
  const existing: FunctionalUnit[] = buildDefaultFunctionalUnits(
    ['Phòng Cơ sở vật chất', 'Khoa Kinh tế'],
    '2026-01-01T00:00:00.000Z'
  );

  // Empty name
  const emptyRes = validateUnitInput(
    { code: '', name: '   ', type: 'phong', isActive: true },
    existing
  );
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.name);

  // Case-insensitive duplicate name
  const dupNameRes = validateUnitInput(
    { code: 'P-NEW', name: '  phòng cơ sở vật chất ', type: 'phong', isActive: true },
    existing
  );
  assert.equal(dupNameRes.valid, false);
  assert.ok(dupNameRes.errors.name?.includes('đã tồn tại'));

  // Editing the same unit keeps its own name/code valid
  const selfEditRes = validateUnitInput(
    { code: 'P-CSVC', name: 'Phòng Cơ sở vật chất', type: 'phong', isActive: true },
    existing,
    existing[0].id
  );
  assert.equal(selfEditRes.valid, true);

  // Duplicate code against another unit
  const dupCodeRes = validateUnitInput(
    { code: 'p-csvc', name: 'Phòng Khảo thí', type: 'phong', isActive: true },
    existing
  );
  assert.equal(dupCodeRes.valid, false);
  assert.ok(dupCodeRes.errors.code);

  // Invalid characters in code
  const badCodeRes = validateUnitInput(
    { code: 'PHÒNG #1', name: 'Phòng Mới', type: 'phong', isActive: true },
    existing
  );
  assert.equal(badCodeRes.valid, false);
  assert.ok(badCodeRes.errors.code);

  // Valid new unit with auto-generated code when code left blank
  const okRes = validateUnitInput(
    { code: '', name: '  Phòng   Đảm bảo chất lượng ', type: 'phong', location: 'Tầng 3', isActive: true },
    existing
  );
  assert.equal(okRes.valid, true);
  assert.equal(okRes.normalized.name, 'Phòng Đảm bảo chất lượng');
  assert.equal(okRes.normalized.code, 'P-DBCL');
});

test('countDevicesByUnit and buildUnitStats match unit names case-insensitively', () => {
  const units = buildDefaultFunctionalUnits(
    ['Phòng Cơ sở vật chất', 'Khoa Kinh tế', 'Viện Fintech'],
    '2026-01-01T00:00:00.000Z'
  );
  const counts = countDevicesByUnit(units, sampleDevices);
  assert.equal(counts[units[0].id], 2);
  assert.equal(counts[units[1].id], 1);
  assert.equal(counts[units[2].id], 0);

  const stats = buildUnitStats(units, sampleDevices);
  assert.equal(stats.totalUnits, 3);
  assert.equal(stats.phongCount, 1);
  assert.equal(stats.khoaCount, 1);
  assert.equal(stats.otherCount, 1);
  assert.equal(stats.totalLinkedDevices, 3);
});

test('filterFunctionalUnits supports Vietnamese diacritic-insensitive search, type, and status', () => {
  const units = buildDefaultFunctionalUnits(
    ['Phòng Cơ sở vật chất', 'Khoa Kinh tế', 'Viện Fintech'],
    '2026-01-01T00:00:00.000Z'
  );
  units[2].isActive = false;

  // Diacritic-insensitive search
  const searchRes = filterFunctionalUnits(units, 'co so vat chat', 'ALL', 'ALL');
  assert.equal(searchRes.length, 1);
  assert.equal(searchRes[0].name, 'Phòng Cơ sở vật chất');

  // Filter by type
  const khoaRes = filterFunctionalUnits(units, '', 'khoa', 'ALL');
  assert.equal(khoaRes.length, 1);
  assert.equal(khoaRes[0].name, 'Khoa Kinh tế');

  // Filter by inactive status
  const inactiveRes = filterFunctionalUnits(units, '', 'ALL', 'inactive');
  assert.equal(inactiveRes.length, 1);
  assert.equal(inactiveRes[0].name, 'Viện Fintech');
});

test('mergeUnitNames combines active units with legacy device faculties and falls back when empty', () => {
  const units = buildDefaultFunctionalUnits(
    ['Phòng Cơ sở vật chất', 'Khoa Kinh tế', 'Viện Fintech'],
    '2026-01-01T00:00:00.000Z'
  );
  units[2].isActive = false; // Inactive unit excluded from dropdowns

  const merged = mergeUnitNames(units, sampleDevices, ['Default Fallback']);
  assert.ok(merged.includes('Phòng Cơ sở vật chất'));
  assert.ok(merged.includes('Khoa Kinh tế'));
  assert.ok(merged.includes('Đơn vị cũ chưa có trong bảng'));
  assert.ok(!merged.includes('Viện Fintech'));

  // Empty units falls back to defaults + devices
  const fallbackMerged = mergeUnitNames([], sampleDevices, ['Phòng Đào tạo']);
  assert.ok(fallbackMerged.includes('Phòng Đào tạo'));
  assert.ok(fallbackMerged.includes('Khoa Kinh tế'));
});

test('buildDefaultFunctionalUnits assigns unique codes when acronyms collide (Khoa Kinh tế vs Khoa Kế toán)', () => {
  const units = buildDefaultFunctionalUnits(
    ['Khoa Kinh tế', 'Khoa Kế toán', 'Phòng Cơ sở vật chất', 'Viện Fintech', 'Tổ Ngoại ngữ Chuyên ngành'],
    '2026-01-01T00:00:00.000Z'
  );
  const codes = units.map(u => u.code);
  assert.equal(new Set(codes).size, units.length);
  assert.equal(units[0].code, 'K-KT');
  assert.equal(units[1].code, 'K-KT2');

  // Verify other_group filter returns both Viện and Tổ/Khác
  const otherGroup = filterFunctionalUnits(units, '', 'other_group', 'ALL');
  assert.equal(otherGroup.length, 2);
  assert.ok(otherGroup.some(u => u.name === 'Viện Fintech'));
  assert.ok(otherGroup.some(u => u.name === 'Tổ Ngoại ngữ Chuyên ngành'));
});

