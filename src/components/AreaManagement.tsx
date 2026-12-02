import React, { useMemo, useState } from 'react';
import { CampusArea, CampusAreaType, Device } from '../types';
import {
  AREA_LIMITS,
  AREA_TYPE_LABELS,
  AREA_TYPE_OPTIONS,
  AreaTypeFilterValue,
  CampusAreaDraft,
  DEFAULT_FUNCTIONAL_ZONES,
  buildAreaStats,
  filterCampusAreas,
  generateAreaCode,
  inferAreaType,
  normalizeAreaCompareKey,
  validateAreaInput
} from '../utils/areaUtils';
import { LECTURE_HALLS } from '../data/mockData';
import {
  MapPin,
  Plus,
  Search,
  Edit3,
  Trash2,
  GraduationCap,
  Building2,
  FileText,
  CheckCircle2,
  PauseCircle,
  AlertTriangle,
  RotateCcw,
  X,
  Layers,
  Filter
} from 'lucide-react';

interface AreaManagementProps {
  areas: CampusArea[];
  devices: Device[];
  onAddArea: (draft: CampusAreaDraft) => Promise<void>;
  onUpdateArea: (
    id: string,
    draft: CampusAreaDraft,
    options?: { syncDevicesFromOldName?: string }
  ) => Promise<void>;
  onDeleteArea: (id: string) => Promise<void>;
  onRestoreDefaultAreas?: () => Promise<number>;
}

const AREA_TYPE_BADGE_STYLES: Record<CampusAreaType, string> = {
  lecture_hall: 'bg-blue-50 text-blue-700 border-blue-200',
  functional_zone: 'bg-amber-50 text-amber-700 border-amber-200'
};

