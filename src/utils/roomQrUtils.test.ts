import test from 'node:test';
import assert from 'node:assert/strict';
import { Device, FunctionalUnit } from '../types';
import {
  buildQrLocationCatalog,
  filterClassroomEntries,
  filterDepartmentEntries,
  formatQrCardLocationLines,
  getClassroomHallOptions,
  getDepartmentZoneOptions
} from './roomQrUtils';
import {
  buildIncidentTelegramHTML,
  buildRoomWebReportLink,
  getFaultConditionsForDevice,
  parseScannedQrPayload
} from '../lib/telegramRoomQr';

const sampleUnits: FunctionalUnit[] = [
  {
    id: 'unit-p-csvc',
    code: 'P-CSVC',
    name: 'Phòng Cơ sở vật chất',
    type: 'phong',
    location: 'Khu H',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'unit-p-dt',
    code: 'P-DT',
    name: 'Phòng Đào tạo',
    type: 'phong',
    location: 'Nhà Điều hành',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'unit-k-tkth',
    code: 'K-TKTH',
    name: 'Khoa Thống kê - Tin học',
    type: 'khoa',
    location: 'Giảng đường D',
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'unit-inactive',
    code: 'P-CU',
    name: 'Phòng Cũ Đã Ngừng',
    type: 'phong',
    location: '',
    isActive: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z'
  }
];

const sampleDevices: Device[] = [
  {
    id: 'dev-1',
    serialNumber: 'SN-D105-01',
    name: 'Máy chiếu Sony',
    category: 'Máy chiếu',
    location: {
      faculty: 'Khoa Thống kê - Tin học',
      lectureHall: 'Giảng đường D',
      room: 'D105'
    },
    status: 'active',
    purchaseDate: '2024-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01'
  },
  {
    id: 'dev-2',
    serialNumber: 'SN-A201-01',
    name: 'Loa hội trường',
    category: 'Âm thanh (Amply/Loa)',
    location: {
      faculty: 'Phòng Cơ sở vật chất',
      lectureHall: 'Giảng đường A',
      room: 'A201'
    },
    status: 'active',
    purchaseDate: '2024-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01'
  },
  {
    id: 'dev-3',
    serialNumber: 'SN-DT-01',
    name: 'Máy in HP LaserJet',
    category: 'Máy in',
    location: {
      faculty: 'Phòng Đào tạo',
      lectureHall: 'Nhà Điều hành',
      room: 'Phòng Đào tạo'
    },
    status: 'active',
    purchaseDate: '2024-01-01',
    warrantyUntil: '2027-01-01',
    supplier: 'DUE',
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01'
  }
];

test('buildQrLocationCatalog separates classrooms and populates departments from active units + devices', () => {
  const catalog = buildQrLocationCatalog({
    devices: sampleDevices,
    units: sampleUnits
  });

  // Classrooms should contain D105 and A201 only
  assert.equal(catalog.classrooms.length, 2);
  assert.ok(catalog.classrooms.some(c => c.room === 'D105' && c.lectureHall === 'Giảng đường D'));
  assert.ok(catalog.classrooms.some(c => c.room === 'A201' && c.lectureHall === 'Giảng đường A'));

  // Departments should contain all 3 active units (and exclude inactive unit)
  assert.equal(catalog.departments.length, 3);
  assert.ok(catalog.departments.some(d => d.faculty === 'Phòng Đào tạo' && d.lectureHall === 'Nhà Điều hành'));
  assert.ok(catalog.departments.some(d => d.faculty === 'Phòng Cơ sở vật chất' && d.lectureHall === 'Khu H'));
  assert.ok(catalog.departments.some(d => d.faculty === 'Khoa Thống kê - Tin học' && d.lectureHall === 'Giảng đường D'));
  assert.ok(!catalog.departments.some(d => d.faculty === 'Phòng Cũ Đã Ngừng'));
});

test('getClassroomHallOptions strictly excludes department-only zones', () => {
  const catalog = buildQrLocationCatalog({
    devices: sampleDevices,
    units: sampleUnits
  });
  const classroomHalls = getClassroomHallOptions(catalog.classrooms);

  assert.ok(classroomHalls.includes('Giảng đường D'));
  assert.ok(classroomHalls.includes('Khu H'));
  assert.ok(!classroomHalls.includes('Nhà Điều hành'));
  assert.ok(!classroomHalls.includes('Khối Phòng ban / Hiệu bộ'));
  assert.ok(!classroomHalls.includes('Trung tâm / Viện'));
});

test('getDepartmentZoneOptions lists department zones first without duplicates', () => {
  const catalog = buildQrLocationCatalog({
    devices: sampleDevices,
    units: sampleUnits
  });
  const deptZones = getDepartmentZoneOptions(catalog.departments);

  assert.equal(deptZones[0], 'Nhà Điều hành');
  assert.ok(deptZones.includes('Khối Phòng ban / Hiệu bộ'));
  assert.ok(deptZones.includes('Khu H'));
});

