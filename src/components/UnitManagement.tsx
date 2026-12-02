import React, { useMemo, useState } from 'react';
import { Device, FunctionalUnit, FunctionalUnitType } from '../types';
import {
  UNIT_LIMITS,
  UNIT_TYPE_LABELS,
  UNIT_TYPE_OPTIONS,
  FunctionalUnitDraft,
  UnitTypeFilterValue,
  buildUnitStats,
  filterFunctionalUnits,
  generateUnitCode,
  inferUnitType,
  normalizeUnitCompareKey,
  validateUnitInput
} from '../utils/unitUtils';
import { FACULTIES } from '../data/mockData';
import {
  Building2,
  Plus,
  Search,
  Edit3,
  Trash2,
  MapPin,
  Phone,
  FileText,
  CheckCircle2,
  PauseCircle,
  AlertTriangle,
  RotateCcw,
  X,
  Layers,
  Filter
} from 'lucide-react';

interface UnitManagementProps {
  units: FunctionalUnit[];
  devices: Device[];
  onAddUnit: (draft: FunctionalUnitDraft) => Promise<void>;
  onUpdateUnit: (
    id: string,
    draft: FunctionalUnitDraft,
    options?: { syncDevicesFromOldName?: string }
  ) => Promise<void>;
  onDeleteUnit: (id: string) => Promise<void>;
  onRestoreDefaultUnits?: () => Promise<number>;
}

const TYPE_BADGE_STYLES: Record<FunctionalUnitType, string> = {
  phong: 'bg-blue-50 text-blue-700 border-blue-200',
  khoa: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  trung_tam: 'bg-amber-50 text-amber-700 border-amber-200',
  vien: 'bg-purple-50 text-purple-700 border-purple-200',
  khac: 'bg-slate-100 text-slate-700 border-slate-200'
};

