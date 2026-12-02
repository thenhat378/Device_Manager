import React, { useState, useMemo, useRef, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CampusArea, Device, FunctionalUnit } from '../types';
import { FACULTIES } from '../data/mockData';
import { DUELogo } from './DUELogo';
import {
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_BOT_DISPLAY_NAME,
  RoomLocationKind,
  buildRoomTelegramLink,
  buildRoomWebReportLink
} from '../lib/telegramRoomQr';
import {
  CustomQrLocationInput,
  DEFAULT_CLASSROOM_HALLS,
  DEFAULT_DEPARTMENT_ZONES,
  DepartmentUnitTypeFilter,
  QrLocationEntry,
  buildQrLocationCatalog,
  filterClassroomEntries,
  filterDepartmentEntries,
  formatQrCardLocationLines,
  getClassroomHallOptions,
  getDefaultZoneForUnitType,
  getDepartmentZoneOptions,
  makeQrLocationKey
} from '../utils/roomQrUtils';
import {
  UNIT_TYPE_LABELS,
  UNIT_TYPE_OPTIONS,
  inferUnitType,
  normalizeUnitCompareKey
} from '../utils/unitUtils';
import {
  X,
  Printer,
  CheckSquare,
  Square,
  QrCode,
  Send,
  Globe,
  Search,
  Plus,
  ExternalLink,
  Copy,
  Check,
  Building2,
  GraduationCap,
  Trash2,
  Download,
  RotateCcw
} from 'lucide-react';

export type ClassroomEntry = QrLocationEntry;

interface RoomQRPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: Device[];
  units?: FunctionalUnit[];
  areas?: CampusArea[];
  initialRoomKey?: string;
  faculties?: string[];
}

const CUSTOM_ROOMS_STORAGE_KEY = 'DUE_CUSTOM_QR_ROOMS_V1';
const CUSTOM_UNIT_OPTION = '__CUSTOM_UNIT__';