test('filterClassroomEntries and filterDepartmentEntries filter strictly by mode criteria and Vietnamese search', () => {
  const catalog = buildQrLocationCatalog({
    devices: sampleDevices,
    units: sampleUnits
  });

  const onlyHallD = filterClassroomEntries(catalog.classrooms, {
    hallFilter: 'Giảng đường D',
    facultyFilter: 'ALL',
    searchQuery: ''
  });
  assert.equal(onlyHallD.length, 1);
  assert.equal(onlyHallD[0].room, 'D105');

  const deptSearchAscii = filterDepartmentEntries(catalog.departments, {
    unitTypeFilter: 'phong',
    zoneFilter: 'ALL',
    searchQuery: 'dao tao'
  });
  assert.equal(deptSearchAscii.length, 1);
  assert.equal(deptSearchAscii[0].faculty, 'Phòng Đào tạo');
});

test('formatQrCardLocationLines returns all 3 tiers: Room, Lecture Hall/Zone, and Unit', () => {
  const classroomLines = formatQrCardLocationLines({
    room: 'D105',
    lectureHall: 'Giảng đường D',
    faculty: 'Khoa Thống kê - Tin học',
    roomType: 'classroom'
  });
  assert.equal(classroomLines.roomLine, 'Phòng D105');
  assert.equal(classroomLines.hallLine, 'Giảng đường D');
  assert.equal(classroomLines.unitLine, 'Khoa Thống kê - Tin học');

  const deptLines = formatQrCardLocationLines({
    room: 'H002',
    lectureHall: 'Khu H',
    faculty: 'Phòng Cơ sở vật chất',
    roomType: 'department'
  });
  assert.equal(deptLines.roomLine, 'Phòng H002');
  assert.equal(deptLines.hallLine, 'Khu H');
  assert.equal(deptLines.unitLine, 'Phòng Cơ sở vật chất');
});

test('buildRoomWebReportLink and parseScannedQrPayload round-trip room, hall, faculty, and roomType', () => {
  const deptUrl = buildRoomWebReportLink(
    'https://due.example.edu.vn',
    'Phòng H002',
    'Khu H',
    'department',
    'Phòng Cơ sở vật chất'
  );
  const parsedDept = parseScannedQrPayload(deptUrl);
  assert.equal(parsedDept.type, 'room');
  assert.equal(parsedDept.value, 'Phòng H002');
  assert.equal(parsedDept.lectureHall, 'Khu H');
  assert.equal(parsedDept.faculty, 'Phòng Cơ sở vật chất');
  assert.equal(parsedDept.roomType, 'department');

  const classUrl = buildRoomWebReportLink(
    'https://due.example.edu.vn',
    'D105',
    'Giảng đường D',
    'classroom',
    'Khoa Thống kê - Tin học'
  );
  const parsedClass = parseScannedQrPayload(classUrl);
  assert.equal(parsedClass.type, 'room');
  assert.equal(parsedClass.value, 'D105');
  assert.equal(parsedClass.lectureHall, 'Giảng đường D');
  assert.equal(parsedClass.faculty, 'Khoa Thống kê - Tin học');
  assert.equal(parsedClass.roomType, 'classroom');
});

test('getFaultConditionsForDevice returns exactly 3 essential fault conditions per device type', () => {
  const projectorPreset = getFaultConditionsForDevice({ deviceName: 'Máy chiếu' });
  assert.equal(projectorPreset.groupKey, 'projector');
  assert.equal(projectorPreset.conditions.length, 3);
  assert.deepEqual(projectorPreset.conditions, [
    'Không lên',
    'Không kết nối được',
    'Kết nối không xuất tín hiệu'
  ]);

  const sonyProjector = getFaultConditionsForDevice({
    deviceName: 'Máy chiếu Sony VPL-EX433',
    category: 'Máy chiếu'
  });
  assert.equal(sonyProjector.groupKey, 'projector');
  assert.equal(sonyProjector.conditions.length, 3);

  const printer = getFaultConditionsForDevice({ deviceName: 'Máy in HP LaserJet' });
  assert.equal(printer.groupKey, 'printer');
  assert.equal(printer.conditions.length, 3);
  assert.ok(printer.conditions.includes('Đổ mực / hết mực'));

  const ac = getFaultConditionsForDevice({ deviceName: 'Điều hoà' });
  assert.equal(ac.groupKey, 'ac');
  assert.equal(ac.conditions.length, 3);
  assert.ok(ac.conditions.includes('Chạy nhưng không mát'));
  assert.ok(ac.conditions.includes('Chảy nước dàn lạnh'));

  const pc = getFaultConditionsForDevice({ deviceName: 'PC Intel I5', category: 'Máy tính' });
  assert.equal(pc.groupKey, 'computer');
  assert.equal(pc.conditions.length, 3);
  assert.ok(pc.conditions.includes('Lên nguồn không lên màn hình'));

  const fallbackClass = getFaultConditionsForDevice({ roomType: 'classroom' });
  assert.equal(fallbackClass.groupKey, 'general');
  assert.equal(fallbackClass.conditions.length, 3);

  const fallbackDept = getFaultConditionsForDevice({ roomType: 'department' });
  assert.equal(fallbackDept.groupKey, 'general');
  assert.equal(fallbackDept.conditions.length, 3);

  const allDeviceNames = [
    'Máy chiếu',
    'Màn chiếu',
    'Cáp tín hiệu',
    'Âm thanh',
    'Màn hình Led HT',
    'Điều hoà',
    'Thiết bị điện',
    'Bàn ghế',
    'Máy tính',
    'Máy in',
    'Máy scan',
    'Máy photocopy',
    'Thiết bị Mạng'
  ];
  for (const name of allDeviceNames) {
    const group = getFaultConditionsForDevice({ deviceName: name });
    assert.equal(group.conditions.length, 3, `Expected 3 conditions for ${name}`);
  }
});