export const UnitManagement: React.FC<UnitManagementProps> = ({
  units,
  devices,
  onAddUnit,
  onUpdateUnit,
  onDeleteUnit,
  onRestoreDefaultUnits
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<UnitTypeFilterValue>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');

  // Add / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<FunctionalUnit | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeTouched, setCodeTouched] = useState(false);
  const [type, setType] = useState<FunctionalUnitType>('phong');
  const [typeTouched, setTypeTouched] = useState(false);
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [syncDeviceNames, setSyncDeviceNames] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Delete confirmation modal state
  const [deletingUnit, setDeletingUnit] = useState<FunctionalUnit | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const stats = useMemo(() => buildUnitStats(units, devices), [units, devices]);

  const filteredUnits = useMemo(
    () => filterFunctionalUnits(units, searchQuery, typeFilter, statusFilter),
    [units, searchQuery, typeFilter, statusFilter]
  );

  const missingDefaultsCount = useMemo(() => {
    const existingKeys = new Set(units.map(u => normalizeUnitCompareKey(u.name)));
    return FACULTIES.filter(f => !existingKeys.has(normalizeUnitCompareKey(f))).length;
  }, [units]);

  const affectedDevicesForRename = useMemo(() => {
    if (!editingUnit) return 0;
    const oldKey = normalizeUnitCompareKey(editingUnit.name);
    const newKey = normalizeUnitCompareKey(name);
    if (!newKey || oldKey === newKey) return 0;
    return stats.deviceCounts[editingUnit.id] || 0;
  }, [editingUnit, name, stats.deviceCounts]);

  const openAddModal = () => {
    setEditingUnit(null);
    setName('');
    setCode('');
    setCodeTouched(false);
    setType('phong');
    setTypeTouched(false);
    setLocation('');
    setPhone('');
    setNotes('');
    setIsActive(true);
    setSyncDeviceNames(true);
    setFieldErrors({});
    setIsModalOpen(true);
  };

  const openEditModal = (unit: FunctionalUnit) => {
    setEditingUnit(unit);
    setName(unit.name);
    setCode(unit.code || '');
    setCodeTouched(true);
    setType(unit.type);
    setTypeTouched(true);
    setLocation(unit.location || '');
    setPhone(unit.phone || '');
    setNotes(unit.notes || '');
    setIsActive(unit.isActive);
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
    if (!editingUnit) {
      if (!typeTouched) {
        setType(inferUnitType(value));
      }
      if (!codeTouched) {
        setCode(generateUnitCode(value));
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateUnitInput(
      { code, name, type, location, phone, notes, isActive },
      units,
      editingUnit?.id || null
    );

    if (!validation.valid) {
      setFieldErrors(validation.errors as Record<string, string>);
      return;
    }

    setIsSaving(true);
    try {
      if (editingUnit) {
        const renamed =
          normalizeUnitCompareKey(editingUnit.name) !==
          normalizeUnitCompareKey(validation.normalized.name);
        await onUpdateUnit(editingUnit.id, validation.normalized, {
          syncDevicesFromOldName:
            renamed && syncDeviceNames ? editingUnit.name : undefined
        });
      } else {
        await onAddUnit(validation.normalized);
      }
      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUnit) return;
    setIsDeleting(true);
    try {
      await onDeleteUnit(deletingUnit.id);
      setDeletingUnit(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRestoreDefaults = async () => {
    if (!onRestoreDefaultUnits || isRestoring) return;
    setIsRestoring(true);
    try {
      await onRestoreDefaultUnits();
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
              <Building2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                Bảng Danh Mục Đơn Vị Chức Năng
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Thêm mới, chỉnh sửa và quản lý danh sách Khoa, Phòng chức năng, Trung tâm, Viện đồng bộ toàn hệ thống.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onRestoreDefaultUnits && missingDefaultsCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreDefaults}
                disabled={isRestoring}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
                <span>Bổ sung {missingDefaultsCount} đơn vị mặc định</span>
              </button>
            )}
            <button
              type="button"
              id="btn-add-unit"
              onClick={openAddModal}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm shadow-blue-600/20 transition"
            >
              <Plus className="h-4 w-4" />
              <span>Thêm Đơn Vị Mới</span>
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
              Tổng số đơn vị
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-slate-900" data-testid="units-total-count">
                {stats.totalUnits}
              </span>
              <span className="text-[11px] font-medium text-emerald-600">
                {stats.activeUnits} hoạt động
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTypeFilter(typeFilter === 'phong' ? 'ALL' : 'phong')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'phong'
                ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Phòng chức năng
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-blue-700">{stats.phongCount}</span>
              <span className="text-[11px] font-medium text-slate-500">Phòng ban</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTypeFilter(typeFilter === 'khoa' ? 'ALL' : 'khoa')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'khoa'
                ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Khoa chuyên môn
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-emerald-700">{stats.khoaCount}</span>
              <span className="text-[11px] font-medium text-slate-500">Khoa đào tạo</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTypeFilter(typeFilter === 'other_group' ? 'ALL' : 'other_group')}
            className={`text-left rounded-xl border p-3.5 transition ${
              typeFilter === 'other_group' || typeFilter === 'trung_tam' || typeFilter === 'vien' || typeFilter === 'khac'
                ? 'border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/20'
                : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Trung tâm / Viện / Khác
            </p>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-extrabold text-amber-700">{stats.otherCount}</span>
              <span className="text-[11px] font-medium text-slate-500">
                TT, Viện &amp; Tổ
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-6 relative">
            <label htmlFor="units-search-input" className="sr-only">
              Tìm kiếm đơn vị chức năng
            </label>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="units-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên đơn vị, mã đơn vị, vị trí hoặc ghi chú..."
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
            <label htmlFor="units-type-filter" className="sr-only">
              Lọc theo phân loại đơn vị
            </label>
            <div className="relative">
              <Filter className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <select
                id="units-type-filter"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as UnitTypeFilterValue)}
                className="w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs sm:text-sm font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="ALL">Tất cả phân loại</option>
                {UNIT_TYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
                <option value="other_group">Trung tâm / Viện / Khác</option>
              </select>
            </div>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <label htmlFor="units-status-filter" className="sr-only">
              Lọc theo trạng thái hoạt động
            </label>
            <select
              id="units-status-filter"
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

      {/* Main Units Table (Desktop) & Card List (Mobile) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xs sm:text-sm font-bold text-slate-800">
              Danh Sách Đơn Vị ({filteredUnits.length}/{units.length})
            </h2>
            <span className="rounded-lg bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              {stats.totalLinkedDevices} thiết bị gắn kết
            </span>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            Thay đổi sẽ tự động cập nhật ở biểu mẫu Thiết bị, Điều chuyển &amp; Kiểm kê
          </span>
        </div>

        {filteredUnits.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
              <Building2 className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">
              {hasActiveFilters ? 'Không tìm thấy đơn vị phù hợp' : 'Chưa có đơn vị chức năng nào'}
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-500">
              {hasActiveFilters
                ? 'Hãy thử điều chỉnh từ khóa tìm kiếm hoặc đặt lại bộ lọc để xem toàn bộ danh sách đơn vị.'
                : 'Bấm "Thêm Đơn Vị Mới" để tạo đơn vị chức năng đầu tiên cho hệ thống.'}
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
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm Đơn Vị Mới</span>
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
                    <th className="py-3 px-3 w-36 whitespace-nowrap">Mã đơn vị</th>
                    <th className="py-3 px-3">Tên đơn vị chức năng</th>
                    <th className="py-3 px-3 w-40 whitespace-nowrap">Phân loại</th>
                    <th className="py-3 px-3 w-24 text-center whitespace-nowrap">Thiết bị</th>
                    <th className="py-3 px-3 w-44">Liên hệ / Ghi chú</th>
                    <th className="py-3 px-3 w-32 text-center whitespace-nowrap">Trạng thái</th>
                    <th className="py-3 pl-3 pr-5 w-28 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {filteredUnits.map((unit, index) => {
                    const deviceCount = stats.deviceCounts[unit.id] || 0;
                    return (
                      <tr
                        key={unit.id}
                        className={`transition hover:bg-blue-50/40 ${
                          unit.isActive ? '' : 'bg-slate-50/70 opacity-75'
                        }`}
                      >
                        <td className="py-3.5 pl-5 pr-2 text-center text-xs font-semibold text-slate-400">
                          {index + 1}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold text-slate-700">
                            {unit.code || '—'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-slate-900">{unit.name}</div>
                          {unit.location && (
                            <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                              <span className="truncate max-w-xs">{unit.location}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                              TYPE_BADGE_STYLES[unit.type] || TYPE_BADGE_STYLES.khac
                            }`}
                          >
                            {UNIT_TYPE_LABELS[unit.type] || UNIT_TYPE_LABELS.khac}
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
                          {unit.phone || unit.notes ? (
                            <div className="space-y-0.5 text-xs text-slate-600">
                              {unit.phone && (
                                <div className="flex items-center gap-1 font-medium">
                                  <Phone className="h-3 w-3 shrink-0 text-slate-400" />
                                  <span>{unit.phone}</span>
                                </div>
                              )}
                              {unit.notes && (
                                <div className="flex items-center gap-1 text-slate-500">
                                  <FileText className="h-3 w-3 shrink-0 text-slate-400" />
                                  <span className="truncate max-w-[180px]" title={unit.notes}>
                                    {unit.notes}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          {unit.isActive ? (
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
                              aria-label={`Chỉnh sửa đơn vị ${unit.name}`}
                              title="Chỉnh sửa đơn vị"
                              onClick={() => openEditModal(unit)}
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Xóa đơn vị ${unit.name}`}
                              title="Xóa đơn vị"
                              onClick={() => setDeletingUnit(unit)}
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
              {filteredUnits.map((unit) => {
                const deviceCount = stats.deviceCounts[unit.id] || 0;
                return (
                  <div
                    key={unit.id}
                    className={`p-4 space-y-2.5 ${unit.isActive ? '' : 'bg-slate-50/80 opacity-80'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                          <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                            {unit.code || '—'}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              TYPE_BADGE_STYLES[unit.type] || TYPE_BADGE_STYLES.khac
                            }`}
                          >
                            {UNIT_TYPE_LABELS[unit.type]}
                          </span>
                          {!unit.isActive && (
                            <span className="rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Tạm ngưng
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-slate-900">{unit.name}</h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Chỉnh sửa đơn vị ${unit.name}`}
                          onClick={() => openEditModal(unit)}
                          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa đơn vị ${unit.name}`}
                          onClick={() => setDeletingUnit(unit)}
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
                      {unit.location && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {unit.location}
                        </span>
                      )}
                      {unit.phone && (
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          <Phone className="h-3.5 w-3.5 text-slate-400" />
                          {unit.phone}
                        </span>
                      )}
                    </div>

                    {unit.notes && (
                      <p className="text-xs text-slate-500 line-clamp-2">{unit.notes}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Unit Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unit-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="unit-modal-title" className="text-base font-bold text-slate-900">
                    {editingUnit ? 'Cập Nhật Đơn Vị Chức Năng' : 'Thêm Đơn Vị Chức Năng Mới'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {editingUnit
                      ? 'Chỉnh sửa thông tin tên, mã hoặc trạng thái đơn vị'
                      : 'Nhập tên đơn vị chức năng để thêm vào danh mục hệ thống'}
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
              <div>
                <label htmlFor="unit-name-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Tên đơn vị chức năng <span className="text-rose-500">*</span>
                </label>
                <input
                  id="unit-name-input"
                  type="text"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  maxLength={UNIT_LIMITS.nameMax}
                  placeholder="VD: Phòng Đảm bảo chất lượng, Khoa Marketing..."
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
                  <label htmlFor="unit-code-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Mã đơn vị
                  </label>
                  <input
                    id="unit-code-input"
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
                    maxLength={UNIT_LIMITS.codeMax}
                    placeholder="VD: P-CSVC, K-KT"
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
                  <label htmlFor="unit-type-select" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Phân loại đơn vị
                  </label>
                  <select
                    id="unit-type-select"
                    value={type}
                    onChange={(e) => {
                      setTypeTouched(true);
                      setType(e.target.value as FunctionalUnitType);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {UNIT_TYPE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="unit-location-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Vị trí / Khu nhà
                  </label>
                  <input
                    id="unit-location-input"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    maxLength={UNIT_LIMITS.locationMax}
                    placeholder="VD: Khu Hiệu bộ - Tầng 2"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {fieldErrors.location && (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.location}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="unit-phone-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Số điện thoại liên hệ
                  </label>
                  <input
                    id="unit-phone-input"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={UNIT_LIMITS.phoneMax}
                    placeholder="VD: 0236.3950xxx"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {fieldErrors.phone && (
                    <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.phone}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="unit-notes-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Ghi chú chức năng
                </label>
                <textarea
                  id="unit-notes-input"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={UNIT_LIMITS.notesMax}
                  placeholder="Thông tin bổ sung về đầu mối quản lý thiết bị tại đơn vị..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                {fieldErrors.notes && (
                  <p role="alert" className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.notes}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                <div>
                  <label htmlFor="unit-active-checkbox" className="text-xs font-bold text-slate-800 cursor-pointer">
                    Đơn vị đang hoạt động
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Hiển thị trong danh sách chọn Khoa / Đơn vị khi thêm thiết bị mới
                  </p>
                </div>
                <input
                  id="unit-active-checkbox"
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
                      <strong className="font-bold">Đồng bộ tên đơn vị mới cho {affectedDevicesForRename} thiết bị</strong>{' '}
                      đang thuộc "{editingUnit?.name}" để dữ liệu thống kê luôn nhất quán.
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
                    : editingUnit
                    ? 'Lưu Thay Đổi'
                    : 'Thêm Đơn Vị'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingUnit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-unit-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 id="delete-unit-modal-title" className="text-base font-bold text-slate-900">
                  Xác nhận xóa đơn vị
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Bạn có chắc chắn muốn xóa đơn vị{' '}
                  <strong className="text-slate-900">"{deletingUnit.name}"</strong>
                  {deletingUnit.code ? ` (${deletingUnit.code})` : ''} khỏi bảng danh mục?
                </p>
              </div>
            </div>

            {(stats.deviceCounts[deletingUnit.id] || 0) > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Hiện có <strong>{stats.deviceCounts[deletingUnit.id]} thiết bị</strong> đang gắn với đơn vị này.
                Xóa khỏi bảng danh mục sẽ không xóa thiết bị, nhưng đơn vị này sẽ không còn xuất hiện trong danh sách chuẩn cho thiết bị mới.
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingUnit(null)}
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