export const RoomQRPrintModal: React.FC<RoomQRPrintModalProps> = ({
  isOpen,
  onClose,
  devices,
  units = [],
  areas = [],
  initialRoomKey,
  faculties
}) => {
  const facultyList = useMemo(() => {
    const activeUnitNames = units.filter(u => u.isActive).map(u => u.name);
    const merged = Array.from(
      new Set([...(faculties && faculties.length > 0 ? faculties : FACULTIES), ...activeUnitNames])
    );
    return merged.sort((a, b) => a.localeCompare(b, 'vi'));
  }, [faculties, units]);

  // 2 strictly separated workspace modes: 'classroom' (Giảng đường) vs 'department' (Phòng ban)
  const [activeMode, setActiveMode] = useState<RoomLocationKind>('classroom');
  const [qrMode, setQrMode] = useState<'telegram' | 'web'>('web');
  const [gridDensity, setGridDensity] = useState<2 | 4 | 6 | 9 | 12>(9);

  // Mode 1 (Classroom / Giảng đường) filters
  const [classroomHallFilter, setClassroomHallFilter] = useState<string>('ALL');
  const [classroomFacultyFilter, setClassroomFacultyFilter] = useState<string>('ALL');
  const [classroomSearch, setClassroomSearch] = useState<string>('');

  // Mode 2 (Department / Phòng ban) filters
  const [deptUnitTypeFilter, setDeptUnitTypeFilter] = useState<DepartmentUnitTypeFilter>('ALL');
  const [deptZoneFilter, setDeptZoneFilter] = useState<string>('ALL');
  const [deptSearch, setDeptSearch] = useState<string>('');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<string | null>(null);

  // Custom extra rooms (persisted locally in browser)
  const [customRooms, setCustomRooms] = useState<CustomQrLocationInput[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_ROOMS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Mode-adaptive Add Custom QR Form state
  // Classroom fields
  const [newClassRoomName, setNewClassRoomName] = useState('');
  const [newClassHall, setNewClassHall] = useState(DEFAULT_CLASSROOM_HALLS[2] || 'Giảng đường D');
  const [newClassFaculty, setNewClassFaculty] = useState('Phòng Cơ sở vật chất');

  // Department fields
  const [newDeptUnitSelection, setNewDeptUnitSelection] = useState<string>('');
  const [newDeptCustomName, setNewDeptCustomName] = useState('');
  const [newDeptRoomNumber, setNewDeptRoomNumber] = useState('');
  const [newDeptZone, setNewDeptZone] = useState<string>(DEFAULT_DEPARTMENT_ZONES[0] || 'Nhà Điều hành');

  // Build cleanly separated Classroom & Department catalogs
  const catalog = useMemo(
    () =>
      buildQrLocationCatalog({
        devices,
        units,
        customRooms,
        fallbackFaculties: facultyList
      }),
    [devices, units, customRooms, facultyList]
  );

  const classroomHallOptions = useMemo(
    () => getClassroomHallOptions(catalog.classrooms, areas),
    [catalog.classrooms, areas]
  );

  const departmentZoneOptions = useMemo(
    () => getDepartmentZoneOptions(catalog.departments, areas),
    [catalog.departments, areas]
  );

  const classroomFacultyOptions = useMemo(() => {
    const set = new Set<string>(facultyList);
    catalog.classrooms.forEach(c => {
      if (c.faculty) set.add(c.faculty);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [catalog.classrooms, facultyList]);

  const activeUnitsSorted = useMemo(() => {
    const active = units.filter(u => u.isActive);
    if (active.length > 0) {
      return [...active].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return facultyList.map((name, idx) => ({
      id: `fallback-${idx}`,
      code: '',
      name,
      type: inferUnitType(name),
      location: '',
      isActive: true,
      createdAt: '',
      updatedAt: ''
    }));
  }, [units, facultyList]);

  // Set default selected unit for department custom form
  useEffect(() => {
    if (!newDeptUnitSelection && activeUnitsSorted.length > 0) {
      const firstUnit = activeUnitsSorted[0];
      setNewDeptUnitSelection(firstUnit.name);
      setNewDeptZone(firstUnit.location?.trim() || getDefaultZoneForUnitType(firstUnit.type));
    }
  }, [activeUnitsSorted, newDeptUnitSelection]);

  const filteredClassrooms = useMemo(
    () =>
      filterClassroomEntries(catalog.classrooms, {
        hallFilter: classroomHallFilter,
        facultyFilter: classroomFacultyFilter,
        searchQuery: classroomSearch
      }),
    [catalog.classrooms, classroomHallFilter, classroomFacultyFilter, classroomSearch]
  );

  const filteredDepartments = useMemo(
    () =>
      filterDepartmentEntries(catalog.departments, {
        unitTypeFilter: deptUnitTypeFilter,
        zoneFilter: deptZoneFilter,
        searchQuery: deptSearch
      }),
    [catalog.departments, deptUnitTypeFilter, deptZoneFilter, deptSearch]
  );

  // Separate selection queues per mode so Classrooms & Departments never leak into each other's print job
  const [selectedClassroomKeys, setSelectedClassroomKeys] = useState<string[]>([]);
  const [selectedDepartmentKeys, setSelectedDepartmentKeys] = useState<string[]>([]);
  const hasInitializedModalRef = useRef(false);

  // Initialize selections on modal open
  useEffect(() => {
    if (!isOpen) {
      hasInitializedModalRef.current = false;
      return;
    }

    if (initialRoomKey) {
      const matchedClass = catalog.classrooms.find(r => r.key === initialRoomKey);
      const matchedDept = catalog.departments.find(r => r.key === initialRoomKey);
      if (matchedDept) {
        setActiveMode('department');
        setSelectedDepartmentKeys([matchedDept.key]);
        hasInitializedModalRef.current = true;
        return;
      }
      if (matchedClass) {
        setActiveMode('classroom');
        setSelectedClassroomKeys([matchedClass.key]);
        hasInitializedModalRef.current = true;
        return;
      }
    }

    if (!hasInitializedModalRef.current) {
      setSelectedClassroomKeys(catalog.classrooms.map(r => r.key));
      setSelectedDepartmentKeys(catalog.departments.map(r => r.key));
      // If there are no classrooms yet but departments exist, open directly in department mode
      if (catalog.classrooms.length === 0 && catalog.departments.length > 0) {
        setActiveMode('department');
      }
      hasInitializedModalRef.current = true;
    }
  }, [isOpen, initialRoomKey, catalog.classrooms, catalog.departments]);

  const printGridRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const isDepartmentMode = activeMode === 'department';
  const activeAllEntries = isDepartmentMode ? catalog.departments : catalog.classrooms;
  const activeFilteredEntries = isDepartmentMode ? filteredDepartments : filteredClassrooms;
  const activeSelectedKeys = isDepartmentMode ? selectedDepartmentKeys : selectedClassroomKeys;
  const setActiveSelectedKeys = isDepartmentMode ? setSelectedDepartmentKeys : setSelectedClassroomKeys;

  const activeSelectedEntries = activeAllEntries.filter(r => activeSelectedKeys.includes(r.key));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const getQrValueForEntry = (entry: QrLocationEntry) => {
    if (qrMode === 'web') {
      return buildRoomWebReportLink(origin, entry.room, entry.lectureHall, entry.roomType, entry.faculty);
    }
    return buildRoomTelegramLink(entry.room, entry.lectureHall, TELEGRAM_BOT_USERNAME, entry.roomType);
  };

  // Sync print selection cleanly when changing location dropdown filters
  const handleClassroomHallFilterChange = (nextHall: string) => {
    setClassroomHallFilter(nextHall);
    const nextFiltered = filterClassroomEntries(catalog.classrooms, {
      hallFilter: nextHall,
      facultyFilter: classroomFacultyFilter,
      searchQuery: classroomSearch
    });
    setSelectedClassroomKeys(nextFiltered.map(r => r.key));
  };

  const handleClassroomFacultyFilterChange = (nextFaculty: string) => {
    setClassroomFacultyFilter(nextFaculty);
    const nextFiltered = filterClassroomEntries(catalog.classrooms, {
      hallFilter: classroomHallFilter,
      facultyFilter: nextFaculty,
      searchQuery: classroomSearch
    });
    setSelectedClassroomKeys(nextFiltered.map(r => r.key));
  };

  const handleDeptUnitTypeFilterChange = (nextType: DepartmentUnitTypeFilter) => {
    setDeptUnitTypeFilter(nextType);
    const nextFiltered = filterDepartmentEntries(catalog.departments, {
      unitTypeFilter: nextType,
      zoneFilter: deptZoneFilter,
      searchQuery: deptSearch
    });
    setSelectedDepartmentKeys(nextFiltered.map(r => r.key));
  };

  const handleDeptZoneFilterChange = (nextZone: string) => {
    setDeptZoneFilter(nextZone);
    const nextFiltered = filterDepartmentEntries(catalog.departments, {
      unitTypeFilter: deptUnitTypeFilter,
      zoneFilter: nextZone,
      searchQuery: deptSearch
    });
    setSelectedDepartmentKeys(nextFiltered.map(r => r.key));
  };

  const handleResetActiveFilters = () => {
    if (isDepartmentMode) {
      setDeptUnitTypeFilter('ALL');
      setDeptZoneFilter('ALL');
      setDeptSearch('');
      setSelectedDepartmentKeys(catalog.departments.map(r => r.key));
    } else {
      setClassroomHallFilter('ALL');
      setClassroomFacultyFilter('ALL');
      setClassroomSearch('');
      setSelectedClassroomKeys(catalog.classrooms.map(r => r.key));
    }
  };

  const handleSelectOnlyFiltered = () => {
    setActiveSelectedKeys(activeFilteredEntries.map(r => r.key));
  };

  const toggleSelectAllFiltered = () => {
    const filteredKeySet = new Set(activeFilteredEntries.map(r => r.key));
    const allFilteredSelected =
      activeFilteredEntries.length > 0 &&
      activeFilteredEntries.every(r => activeSelectedKeys.includes(r.key));

    if (allFilteredSelected) {
      setActiveSelectedKeys(prev => prev.filter(k => !filteredKeySet.has(k)));
    } else {
      setActiveSelectedKeys(prev =>
        Array.from(new Set([...prev, ...activeFilteredEntries.map(r => r.key)]))
      );
    }
  };

  const toggleEntry = (key: string) => {
    setActiveSelectedKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const handleDeptUnitSelectChange = (value: string) => {
    setNewDeptUnitSelection(value);
    if (value !== CUSTOM_UNIT_OPTION) {
      const matched = activeUnitsSorted.find(
        u => normalizeUnitCompareKey(u.name) === normalizeUnitCompareKey(value)
      );
      if (matched) {
        setNewDeptZone(matched.location?.trim() || getDefaultZoneForUnitType(matched.type));
      }
    }
  };

  const persistCustomRooms = (next: CustomQrLocationInput[]) => {
    setCustomRooms(next);
    try {
      localStorage.setItem(CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleAddCustomQr = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDepartmentMode) {
      const cleanRoom = newClassRoomName.trim();
      const cleanHall = newClassHall.trim() || DEFAULT_CLASSROOM_HALLS[0] || 'Giảng đường A';
      const cleanFaculty = newClassFaculty.trim() || 'Phòng Cơ sở vật chất';
      if (!cleanRoom) return;

      const key = makeQrLocationKey('classroom', cleanRoom, cleanHall, cleanFaculty);
      const entry: CustomQrLocationInput = {
        key,
        room: cleanRoom,
        lectureHall: cleanHall,
        faculty: cleanFaculty,
        roomType: 'classroom',
        deviceCount: 0,
        isCustom: true
      };

      const next = [...customRooms.filter(r => r.key !== key), entry];
      persistCustomRooms(next);
      setSelectedClassroomKeys(prev => (prev.includes(key) ? prev : [key, ...prev]));
      // Ensure new room is visible if a different hall filter was active
      if (classroomHallFilter !== 'ALL' && classroomHallFilter !== cleanHall) {
        setClassroomHallFilter('ALL');
      }
      if (classroomFacultyFilter !== 'ALL' && classroomFacultyFilter !== cleanFaculty) {
        setClassroomFacultyFilter('ALL');
      }
      setNewClassRoomName('');
      return;
    }

    // Department mode custom QR creation
    const resolvedUnitName =
      newDeptUnitSelection === CUSTOM_UNIT_OPTION
        ? newDeptCustomName.trim()
        : newDeptUnitSelection.trim();
    if (!resolvedUnitName) return;

    const cleanRoomNumber = newDeptRoomNumber.trim();
    const matchedUnit = activeUnitsSorted.find(
      u => normalizeUnitCompareKey(u.name) === normalizeUnitCompareKey(resolvedUnitName)
    );
    const resolvedUnitType = matchedUnit?.type || inferUnitType(resolvedUnitName);
    const cleanZone =
      newDeptZone.trim() ||
      matchedUnit?.location?.trim() ||
      getDefaultZoneForUnitType(resolvedUnitType);
    const cleanRoom = cleanRoomNumber || resolvedUnitName;

    const key = makeQrLocationKey('department', cleanRoom, cleanZone, resolvedUnitName);
    const entry: CustomQrLocationInput = {
      key,
      room: cleanRoom,
      lectureHall: cleanZone,
      faculty: resolvedUnitName,
      roomType: 'department',
      unitType: resolvedUnitType,
      unitCode: matchedUnit?.code,
      deviceCount: 0,
      isCustom: true
    };

    const next = [...customRooms.filter(r => r.key !== key), entry];
    persistCustomRooms(next);
    setSelectedDepartmentKeys(prev => (prev.includes(key) ? prev : [key, ...prev]));
    if (deptZoneFilter !== 'ALL' && deptZoneFilter !== cleanZone) {
      setDeptZoneFilter('ALL');
    }
    if (deptUnitTypeFilter !== 'ALL' && deptUnitTypeFilter !== resolvedUnitType) {
      setDeptUnitTypeFilter('ALL');
    }
    setNewDeptRoomNumber('');
    if (newDeptUnitSelection === CUSTOM_UNIT_OPTION) {
      setNewDeptCustomName('');
    }
  };

  const handleRemoveCustomRoom = (entry: QrLocationEntry) => {
    const next = customRooms.filter(r => {
      const k =
        r.key ||
        makeQrLocationKey(
          r.roomType || entry.roomType,
          r.room,
          r.lectureHall,
          r.faculty
        );
      return k !== entry.key;
    });
    persistCustomRooms(next);
    if (entry.roomType === 'department') {
      setSelectedDepartmentKeys(prev => prev.filter(k => k !== entry.key));
    } else {
      setSelectedClassroomKeys(prev => prev.filter(k => k !== entry.key));
    }
  };

  const handleCopyLink = (entry: QrLocationEntry) => {
    const link = getQrValueForEntry(entry);
    navigator.clipboard.writeText(link).then(() => {
      setCopiedKey(entry.key);
      setTimeout(() => setCopiedKey(null), 2000);
    });
  };

  const handleDownloadSingleSvg = (entry: QrLocationEntry) => {
    const cardEl = printGridRef.current?.querySelector(`[data-room-key="${CSS.escape(entry.key)}"]`);
    const svgEl = cardEl?.querySelector('svg[data-qr-svg="true"]');
    if (!svgEl) return;

    const svgData = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = `${entry.roomType === 'department' ? 'PHONGBAN' : 'GIANGDUONG'}_${entry.lectureHall}_${entry.room}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_');
    link.download = `QR_${safeName}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const modeLabel = isDepartmentMode ? 'Phòng ban / Đơn vị' : 'Giảng đường / Phòng học';
  const itemUnitNoun = isDepartmentMode ? 'đơn vị' : 'phòng học';

  const activeFilterSummary = isDepartmentMode
    ? [
        deptUnitTypeFilter !== 'ALL' ? UNIT_TYPE_LABELS[deptUnitTypeFilter] : null,
        deptZoneFilter !== 'ALL' ? deptZoneFilter : null,
        deptSearch.trim() ? `Từ khóa "${deptSearch.trim()}"` : null
      ]
        .filter(Boolean)
        .join(' · ')
    : [
        classroomHallFilter !== 'ALL' ? classroomHallFilter : null,
        classroomFacultyFilter !== 'ALL' ? classroomFacultyFilter : null,
        classroomSearch.trim() ? `Từ khóa "${classroomSearch.trim()}"` : null
      ]
        .filter(Boolean)
        .join(' · ');

  const hasActiveFilter = Boolean(activeFilterSummary);

  const handlePrintA4 = () => {
    if (activeSelectedEntries.length === 0 || !printGridRef.current) return;

    const printWindow = window.open('', '_blank', 'width=960,height=840');
    if (!printWindow) {
      setPrintFeedback('Trình duyệt đang chặn cửa sổ bật lên (popup). Hãy cho phép popup rồi nhấn In lại.');
      return;
    }
    setPrintFeedback(null);

    const cols = gridDensity === 9 || gridDensity === 12 ? 3 : gridDensity === 2 ? 1 : 2;
    const isDense12 = gridDensity === 12;
    const renderedHtml = printGridRef.current.innerHTML;
    const bannerBg = isDepartmentMode ? '#ecfdf5' : '#e0f2fe';
    const bannerBorder = isDepartmentMode ? '#6ee7b7' : '#7dd3fc';
    const btnBg = isDepartmentMode ? '#065f46' : '#0f4c81';

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="vi">
        <head>
          <meta charset="UTF-8" />
          <title>In Mã QR Báo Hỏng ${modeLabel} - DUE</title>
        </head>
        <body style="margin:0;padding:0;background:#fff;">
          <div class="no-print" style="padding:12px 16px;background:${bannerBg};border-bottom:1px solid ${bannerBorder};text-align:center;font-family:system-ui,sans-serif;font-size:13px;color:#0f172a;">
            Bản xem trước in khổ A4 · <strong>${modeLabel}</strong> (${activeSelectedEntries.length} ${itemUnitNoun} — ${gridDensity} tem/trang)
            <button onclick="window.print()" style="margin-left:12px;padding:7px 16px;background:${btnBg};color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;">
              In Ngay (A4)
            </button>
          </div>
          <div class="a4-room-grid">
            ${renderedHtml}
          </div>
          <script>
            window.onload = function() {
              setTimeout(function() { window.print(); }, 400);
            };
          </script>
        </body>
      </html>
    `);

    Array.from(window.document.querySelectorAll('style, link[rel="stylesheet"]')).forEach(el => {
      try {
        printWindow.document.head.appendChild(el.cloneNode(true));
      } catch {
        // Ignore cross-origin stylesheet errors
      }
    });

    const extraStyle = printWindow.document.createElement('style');
    extraStyle.innerHTML = `
      @page { size: A4 portrait; margin: ${isDense12 ? '6mm 6mm' : '8mm 7mm'}; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { background: #fff !important; color: #0f172a !important; }
      .a4-room-grid {
        display: grid !important;
        grid-template-columns: repeat(${cols}, minmax(0, 1fr)) !important;
        gap: ${isDense12 ? '3mm' : '4.5mm'} !important;
        width: 100% !important;
        padding: ${isDense12 ? '1mm' : '2mm'} !important;
      }
      .room-qr-card {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .no-print-in-card { display: none !important; }
      @media print {
        .no-print { display: none !important; }
        .a4-room-grid { padding: 0 !important; }
      }
    `;
    printWindow.document.head.appendChild(extraStyle);
    printWindow.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-2 sm:p-4 backdrop-blur-xs animate-fade-in">
      <div className="bg-white w-full max-w-6xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header — clean institutional surface */}
        <div className="bg-slate-900 px-5 py-3.5 text-white flex items-center justify-between gap-4 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isDepartmentMode
                  ? 'bg-emerald-900/70 border-emerald-700 text-emerald-200'
                  : 'bg-[#0F4C81]/80 border-sky-700 text-sky-200'
              }`}
            >
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base tracking-tight truncate">
                In Mã QR Báo Hỏng Nhanh — Giảng Đường &amp; Phòng Ban
              </h3>
              <p className="text-xs text-slate-300 truncate mt-0.5">
                Tách riêng khu Giảng đường và khối Phòng ban · Đồng bộ danh mục Đơn vị chức năng · Tự điền đủ vị trí khi quét
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại in mã QR"
            className="p-2 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher + Print Settings Toolbar */}
        <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          {/* Primary 2-Mode Switcher: Giảng đường vs Phòng ban */}
          <div
            role="tablist"
            aria-label="Chế độ vị trí in QR"
            className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isDepartmentMode}
              onClick={() => setActiveMode('classroom')}
              className={`px-3.5 py-2 rounded-lg font-bold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0 ${
                !isDepartmentMode
                  ? 'bg-[#0F4C81] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <GraduationCap className="h-4 w-4 shrink-0" />
              <span>Giảng đường / Phòng học</span>
              <span
                className={`tabular-nums text-[11px] font-semibold ${
                  !isDepartmentMode ? 'text-sky-100' : 'text-slate-400'
                }`}
              >
                ({catalog.classrooms.length})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isDepartmentMode}
              onClick={() => setActiveMode('department')}
              className={`px-3.5 py-2 rounded-lg font-bold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0 ${
                isDepartmentMode
                  ? 'bg-[#065F46] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <Building2 className="h-4 w-4 shrink-0" />
              <span>Phòng ban / Đơn vị</span>
              <span
                className={`tabular-nums text-[11px] font-semibold ${
                  isDepartmentMode ? 'text-emerald-100' : 'text-slate-400'
                }`}
              >
                ({catalog.departments.length})
              </span>
            </button>
          </div>

          {/* Right controls: QR Target + A4 Grid Density */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setQrMode('web')}
                className={`px-2.5 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
                  qrMode === 'web'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Globe className="h-3.5 w-3.5 text-[#0F4C81]" />
                <span>QR Chat Web</span>
              </button>
              <button
                type="button"
                onClick={() => setQrMode('telegram')}
                className={`px-2.5 py-1.5 rounded-md font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
                  qrMode === 'telegram'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Send className="h-3.5 w-3.5 text-sky-600" />
                <span>Telegram</span>
              </button>
            </div>

            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              {([2, 4, 6, 9, 12] as const).map(num => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setGridDensity(num)}
                  className={`px-2 py-1.5 rounded-md font-semibold tabular-nums whitespace-nowrap shrink-0 transition ${
                    gridDensity === num
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {num}/A4
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Split Workspace */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-50">
          {/* Left Column: Mode-Specific Add Form + Location Filter & Selection List */}
          <div className="lg:col-span-4 flex flex-col gap-3.5 min-w-0">
            {/* Mode-Adaptive Create Custom QR Form */}
            <form
              onSubmit={handleAddCustomQr}
              className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  <Plus
                    className={`h-3.5 w-3.5 ${
                      isDepartmentMode ? 'text-[#065F46]' : 'text-[#0F4C81]'
                    }`}
                  />
                  <span>
                    {isDepartmentMode ? 'Thêm mã QR Phòng ban mới' : 'Thêm mã QR Phòng học mới'}
                  </span>
                </span>
                <span className="text-[11px] text-slate-500">
                  {isDepartmentMode ? 'Khối đơn vị' : 'Khu giảng đường'}
                </span>
              </div>

              {!isDepartmentMode ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={newClassRoomName}
                      onChange={e => setNewClassRoomName(e.target.value)}
                      placeholder="Tên phòng (VD: D105)"
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 font-semibold focus:border-[#0F4C81] focus:outline-none"
                    />
                    <select
                      aria-label="Chọn khu vực giảng đường"
                      value={newClassHall}
                      onChange={e => setNewClassHall(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-800 font-medium focus:border-[#0F4C81] focus:outline-none"
                    >
                      {classroomHallOptions.map(h => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <select
                      aria-label="Chọn đơn vị quản lý phòng học"
                      value={newClassFaculty}
                      onChange={e => setNewClassFaculty(e.target.value)}
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-700 focus:border-[#0F4C81] focus:outline-none"
                    >
                      {classroomFacultyOptions.map(f => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-[#0F4C81] hover:bg-[#0c3d68] text-white font-semibold text-xs transition whitespace-nowrap shrink-0"
                    >
                      + Thêm QR
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <select
                    aria-label="Chọn đơn vị chức năng"
                    value={newDeptUnitSelection}
                    onChange={e => handleDeptUnitSelectChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-900 font-semibold focus:border-[#065F46] focus:outline-none"
                  >
                    {activeUnitsSorted.map(u => (
                      <option key={u.id} value={u.name}>
                        {u.code ? `[${u.code}] ${u.name}` : u.name}
                      </option>
                    ))}
                    <option value={CUSTOM_UNIT_OPTION}>+ Nhập tên đơn vị khác...</option>
                  </select>

                  {newDeptUnitSelection === CUSTOM_UNIT_OPTION && (
                    <input
                      type="text"
                      required
                      value={newDeptCustomName}
                      onChange={e => setNewDeptCustomName(e.target.value)}
                      placeholder="Nhập tên phòng ban / đơn vị..."
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 font-semibold focus:border-[#065F46] focus:outline-none"
                    />
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newDeptRoomNumber}
                      onChange={e => setNewDeptRoomNumber(e.target.value)}
                      placeholder="Số phòng (VD: H002, A202)"
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-900 focus:border-[#065F46] focus:outline-none"
                    />
                    <select
                      aria-label="Chọn khu vực đặt phòng ban"
                      value={newDeptZone}
                      onChange={e => setNewDeptZone(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white text-slate-800 font-medium focus:border-[#065F46] focus:outline-none"
                    >
                      {departmentZoneOptions.map(z => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 truncate">
                      Để trống số phòng nếu in tem chung cho cả đơn vị
                    </span>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-[#065F46] hover:bg-[#054d39] text-white font-semibold text-xs transition whitespace-nowrap shrink-0"
                    >
                      + Thêm QR
                    </button>
                  </div>
                </>
              )}
            </form>

            {/* Location Picker Panel */}
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col gap-2.5 flex-1 min-h-[340px] max-h-[540px]">
              {/* Selection Controls Row */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <button
                  type="button"
                  onClick={toggleSelectAllFiltered}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 hover:text-[#0F4C81] transition whitespace-nowrap"
                >
                  {activeFilteredEntries.length > 0 &&
                  activeFilteredEntries.every(r => activeSelectedKeys.includes(r.key)) ? (
                    <CheckSquare
                      className={`h-4 w-4 ${
                        isDepartmentMode ? 'text-[#065F46]' : 'text-[#0F4C81]'
                      }`}
                    />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400" />
                  )}
                  <span className="tabular-nums">
                    Chọn mục đang lọc ({activeSelectedEntries.length}/{activeAllEntries.length})
                  </span>
                </button>

                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={handleResetActiveFilters}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900 transition whitespace-nowrap"
                    title="Đặt lại bộ lọc"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Bỏ lọc</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                    {activeFilteredEntries.length} vị trí
                  </span>
                )}
              </div>

              {/* Strictly Mode-Scoped Filters */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={isDepartmentMode ? deptSearch : classroomSearch}
                    onChange={e =>
                      isDepartmentMode
                        ? setDeptSearch(e.target.value)
                        : setClassroomSearch(e.target.value)
                    }
                    placeholder={
                      isDepartmentMode
                        ? 'Tìm tên đơn vị, mã đơn vị, số phòng...'
                        : 'Tìm tên phòng học, giảng đường, khoa...'
                    }
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-2 text-xs text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                  />
                </div>

                {!isDepartmentMode ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      aria-label="Lọc theo Khu vực Giảng đường"
                      value={classroomHallFilter}
                      onChange={e => handleClassroomHallFilterChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white font-semibold text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                    >
                      <option value="ALL">Tất cả Giảng đường</option>
                      {classroomHallOptions.map(hall => (
                        <option key={hall} value={hall}>
                          {hall}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Lọc theo Đơn vị quản lý"
                      value={classroomFacultyFilter}
                      onChange={e => handleClassroomFacultyFilterChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white font-medium text-slate-700 focus:border-[#0F4C81] focus:outline-none"
                    >
                      <option value="ALL">Tất cả Đơn vị / Khoa</option>
                      {classroomFacultyOptions.map(fac => (
                        <option key={fac} value={fac}>
                          {fac}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      aria-label="Lọc theo Nhóm đơn vị"
                      value={deptUnitTypeFilter}
                      onChange={e =>
                        handleDeptUnitTypeFilterChange(e.target.value as DepartmentUnitTypeFilter)
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white font-semibold text-slate-800 focus:border-[#065F46] focus:outline-none"
                    >
                      <option value="ALL">Tất cả nhóm đơn vị</option>
                      {UNIT_TYPE_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Lọc theo Khu vực đặt phòng ban"
                      value={deptZoneFilter}
                      onChange={e => handleDeptZoneFilterChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white font-medium text-slate-700 focus:border-[#065F46] focus:outline-none"
                    >
                      <option value="ALL">Tất cả Khu vực / Tòa nhà</option>
                      {departmentZoneOptions.map(zone => (
                        <option key={zone} value={zone}>
                          {zone}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {hasActiveFilter && activeFilteredEntries.length > 0 && (
                  <div className="flex items-center justify-between text-[11px] text-slate-600 pt-0.5">
                    <span className="truncate">
                      Khớp <strong className="tabular-nums text-slate-900">{activeFilteredEntries.length}</strong> vị trí
                    </span>
                    <button
                      type="button"
                      onClick={handleSelectOnlyFiltered}
                      className={`font-semibold underline underline-offset-2 whitespace-nowrap ${
                        isDepartmentMode
                          ? 'text-[#065F46] hover:text-emerald-900'
                          : 'text-[#0F4C81] hover:text-blue-950'
                      }`}
                    >
                      Chỉ chọn nhóm đang lọc
                    </button>
                  </div>
                )}
              </div>

              {/* Scrollable Entries List */}
              <div className="overflow-y-auto divide-y divide-slate-100 flex-1 pr-1 -mx-1 px-1">
                {activeFilteredEntries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-10 px-3 space-y-2.5">
                    <p className="text-xs font-semibold text-slate-700">
                      {isDepartmentMode
                        ? 'Không có phòng ban nào khớp bộ lọc hiện tại.'
                        : 'Chưa có phòng học nào khớp bộ lọc hiện tại.'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {hasActiveFilter
                        ? 'Thử xóa bộ lọc hoặc tạo nhanh mã QR mới ở khung phía trên.'
                        : 'Bạn có thể tạo mới vị trí QR ở khung phía trên để in ngay.'}
                    </p>
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={handleResetActiveFilters}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
                      >
                        Hiển thị toàn bộ {modeLabel}
                      </button>
                    )}
                  </div>
                ) : (
                  activeFilteredEntries.map(entry => {
                    const isChecked = activeSelectedKeys.includes(entry.key);
                    const lines = formatQrCardLocationLines(entry);
                    const unitTypeLabel = entry.unitType ? UNIT_TYPE_LABELS[entry.unitType] : '';

                    return (
                      <div
                        key={entry.key}
                        onClick={() => toggleEntry(entry.key)}
                        className={`py-2.5 px-2.5 rounded-lg cursor-pointer transition flex items-start gap-2.5 my-0.5 ${
                          isChecked
                            ? isDepartmentMode
                              ? 'bg-emerald-50/80 text-slate-900'
                              : 'bg-sky-50/80 text-slate-900'
                            : 'hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          aria-label={`Chọn ${lines.roomLine}`}
                          className={`mt-0.5 rounded border-slate-300 cursor-pointer ${
                            isDepartmentMode
                              ? 'text-[#065F46] focus:ring-[#065F46]'
                              : 'text-[#0F4C81] focus:ring-[#0F4C81]'
                          }`}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {lines.roomLine}
                            </span>
                            {entry.isCustom ? (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleRemoveCustomRoom(entry);
                                }}
                                className="text-slate-400 hover:text-rose-600 p-0.5 shrink-0"
                                title="Xóa mục tạo thêm"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">
                                {entry.deviceCount} TB
                              </span>
                            )}
                          </div>

                          {/* Clean unboxed metadata with typographic separators */}
                          <div className="text-[11px] text-slate-600 truncate mt-0.5">
                            <span
                              className={`font-semibold ${
                                isDepartmentMode ? 'text-[#065F46]' : 'text-[#0F4C81]'
                              }`}
                            >
                              {lines.hallLine}
                            </span>
                            {isDepartmentMode && unitTypeLabel && (
                              <>
                                <span className="mx-1 text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-slate-500">{unitTypeLabel}</span>
                              </>
                            )}
                            {entry.unitCode && (
                              <>
                                <span className="mx-1 text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {entry.unitCode}
                                </span>
                              </>
                            )}
                          </div>

                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            Đơn vị: {lines.unitLine}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Live A4 Print Sheet Preview */}
          <div className="lg:col-span-8 flex flex-col gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-slate-900">
                  Xem trước bản in A4 · {modeLabel}
                </span>
                <span className="text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 tabular-nums">
                  {activeSelectedEntries.length} tem đã chọn
                </span>
                {activeFilterSummary && (
                  <>
                    <span className="text-slate-400 hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-500 truncate hidden sm:inline">
                      {activeFilterSummary}
                    </span>
                  </>
                )}
              </div>
              <span className="text-[11px] text-slate-500">
                {qrMode === 'telegram'
                  ? `Quét mở Telegram ${TELEGRAM_BOT_DISPLAY_NAME}`
                  : 'Quét Camera → tự điền Loại phòng, Khu vực & Đơn vị'}
              </span>
            </div>

            {printFeedback && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                {printFeedback}
              </div>
            )}

            <div className="flex-1 overflow-auto bg-slate-200/75 p-3 sm:p-4 rounded-xl border border-slate-300">
              <div className="bg-white shadow-sm rounded-lg p-3 sm:p-5 border border-slate-200 mx-auto max-w-[740px] min-h-[540px]">
                {activeSelectedEntries.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-center space-y-2.5">
                    <QrCode className="h-11 w-11 text-slate-300" />
                    <p className="text-sm font-bold text-slate-700">
                      Chưa chọn {itemUnitNoun} nào để in
                    </p>
                    <p className="text-xs text-slate-500 max-w-sm">
                      Chọn vị trí ở danh sách bên trái hoặc nhấn nút bên dưới để chọn nhanh toàn bộ mục đang hiển thị.
                    </p>
                    {activeFilteredEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSelectOnlyFiltered}
                        className={`mt-1 px-4 py-2 rounded-lg text-white text-xs font-semibold transition ${
                          isDepartmentMode
                            ? 'bg-[#065F46] hover:bg-[#054d39]'
                            : 'bg-[#0F4C81] hover:bg-[#0c3d68]'
                        }`}
                      >
                        Chọn tất cả {activeFilteredEntries.length} mục đang lọc
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    ref={printGridRef}
                    className={`grid ${
                      gridDensity === 12
                        ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2'
                        : gridDensity === 9
                          ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3'
                          : gridDensity === 2
                            ? 'grid-cols-1 max-w-md mx-auto gap-3'
                            : 'grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3'
                    }`}
                  >
                    {activeSelectedEntries.map(entry => {
                      const qrValue = getQrValueForEntry(entry);
                      const isDept = entry.roomType === 'department';
                      const lines = formatQrCardLocationLines(entry);
                      const isDense12 = gridDensity === 12;
                      const isMini = gridDensity >= 9;
                      const isCompact = gridDensity >= 6;
                      const qrSize =
                        gridDensity === 2
                          ? 148
                          : gridDensity === 4
                            ? 112
                            : gridDensity === 6
                              ? 94
                              : gridDensity === 9
                                ? 78
                                : 64;

                      return (
                        <div
                          key={entry.key}
                          data-room-key={entry.key}
                          className={`room-qr-card border ${
                            isDept ? 'border-emerald-900' : 'border-[#0F4C81]'
                          } rounded-lg bg-white overflow-hidden flex flex-col justify-between`}
                        >
                          {/* Card Header */}
                          <div
                            className={`${
                              isDept ? 'bg-[#065F46]' : 'bg-[#0F4C81]'
                            } text-white flex items-center gap-1.5 ${
                              isDense12 ? 'px-2 py-1' : 'px-2.5 py-1.5'
                            }`}
                          >
                            <div className="bg-white p-0.5 rounded shrink-0">
                              <DUELogo
                                size="sm"
                                className={isDense12 ? 'w-4 h-5' : 'w-4.5 h-5.5'}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div
                                className={`${
                                  isDense12 ? 'text-[7.5px]' : 'text-[8.5px]'
                                } font-medium tracking-wide text-white/90 leading-tight truncate`}
                              >
                                Trường Đại học Kinh tế
                              </div>
                              <div
                                className={`${
                                  isDense12 ? 'text-[9px]' : 'text-[10.5px] mt-0.5'
                                } font-bold tracking-tight text-white leading-tight truncate`}
                              >
                                Phòng Cơ sở vật chất
                              </div>
                            </div>
                          </div>

                          {/* Card Body: Explicit 3-Tier Location Block + QR Code */}
                          <div
                            className={`flex flex-col items-center text-center ${
                              isDense12
                                ? 'px-1.5 py-1.5 gap-1'
                                : isMini
                                  ? 'px-2 py-2 gap-1.5'
                                  : 'px-2.5 py-2.5 gap-2'
                            }`}
                          >
                            {/* 3-Tier Location Summary: Room Name + Lecture Hall/Area + Managing Unit */}
                            <div
                              className={`w-full rounded-md border ${
                                isDept
                                  ? 'bg-emerald-50/70 border-emerald-200'
                                  : 'bg-slate-50 border-slate-200'
                              } ${isDense12 ? 'px-1.5 py-1 space-y-0.5' : 'px-2 py-1.5 space-y-0.5'}`}
                            >
                              {/* Tier 1: Room / Office Name */}
                              <div
                                className={`${
                                  isDense12
                                    ? 'text-[10.5px]'
                                    : isMini
                                      ? 'text-xs'
                                      : isCompact
                                        ? 'text-sm'
                                        : 'text-base'
                                } font-extrabold text-slate-950 tracking-tight leading-tight truncate`}
                                title={lines.roomLine}
                              >
                                {lines.roomLine}
                              </div>

                              {/* Tier 2: Lecture Hall / Area */}
                              <div
                                className={`${
                                  isDense12 ? 'text-[8.5px]' : isMini ? 'text-[10px]' : 'text-[11px]'
                                } font-bold ${
                                  isDept ? 'text-[#065F46]' : 'text-[#0F4C81]'
                                } leading-tight truncate`}
                                title={lines.hallLine}
                              >
                                Khu vực: {lines.hallLine}
                              </div>

                              {/* Tier 3: Managing Unit / Faculty */}
                              <div
                                className={`${
                                  isDense12 ? 'text-[8px]' : isMini ? 'text-[9.5px]' : 'text-[10.5px]'
                                } font-medium text-slate-600 leading-tight truncate`}
                                title={lines.unitLine}
                              >
                                Đơn vị: {lines.unitLine}
                              </div>
                            </div>

                            {/* QR Code */}
                            <div
                              className={`${
                                isDense12 ? 'p-1' : 'p-1.5'
                              } bg-white rounded-md border border-slate-800 inline-flex items-center justify-center`}
                            >
                              <QRCodeSVG
                                data-qr-svg="true"
                                value={qrValue}
                                size={qrSize}
                                level="M"
                              />
                            </div>

                            {/* Scan instruction */}
                            <div
                              className={`${
                                isDense12 ? 'text-[8px]' : isMini ? 'text-[9px]' : 'text-[10px]'
                              } font-semibold text-slate-700 leading-tight px-0.5`}
                            >
                              {qrMode === 'telegram' ? (
                                <>
                                  Quét Camera báo hỏng qua{' '}
                                  <span className="font-bold text-[#0F4C81]">
                                    {TELEGRAM_BOT_DISPLAY_NAME}
                                  </span>
                                </>
                              ) : (
                                'Quét Camera để báo hỏng nhanh (không cần đăng nhập)'
                              )}
                            </div>
                          </div>

                          {/* Card Footer + Non-print quick actions */}
                          <div
                            className={`bg-slate-50 border-t border-slate-200 flex items-center justify-between text-slate-600 ${
                              isDense12 ? 'px-2 py-0.5 text-[8px]' : 'px-2.5 py-1 text-[9px]'
                            }`}
                          >
                            <span
                              className={`font-bold tracking-tight truncate ${
                                isDept ? 'text-[#065F46]' : 'text-[#0F4C81]'
                              }`}
                            >
                              QUÉT QR BÁO HỎNG · DUE
                            </span>
                            <div className="no-print-in-card flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopyLink(entry)}
                                className="p-1 rounded hover:bg-slate-200 text-slate-600 transition"
                                title="Sao chép liên kết QR"
                              >
                                {copiedKey === entry.key ? (
                                  <Check className="h-3 w-3 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleSvg(entry)}
                                className="p-1 rounded hover:bg-slate-200 text-slate-600 transition"
                                title="Tải file SVG mã QR này"
                              >
                                <Download className="h-3 w-3" />
                              </button>
                              <a
                                href={qrValue}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 rounded hover:bg-sky-100 text-[#0F4C81] transition"
                                title="Mở thử trang báo hỏng từ mã QR này"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            Đang ở chế độ <strong className="text-slate-900">{modeLabel}</strong> · Sẵn sàng in{' '}
            <strong className="text-slate-900 tabular-nums">
              {activeSelectedEntries.length} tem QR
            </strong>{' '}
            ({gridDensity} tem/trang A4).
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition whitespace-nowrap"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrintA4}
              disabled={activeSelectedEntries.length === 0}
              className={`inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg disabled:opacity-45 text-white text-xs font-bold transition whitespace-nowrap ${
                isDepartmentMode
                  ? 'bg-[#065F46] hover:bg-[#054d39]'
                  : 'bg-[#0F4C81] hover:bg-[#0c3d68]'
              }`}
            >
              <Printer className="h-4 w-4" />
              <span className="tabular-nums">
                In Khổ A4 ({activeSelectedEntries.length} {itemUnitNoun})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