test('buildIncidentTelegramHTML renders team size, Team Leader, confirmation state, and members for group tasks', () => {
  const unconfirmedHtml = buildIncidentTelegramHTML(
    {
      id: 'INC-TEAM-1',
      deviceName: 'Công việc phát sinh (Nhóm 4 người)',
      room: 'Hội trường A',
      faculty: 'Phòng Cơ sở vật chất',
      description: 'Lắp đặt sân khấu & âm thanh hội nghị',
      severity: 'high',
      assignmentMode: 'team',
      teamSize: 4,
      teamLeadName: 'Nguyễn Văn A',
      teamLeadUsername: 'nguyenvana',
      teamMembers: ['Trần Văn B', 'Lê Văn C', 'Phạm Văn D'],
      leaderConfirmed: false
    },
    'accepted'
  );

  assert.ok(unconfirmedHtml.includes('PHÂN CÔNG NHÓM'));
  assert.ok(unconfirmedHtml.includes('4 người'));
  assert.ok(unconfirmedHtml.includes('Nguyễn Văn A'));
  assert.ok(unconfirmedHtml.includes('@nguyenvana'));
  assert.ok(unconfirmedHtml.includes('Trần Văn B, Lê Văn C, Phạm Văn D'));
  assert.ok(unconfirmedHtml.includes('Chờ Trưởng nhóm bấm nhận việc'));

  const confirmedHtml = buildIncidentTelegramHTML(
    {
      id: 'INC-TEAM-1',
      deviceName: 'Công việc phát sinh (Nhóm 6 người)',
      room: 'Hội trường A',
      faculty: 'Phòng Cơ sở vật chất',
      description: 'Lắp đặt sân khấu & âm thanh hội nghị',
      severity: 'high',
      assignmentMode: 'team',
      teamSize: 6,
      teamLeadName: 'Nguyễn Văn A',
      teamLeadUsername: 'nguyenvana',
      teamMembers: ['Trần Văn B', 'Lê Văn C'],
      leaderConfirmed: true
    },
    'accepted'
  );

  assert.ok(confirmedHtml.includes('6 người'));
  assert.ok(confirmedHtml.includes('Trưởng nhóm đã nhận việc'));

  const resolvedHtml = buildIncidentTelegramHTML(
    {
      id: 'INC-TEAM-1',
      deviceName: 'Công việc phát sinh (Nhóm 6 người)',
      room: 'Hội trường A',
      faculty: 'Phòng Cơ sở vật chất',
      description: 'Lắp đặt sân khấu & âm thanh hội nghị',
      severity: 'high',
      assignmentMode: 'team',
      teamSize: 6,
      teamLeadName: 'Nguyễn Văn A',
      teamMembers: ['Trần Văn B', 'Lê Văn C'],
      leaderConfirmed: true
    },
    'resolved',
    {
      technicianName: 'Nguyễn Văn A (Kỹ thuật DUE)',
      resolutionNotes: 'Đã hoàn thành lắp đặt sân khấu và kiểm tra âm thanh ổn định'
    }
  );

  assert.ok(resolvedHtml.includes('CÔNG VIỆC NHÓM ĐÃ HOÀN THÀNH'));
  assert.ok(resolvedHtml.includes('Trưởng nhóm báo cáo'));
  assert.ok(resolvedHtml.includes('6 người'));
  assert.ok(resolvedHtml.includes('Đã hoàn thành lắp đặt sân khấu'));
});