export const AreaManagement: React.FC<AreaManagementProps> = ({
  areas,
  devices,
  onAddArea,
  onUpdateArea,
  onDeleteArea,
  onRestoreDefaultAreas
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<AreaTypeFilterValue>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');

  // Add / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingArea, setEditingArea] = useState<CampusArea | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [type, setType] = useState<CampusAreaType>('lecture_hall');
  const [typeTouched, setTypeTouched] = useState(false);
  const [floors, setFloors] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [syncDeviceNames, setSyncDeviceNames] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Delete confirmation modal state
  const [deletingArea, setDeletingArea] = useState<CampusArea | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const stats = useMemo(() => buildAreaStats(areas, devices), [areas, devices]);

  const filteredAreas = useMemo(
    () => filterCampusAreas(areas, searchQuery, typeFilter, statusFilter),
    [areas, searchQuery, typeFilter, statusFilter]
  );

  const missingDefaultsCount = useMemo(() => {
    const existingKeys = new Set(areas.map(a => normalizeAreaCompareKey(a.name)));
    const allDefaults = [...LECTURE_HALLS, ...DEFAULT_FUNCTIONAL_ZONES];
    return allDefaults.filter(item => !existingKeys.has(normalizeAreaCompareKey(item))).length;
  }, [areas]);

  const affectedDevicesForRename = useMemo(() => {
    if (!editingArea) return 0;
    const oldKey = normalizeAreaCompareKey(editingArea.name);
    const newKey = normalizeAreaCompareKey(name);
    if (!newKey || oldKey === newKey) return 0;
    return stats.deviceCounts[editingArea.id] || 0;
  }, [editingArea, name, stats.deviceCounts]);

  const openAddModal = (defaultType: CampusAreaType = 'lecture_hall') => {
    setEditingArea(null);
    setName('');
    setCode('');
    setCodeTouched(false);
    setType(defaultType);
    setTypeTouched(false);
    setFloors('');
    setDescription('');
    setIsActive(true);
    setSyncDeviceNames(true);
    setFieldErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (area: CampusArea) => {
    setEditingArea(area);
    setName(area.name);
    setCode(area.code || '');
    setCodeTouched(true);
    setType(area.type);
    setTypeTouched(true);
    setFloors(area.floors || '');
    setDescription(area.description || '');
    setIsActive(area.isActive);
    setSyncDeviceNames(true);
    setFieldErrors({});
    setIsModalOpen(true);
  };

  const handleNameChange = (value: string) => {
    setName(value);
    if (fieldErrors.name) {
      setFieldErrors(prev => {
        const next = { ...prev };
        delete next.name;
        return next;
      });
    }
    if (!editingArea) {
      const nextType = typeTouched ? type : inferAreaType(value);
      if (!typeTouched) {
        setType(nextType);
      }
      if (!codeTouched) {
        setCode(generateAreaCode(value, nextType));
      }
    }
  };

  const handleTypeSelect = (nextType: CampusAreaType) => {
    setTypeTouched(true);
    setType(nextType);
    if (!editingArea && !codeTouched && name.trim()) {
      setCode(generateAreaCode(name, nextType));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateAreaInput(
      { code, name, type, floors, description, isActive },
      areas,
      editingArea?.id || null
    );

    if (!validation.valid) {
      setFieldErrors(validation.errors as Record<string, string>);
      return;
    }

    setIsSaving(true);
    try {
      if (editingArea) {
        const renamed =
          normalizeAreaCompareKey(editingArea.name) !==
          normalizeAreaCompareKey(validation.normalized.name);
        await onUpdateArea(editingArea.id, validation.normalized, {
          syncDevicesFromOldName:
            renamed && syncDeviceNames ? editingArea.name : undefined
        });
      } else {
        await onAddArea(validation.normalized);
      }
      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingArea) return;
    setIsDeleting(true);
    try {
      await onDeleteArea(deletingArea.id);
      setDeletingArea(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreDefaults = async () => {
    if (!onRestoreDefaultAreas || isRestoring) return;
    setIsRestoring(true);
    try {
      await onRestoreDefaultAreas();
    } finally {
      setIsRestoring(false);
    }
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
  };

  const hasActiveFilters = searchQuery.trim() !== '' || typeFilter !== 'ALL' || statusFilter !== 'ALL';

  return (
    <div className="space-y-4 sm:space-y-5 pb-20">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/20">
              <MapPin className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                Bảng Danh Mục Khu Vực
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Quản lý danh sách Khu Giảng đường và Khu Chức năng; thêm mới, chỉnh sửa và xóa đồng bộ toàn hệ thống.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onRestoreDefaultAreas && missingDefaultsCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreDefaults}
                disabled={isRestoring}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
                <span>Bổ sung {missingDefaultsCount} khu vực mặc định</span>
              </button>
            )}
            <button
              type="button"
              id="btn-add-area"
              onClick={() => openAddModal(typeFilter === 'functional_zone' ? 'functional_zone' : 'lecture_hall')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm shadow-blue-600/20 transition"
            >
              <Plus className="h-4 w-4" />
              <span>Thêm Khu Vực Mới</span>
            </button>
          </div>
        </div>

        {/* Summary Metric Cards (clickable quick filters) */}
        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => setTypeFilter('ALL')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'ALL'
                ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Tổng số khu vực
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-slate-900" data-testid="areas-total-count">
                {stats.totalAreas}
              </span>
              <span className="text-[11px] font-medium text-emerald-600">
                {stats.activeAreas} hoạt động
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTypeFilter(typeFilter === 'lecture_hall' ? 'ALL' : 'lecture_hall')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'lecture_hall'
                ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Khu Giảng đường
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-blue-700">{stats.lectureHallCount}</span>
              <span className="text-[11px] font-medium text-slate-500">Phòng học / Đào tạo</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTypeFilter(typeFilter === 'functional_zone' ? 'ALL' : 'functional_zone')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'functional_zone'
                ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Khu Chức năng
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-amber-700">{stats.functionalZoneCount}</span>
              <span className="text-[11px] font-medium text-slate-500">Hành chính / Khác</span>
            </div>
          </button>

          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Thiết bị gắn kết
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-slate-900">{stats.totalLinkedDevices}</span>
              <span className="text-[11px] font-medium text-slate-500">Theo khu vực</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-6 relative">
            <label htmlFor="areas-search-input" className="sr-only">
              Tìm kiếm khu vực
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="areas-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên khu vực, mã khu vực, tầng/phòng hoặc mô tả..."
              className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-9 py-2 text-xs sm:text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="md:col-span-3">
            <label htmlFor="areas-type-filter" className="sr-only">
              Lọc theo phân loại khu vực
            </label>
            <div className="relative">
              <Filter className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <select
                id="areas-type-filter"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as AreaTypeFilterValue)}
                className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="ALL">Tất cả khu vực</option>
                {AREA_TYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <label htmlFor="areas-status-filter" className="sr-only">
              Lọc theo trạng thái hoạt động
            </label>
            <select
              id="areas-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="ALL">Mọi trạng thái</option>
              <option value="active">Đang hoạt động</option>
              <option value="inactive">Tạm ngưng</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="shrink-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
              >
                Đặt lại
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Areas Table (Desktop) & Card List (Mobile) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xs sm:text-sm font-bold text-slate-800">
              Danh Sách Khu Vực ({filteredAreas.length}/{areas.length})
            </h2>
            <span className="rounded-lg bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              {stats.totalLinkedDevices} thiết bị gắn kết
            </span>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            Đồng bộ tự động tới Thiết bị, In mã QR, Báo hỏng &amp; Điều chuyển
          </span>
        </div>

        {filteredAreas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <MapPin className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">
              {hasActiveFilters ? 'Không tìm thấy khu vực phù hợp' : 'Chưa có khu vực nào'}
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {hasActiveFilters
                ? 'Hãy thử điều chỉnh từ khóa tìm kiếm hoặc đặt lại bộ lọc để xem toàn bộ danh sách khu vực.'
                : 'Bấm "Thêm Khu Vực Mới" để tạo khu giảng đường hoặc khu chức năng đầu tiên.'}
            </p>
            <div className="mt-4 flex items-center gap-2">
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  Xóa bộ lọc
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAddModal()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm Khu Vực Mới</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-5 pr-2 w-12 text-center">STT</th>
                    <th className="py-3 px-3 w-32 whitespace-nowrap">Mã khu vực</th>
                    <th className="py-3 px-3">Tên khu vực</th>
                    <th className="py-3 px-3 w-44 whitespace-nowrap">Phân loại</th>
                    <th className="py-3 px-3 w-24 text-center whitespace-nowrap">Thiết bị</th>
                    <th className="py-3 px-3 w-56">Mô tả / Ghi chú</th>
                    <th className="py-3 px-3 w-32 text-center whitespace-nowrap">Trạng thái</th>
                    <th className="py-3 pl-3 pr-5 w-28 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {filteredAreas.map((area, index) => {
                    const deviceCount = stats.deviceCounts[area.id] || 0;
                    return (
                      <tr
                        key={area.id}
                        className={`transition hover:bg-blue-50/40 ${
                          area.isActive ? '' : 'bg-slate-50/70 opacity-75'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2 text-center text-xs font-semibold text-slate-400">
                          {index + 1}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-700">
                            {area.code || '—'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-slate-900">{area.name}</div>
                          {area.floors && (
                            <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                              <span className="truncate max-w-xs">{area.floors}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                              AREA_TYPE_BADGE_STYLES[area.type]
                            }`}
                          >
                            {area.type === 'lecture_hall' ? (
                              <GraduationCap className="h-3.5 w-3.5" />
                            ) : (
                              <Building2 className="h-3.5 w-3.5" />
                            )}
                            <span>{AREA_TYPE_LABELS[area.type]}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                              deviceCount > 0
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            <Layers className="h-3 w-3" />
                            <span>{deviceCount}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          {area.description ? (
                            <div className="flex items-center gap-1.5 text-xs text-slate-600">
                              <FileText className="h-3 w-3 shrink-0 text-slate-400" />
                              <span className="truncate max-w-[220px]" title={area.description}>
                                {area.description}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {area.isActive ? (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Hoạt động</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                              <PauseCircle className="h-3 w-3" />
                              <span>Tạm ngưng</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              aria-label={`Chỉnh sửa khu vực ${area.name}`}
                              title="Chỉnh sửa khu vực"
                              onClick={() => openEditModal(area)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Xóa khu vực ${area.name}`}
                              title="Xóa khu vực"
                              onClick={() => setDeletingArea(area)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 transition"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="divide-y divide-slate-100 md:hidden">
              {filteredAreas.map((area) => {
                const deviceCount = stats.deviceCounts[area.id] || 0;
                return (
                  <div
                    key={area.id}
                    className={`p-4 space-y-2.5 ${area.isActive ? '' : 'bg-slate-50/80 opacity-80'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            {area.code || '—'}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              AREA_TYPE_BADGE_STYLES[area.type]
                            }`}
                          >
                            {AREA_TYPE_LABELS[area.type]}
                          </span>
                          {!area.isActive && (
                            <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Tạm ngưng
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{area.name}</h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Chỉnh sửa khu vực ${area.name}`}
                          onClick={() => openEditModal(area)}
                          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa khu vực ${area.name}`}
                          onClick={() => setDeletingArea(area)}
                          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                        <Layers className="h-3.5 w-3.5" />
                        {deviceCount} thiết bị
                      </span>
                      {area.floors && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {area.floors}
                        </span>
                      )}
                    </div>

                    {area.description && (
                      <p className="text-xs text-slate-500 line-clamp-2">{area.description}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Area Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="area-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="area-modal-title" className="text-base font-bold text-slate-900">
                    {editingArea ? 'Cập Nhật Thông Tin Khu Vực' : 'Thêm Khu Vực Mới'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {editingArea
                      ? 'Chỉnh sửa tên, mã, phân loại hoặc trạng thái khu vực'
                      : 'Thêm mới Khu Giảng đường hoặc Khu Chức năng vào danh mục'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate className="p-5 space-y-4">
              {/* Area Type Selector */}
              <div>
                <span className="block text-xs font-bold text-slate-700 mb-1.5">
                  Phân loại khu vực <span className="text-rose-500">*</span>
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleTypeSelect('lecture_hall')}
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      type === 'lecture_hall'
                        ? 'border-blue-500 bg-blue-50 text-blue-800 ring-1 ring-blue-500/20'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <GraduationCap className={`h-4 w-4 shrink-0 ${type === 'lecture_hall' ? 'text-blue-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">Khu Giảng đường</div>
                      <div className="text-[10px] opacity-75">Giảng đường A, C, D...</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleTypeSelect('functional_zone')}
                    className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      type === 'functional_zone'
                        ? 'border-amber-500 bg-amber-50 text-amber-800 ring-1 ring-amber-500/20'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Building2 className={`h-4 w-4 shrink-0 ${type === 'functional_zone' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">Khu Chức năng</div>
                      <div className="text-[10px] opacity-75">Điều hành, Hiệu bộ...</div>
                    </div>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="area-name-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Tên khu vực <span className="text-rose-500">*</span>
                </label>
                <input
                  id="area-name-input"
                  type="text"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  maxLength={AREA_LIMITS.nameMax}
                  placeholder={
                    type === 'lecture_hall'
                      ? 'VD: Giảng đường B, Khu Thực hành...'
                      : 'VD: Nhà Điều hành, Thư viện, Hội trường...'
                  }
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 ${
                    fieldErrors.name
                      ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500/20'
                      : 'border-slate-300 bg-white focus:border-blue-500 focus:ring-blue-500/20'
                  }`}
                />
                {fieldErrors.name && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.name}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="area-code-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Mã khu vực
                  </label>
                  <input
                    id="area-code-input"
                    type="text"
                    value={code}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setCode(e.target.value.toUpperCase());
                      if (fieldErrors.code) {
                        setFieldErrors(prev => {
                          const next = { ...prev };
                          delete next.code;
                          return next;
                        });
                      }
                    }}
                    maxLength={AREA_LIMITS.codeMax}
                    placeholder={type === 'lecture_hall' ? 'VD: GD-A, GD-KH' : 'VD: CN-NDH, CN-TV'}
                    className={`w-full rounded-xl border px-3.5 py-2.5 font-mono text-sm font-semibold uppercase text-slate-900 focus:outline-none focus:ring-2 ${
                      fieldErrors.code
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-300 bg-white focus:border-blue-500 focus:ring-blue-500/20'
                    }`}
                  />
                  {fieldErrors.code ? (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.code}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-400">Tự động gợi ý nếu để trống</p>
                  )}
                </div>

                <div>
                  <label htmlFor="area-floors-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Số tầng / Phạm vi phòng
                  </label>
                  <input
                    id="area-floors-input"
                    type="text"
                    value={floors}
                    onChange={(e) => setFloors(e.target.value)}
                    maxLength={AREA_LIMITS.floorsMax}
                    placeholder="VD: Tầng 1 - 4 (A101 - A405)"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {fieldErrors.floors && (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.floors}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="area-desc-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Mô tả / Ghi chú chức năng
                </label>
                <textarea
                  id="area-desc-input"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={AREA_LIMITS.descriptionMax}
                  placeholder="Ghi chú đặc điểm khu nhà, phòng học hoặc chức năng quản lý..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                {fieldErrors.description && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.description}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                <div>
                  <label htmlFor="area-active-checkbox" className="text-xs font-bold text-slate-800 cursor-pointer">
                    Khu vực đang hoạt động
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Hiển thị trong danh sách chọn khu vực khi thêm thiết bị, in mã QR và báo hỏng
                  </p>
                </div>
                <input
                  id="area-active-checkbox"
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </div>

              {affectedDevicesForRename > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={syncDeviceNames}
                      onChange={(e) => setSyncDeviceNames(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <strong className="font-bold">Đồng bộ tên khu vực mới cho {affectedDevicesForRename} thiết bị</strong>{' '}
                      đang thuộc "{editingArea?.name}" để vị trí thiết bị luôn khớp.
                    </span>
                  </label>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition"
                >
                  {isSaving
                    ? 'Đang lưu...'
                    : editingArea
                    ? 'Lưu Thay Đổi'
                    : 'Thêm Khu Vực'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingArea && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-area-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 id="delete-area-modal-title" className="text-base font-bold text-slate-900">
                  Xác nhận xóa khu vực
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Bạn có chắc chắn muốn xóa{' '}
                  <strong className="text-slate-900">"{deletingArea.name}"</strong>
                  {deletingArea.code ? ` (${deletingArea.code})` : ''} khỏi bảng danh mục khu vực?
                </p>
              </div>
            </div>

            {(stats.deviceCounts[deletingArea.id] || 0) > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Hiện có <strong>{stats.deviceCounts[deletingArea.id]} thiết bị</strong> đang gắn với khu vực này.
                Xóa khỏi bảng danh mục sẽ không xóa thiết bị, nhưng khu vực này sẽ không còn xuất hiện trong danh sách chọn mới.
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingArea(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white transition"
              >
                {isDeleting ? 'Đang xóa...' : 'Xác Nhận Xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
