import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultCampusAreas,
  buildAreaStats,
  countDevicesByArea,
  filterCampusAreas,
  generateAreaCode,
  inferAreaType,
  mergeAreaNames,
  slugifyAreaId,
  validateAreaInput
} from './areaUtils.ts';
import { CampusArea, Device } from '../types.ts';

test('inferAreaType distinguishes lecture halls from functional zones', () => {
  assert.equal(inferAreaType('Giảng đường A'), 'lecture_hall');
  assert.equal(inferAreaType('Khu H'), 'lecture_hall');
  assert.equal(inferAreaType('Nhà Điều hành'), 'functional_zone');
  assert.equal(inferAreaType('Khối Phòng ban / Hiệu bộ'), 'functional_zone');
  assert.equal(inferAreaType('Thư viện & Học liệu'), 'functional_zone');
});

test('generateAreaCode creates clean uppercase ASCII codes by area type', () => {
  assert.equal(generateAreaCode('Giảng đường A', 'lecture_hall'), 'GD-A');
  assert.equal(generateAreaCode('Khu H', 'lecture_hall'), 'GD-KH');
  assert.equal(generateAreaCode('Nhà Điều hành', 'functional_zone'), 'CN-NDH');
  assert.equal(generateAreaCode('Thư viện', 'functional_zone'), 'CN-TV');
});

test('slugifyAreaId generates clean Firestore-safe IDs', () => {
  assert.equal(slugifyAreaId('Giảng đường A'), 'area-giang-duong-a');
  assert.equal(slugifyAreaId('Nhà Điều hành'), 'area-nha-dieu-hanh');
});

test('buildDefaultCampusAreas builds deduplicated lecture halls and functional zones', () => {
  const areas = buildDefaultCampusAreas(
    ['Giảng đường A', 'Giảng đường A', 'Khu H'],
    ['Nhà Điều hành', 'Hội trường'],
    '2026-01-01T00:00:00.000Z'
  );
  assert.equal(areas.length, 4);
  assert.equal(areas.filter(a => a.type === 'lecture_hall').length, 2);
  assert.equal(areas.filter(a => a.type === 'functional_zone').length, 2);
  assert.equal(new Set(areas.map(a => a.code)).size, 4);
});

test('validateAreaInput rejects empty, duplicate name, duplicate code, and invalid code', () => {
  const existing: CampusArea[] = buildDefaultCampusAreas(
    ['Giảng đường A'],
    ['Nhà Điều hành'],
    '2026-01-01T00:00:00.000Z'
  );

  const emptyRes = validateAreaInput(
    { name: ' ', code: '', type: 'lecture_hall', isActive: true },
    existing
  );
  assert.equal(emptyRes.valid, false);
  assert.ok(emptyRes.errors.name);

  const dupName = validateAreaInput(
    { name: 'giảng đường a', code: 'GD-A2', type: 'lecture_hall', isActive: true },
    existing
  );
  assert.equal(dupName.valid, false);
  assert.ok(dupName.errors.name);

  const dupCode = validateAreaInput(
    { name: 'Giảng đường B', code: 'GD-A', type: 'lecture_hall', isActive: true },
    existing
  );
  assert.equal(dupCode.valid, false);
  assert.ok(dupCode.errors.code);

  const invalidCode = validateAreaInput(
    { name: 'Giảng đường B', code: 'GD B@#', type: 'lecture_hall', isActive: true },
    existing
  );
  assert.equal(invalidCode.valid, false);
  assert.ok(invalidCode.errors.code);

  // Editing same area with same name & code is valid
  const sameEdit = validateAreaInput(
    { name: 'Giảng đường A', code: existing[0].code, type: 'lecture_hall', isActive: true },
    existing,
    existing[0].id
  );
  assert.equal(sameEdit.valid, true);
});

test('filterCampusAreas supports Vietnamese diacritic-insensitive search, type, and status', () => {
  const areas = buildDefaultCampusAreas(
    ['Giảng đường A', 'Giảng đường D'],
    ['Nhà Điều hành', 'Hội trường'],
    '2026-01-01T00:00:00.000Z'
  );
  areas[3].isActive = false;

  const searchRes = filterCampusAreas(areas, 'dieu hanh', 'ALL', 'ALL');
  assert.equal(searchRes.length, 1);
  assert.equal(searchRes[0].name, 'Nhà Điều hành');

  const hallsOnly = filterCampusAreas(areas, '', 'lecture_hall', 'ALL');
  assert.equal(hallsOnly.length, 2);

  const zonesActive = filterCampusAreas(areas, '', 'functional_zone', 'active');
  assert.equal(zonesActive.length, 1);
  assert.equal(zonesActive[0].name, 'Nhà Điều hành');

  const inactiveOnly = filterCampusAreas(areas, '', 'ALL', 'inactive');
  assert.equal(inactiveOnly.length, 1);
  assert.equal(inactiveOnly[0].name, 'Hội trường');
});

test('countDevicesByArea, buildAreaStats, and mergeAreaNames match case-insensitively', () => {
  const areas = buildDefaultCampusAreas(
    ['Giảng đường A'],
    ['Nhà Điều hành'],
    '2026-01-01T00:00:00.000Z'
  );

  const devices: Device[] = [
    {
      id: 'd1',
      serialNumber: 'SN1',
      name: 'Máy chiếu',
      category: 'Máy chiếu',
      location: { faculty: 'Phòng Cơ sở vật chất', lectureHall: 'giảng đường a', room: 'A101' },
      status: 'active',
      purchaseDate: '2025-01-01',
      warrantyUntil: '2027-01-01',
      supplier: 'Sony',
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01'
    },
    {
      id: 'd2',
      serialNumber: 'SN2',
      name: 'Máy in',
      category: 'Máy in',
      location: { faculty: 'Phòng Đào tạo', lectureHall: 'Nhà Điều hành', room: 'P.201' },
      status: 'active',
      purchaseDate: '2025-01-01',
      warrantyUntil: '2027-01-01',
      supplier: 'HP',
      createdAt: '2025-01-01',
      updatedAt: '2025-01-01'
    }
  ];

  const counts = countDevicesByArea(areas, devices);
  assert.equal(counts[areas[0].id], 1);
  assert.equal(counts[areas[1].id], 1);

  const stats = buildAreaStats(areas, devices);
  assert.equal(stats.totalAreas, 2);
  assert.equal(stats.lectureHallCount, 1);
  assert.equal(stats.functionalZoneCount, 1);
  assert.equal(stats.totalLinkedDevices, 2);

  const mergedAll = mergeAreaNames(areas, devices);
  assert.deepEqual(mergedAll, ['Giảng đường A', 'Nhà Điều hành']);

  const mergedHalls = mergeAreaNames(areas, devices, { type: 'lecture_hall' });
  assert.deepEqual(mergedHalls, ['Giảng đường A']);
});
