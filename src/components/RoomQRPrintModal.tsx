import React, { useState, useMemo, useRef, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Device } from '../types';
import { LECTURE_HALLS } from '../data/mockData';
import { DUELogo } from './DUELogo';
import {
  TELEGRAM_BOT_USERNAME,
  buildRoomTelegramLink,
  buildRoomWebReportLink,
  formatRoomDisplay,
  normalizeRoomName
} from '../lib/telegramRoomQr';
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
  Trash2,
  Download
} from 'lucide-react';

export interface ClassroomEntry {
  key: string;
  room: string;
  lectureHall: string;
  faculty: string;
  deviceCount: number;
  isCustom?: boolean;
}

interface RoomQRPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  devices: Device[];
  initialRoomKey?: string;
}

const CUSTOM_ROOMS_STORAGE_KEY = 'DUE_CUSTOM_QR_ROOMS_V1';

function makeRoomKey(room: string, lectureHall: string): string {
  return `${normalizeRoomName(room)}__${(lectureHall || '').trim().toLowerCase()}`;
}

export const RoomQRPrintModal: React.FC<RoomQRPrintModalProps> = ({
  isOpen,
  onClose,
  devices,
  initialRoomKey
}) => {
  const [qrMode, setQrMode] = useState<'telegram' | 'web'>('web');
  const [gridDensity, setGridDensity] = useState<2 | 4 | 6>(4);
  const [hallFilter, setHallFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [printFeedback, setPrintFeedback] = useState<string | null>(null);

  // Custom extra rooms (stored locally in browser only — zero DB schema change)
  const [customRooms, setCustomRooms] = useState<ClassroomEntry[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_ROOMS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [newRoomName, setNewRoomName] = useState('');
  const [newLectureHall, setNewLectureHall] = useState(LECTURE_HALLS[2] || 'Giảng đường D');
  const [newFaculty, setNewFaculty] = useState('');

  // Build deduplicated list of all classrooms (room + lectureHall) from devices + custom entries
  const allRooms = useMemo<ClassroomEntry[]>(() => {
    const map = new Map<string, ClassroomEntry>();

    devices.forEach(dev => {
      const rawRoom = (dev.location?.room || '').trim();
      if (!rawRoom) return;
      const rawHall = (dev.location?.lectureHall || '').trim() || 'Khu Giảng đường';
      const rawFaculty = (dev.location?.faculty || '').trim();
      const key = makeRoomKey(rawRoom, rawHall);

      const existing = map.get(key);
      if (existing) {
        existing.deviceCount += 1;
        if (!existing.faculty && rawFaculty) existing.faculty = rawFaculty;
      } else {
        map.set(key, {
          key,
          room: rawRoom,
          lectureHall: rawHall,
          faculty: rawFaculty,
          deviceCount: 1
        });
      }
    });

    customRooms.forEach(cr => {
      const key = makeRoomKey(cr.room, cr.lectureHall);
      if (!map.has(key)) {
        map.set(key, { ...cr, key, isCustom: true });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      const hallCmp = a.lectureHall.localeCompare(b.lectureHall, 'vi');
      if (hallCmp !== 0) return hallCmp;
      return a.room.localeCompare(b.room, 'vi');
    });
  }, [devices, customRooms]);

  const availableHalls = useMemo(() => {
    const set = new Set<string>(LECTURE_HALLS);
    allRooms.forEach(r => {
      if (r.lectureHall) set.add(r.lectureHall);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [allRooms]);

  const filteredRooms = useMemo(() => {
    return allRooms.filter(r => {
      if (hallFilter !== 'ALL' && r.lectureHall !== hallFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          r.room.toLowerCase().includes(q) ||
          r.lectureHall.toLowerCase().includes(q) ||
          r.faculty.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allRooms, hallFilter, searchQuery]);

  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialRoomKey && allRooms.some(r => r.key === initialRoomKey)) {
      setSelectedKeys([initialRoomKey]);
    } else if (selectedKeys.length === 0 && allRooms.length > 0) {
      setSelectedKeys(allRooms.map(r => r.key));
    }
  }, [isOpen, initialRoomKey, allRooms.length]);

  const printGridRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  const selectedRooms = allRooms.filter(r => selectedKeys.includes(r.key));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const getQrValueForRoom = (entry: ClassroomEntry) => {
    if (qrMode === 'web') {
      return buildRoomWebReportLink(origin, entry.room, entry.lectureHall);
    }
    return buildRoomTelegramLink(entry.room, entry.lectureHall, TELEGRAM_BOT_USERNAME);
  };

  const handleAddCustomRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoom = newRoomName.trim();
    const cleanHall = newLectureHall.trim();
    if (!cleanRoom || !cleanHall) return;

    const key = makeRoomKey(cleanRoom, cleanHall);
    const entry: ClassroomEntry = {
      key,
      room: cleanRoom,
      lectureHall: cleanHall,
      faculty: newFaculty.trim(),
      deviceCount: 0,
      isCustom: true
    };

    const next = [...customRooms.filter(r => r.key !== key), entry];
    setCustomRooms(next);
    try {
      localStorage.setItem(CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    setSelectedKeys(prev => (prev.includes(key) ? prev : [key, ...prev]));
    setNewRoomName('');
    setNewFaculty('');
  };

  const handleRemoveCustomRoom = (key: string) => {
    const next = customRooms.filter(r => r.key !== key);
    setCustomRooms(next);
    setSelectedKeys(prev => prev.filter(k => k !== key));
    try {
      localStorage.setItem(CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const toggleSelectAllFiltered = () => {
    const filteredKeySet = new Set(filteredRooms.map(r => r.key));
    const allFilteredSelected =
      filteredRooms.length > 0 && filteredRooms.every(r => selectedKeys.includes(r.key));

    if (allFilteredSelected) {
      setSelectedKeys(prev => prev.filter(k => !filteredKeySet.has(k)));
    } else {
      setSelectedKeys(prev => Array.from(new Set([...prev, ...filteredRooms.map(r => r.key)])));
    }
  };

  const toggleRoom = (key: string) => {
    setSelectedKeys(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const handleCopyLink = (entry: ClassroomEntry) => {
    const link = getQrValueForRoom(entry);
    navigator.clipboard.writeText(link).then(() => {
      setCopiedKey(entry.key);
      setTimeout(() => setCopiedKey(null), 2000);
    });
  };

  const handleDownloadSingleSvg = (entry: ClassroomEntry) => {
    const cardEl = printGridRef.current?.querySelector(`[data-room-key="${CSS.escape(entry.key)}"]`);
    const svgEl = cardEl?.querySelector('svg[data-qr-svg="true"]');
    if (!svgEl) return;

    const svgData = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = `${entry.lectureHall}_${entry.room}`
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_');
    link.download = `QR_PHONG_${safeName}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintA4 = () => {
    if (selectedRooms.length === 0 || !printGridRef.current) return;

    const printWindow = window.open('', '_blank', 'width=960,height=840');
    if (!printWindow) {
      setPrintFeedback('Trình duyệt đang chặn cửa sổ bật lên (popup). Hãy cho phép popup rồi nhấn In lại.');
      return;
    }
    setPrintFeedback(null);

    const cols = gridDensity === 2 ? 1 : 2;
    const renderedHtml = printGridRef.current.innerHTML;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="vi">
        <head>
          <meta charset="UTF-8" />
          <title>In Mã QR Báo Hỏng Phòng Học - DUE (@${TELEGRAM_BOT_USERNAME})</title>
        </head>
        <body style="margin:0;padding:0;background:#fff;">
          <div class="no-print" style="padding:12px 16px;background:#e0f2fe;border-bottom:1px solid #7dd3fc;text-align:center;font-family:system-ui,sans-serif;font-size:13px;">
            📄 Bản xem trước in khổ A4 (${selectedRooms.length} phòng học) — Bot Telegram <strong>@${TELEGRAM_BOT_USERNAME}</strong>
            <button onclick="window.print()" style="margin-left:12px;padding:7px 16px;background:#0284c7;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;">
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
      @page { size: A4 portrait; margin: 10mm 8mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { background: #fff !important; color: #0f172a !important; }
      .a4-room-grid {
        display: grid !important;
        grid-template-columns: repeat(${cols}, minmax(0, 1fr)) !important;
        gap: 8mm !important;
        width: 100% !important;
        padding: 4mm !important;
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-2 sm:p-4 backdrop-blur-xs animate-fade-in">
      <div className="bg-white w-full max-w-6xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-sky-900 to-blue-900 px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-sky-500/25 border border-sky-400/40 flex items-center justify-center shrink-0">
              <QrCode className="h-5 w-5 text-sky-200" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base tracking-tight flex items-center gap-2">
                Mã QR Báo Hỏng Nhanh Theo Phòng Học &amp; Giảng Đường
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono bg-sky-400/20 text-sky-100 border border-sky-300/30 px-2 py-0.5 rounded-full">
                  @{TELEGRAM_BOT_USERNAME}
                </span>
              </h3>
              <p className="text-[11px] text-sky-200">
                Mỗi phòng học có 1 mã QR riêng chứa Tên phòng + Giảng đường — quét điện thoại báo hỏng trực tiếp qua Telegram
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          {/* QR Target Mode */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-white p-0.5 rounded-xl border border-slate-300 shadow-2xs">
              <button
                type="button"
                onClick={() => setQrMode('web')}
                className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                  qrMode === 'web'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>QR Chat Báo Hỏng Nhanh (Không cần đăng nhập)</span>
              </button>
              <button
                type="button"
                onClick={() => setQrMode('telegram')}
                className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition ${
                  qrMode === 'telegram'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>QR Telegram (@{TELEGRAM_BOT_USERNAME})</span>
              </button>
            </div>
          </div>

          {/* A4 Density */}
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-600 hidden md:inline">Bố cục trang A4:</span>
            <div className="flex bg-white p-0.5 rounded-xl border border-slate-300">
              {([2, 4, 6] as const).map(num => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setGridDensity(num)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition ${
                    gridDensity === num
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {num} Phòng / A4
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 bg-slate-100/70">
          {/* Left Panel: Room Selector & Add Room */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            {/* Add Additional Room (Local only, does not mutate DB) */}
            <form
              onSubmit={handleAddCustomRoom}
              className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5 shadow-2xs"
            >
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 text-sky-600" />
                <span>Tạo thêm mã QR phòng học mới</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={newRoomName}
                  onChange={e => setNewRoomName(e.target.value)}
                  placeholder="Tên phòng (VD: D105)"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-sky-500 focus:outline-none font-semibold"
                />
                <select
                  value={newLectureHall}
                  onChange={e => setNewLectureHall(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white focus:border-sky-500 focus:outline-none font-medium"
                >
                  {availableHalls.map(h => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newFaculty}
                  onChange={e => setNewFaculty(e.target.value)}
                  placeholder="Khoa / Đơn vị (tùy chọn)"
                  className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs transition shrink-0"
                >
                  + Thêm QR
                </button>
              </div>
            </form>

            {/* Room List Picker */}
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-col gap-2.5 flex-1 min-h-[320px] max-h-[540px] shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={toggleSelectAllFiltered}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-sky-700 transition"
                >
                  {filteredRooms.length > 0 &&
                  filteredRooms.every(r => selectedKeys.includes(r.key)) ? (
                    <CheckSquare className="h-4 w-4 text-sky-600" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400" />
                  )}
                  <span>
                    Chọn tất cả ({selectedKeys.length}/{allRooms.length})
                  </span>
                </button>
                <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">
                  {allRooms.length} phòng
                </span>
              </div>

              {/* Filters */}
              <div className="grid grid-cols-1 gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên phòng, giảng đường..."
                    className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-1.5 text-xs focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <select
                  value={hallFilter}
                  onChange={e => setHallFilter(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="ALL">-- Tất cả Giảng đường / Khu nhà --</option>
                  {availableHalls.map(hall => (
                    <option key={hall} value={hall}>
                      {hall}
                    </option>
                  ))}
                </select>
              </div>

              {/* Scrollable Room Items */}
              <div className="overflow-y-auto space-y-1.5 flex-1 pr-1">
                {filteredRooms.length === 0 ? (
                  <p className="text-center text-xs text-slate-400 py-8">
                    Chưa có phòng học nào khớp bộ lọc. Bạn có thể thêm phòng ở khung trên.
                  </p>
                ) : (
                  filteredRooms.map(entry => {
                    const isChecked = selectedKeys.includes(entry.key);
                    return (
                      <div
                        key={entry.key}
                        onClick={() => toggleRoom(entry.key)}
                        className={`p-2.5 rounded-xl border text-xs cursor-pointer transition flex items-start gap-2.5 ${
                          isChecked
                            ? 'bg-sky-50/80 border-sky-300 text-slate-900'
                            : 'bg-slate-50/60 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          className="mt-0.5 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-extrabold text-slate-900 truncate">
                              {formatRoomDisplay(entry.room)}
                            </span>
                            {entry.isCustom ? (
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  handleRemoveCustomRoom(entry.key);
                                }}
                                className="text-slate-400 hover:text-rose-600 p-0.5"
                                title="Xóa phòng tạo thêm"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                {entry.deviceCount} TB
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-semibold text-sky-800 truncate flex items-center gap-1 mt-0.5">
                            <Building2 className="h-3 w-3 shrink-0" />
                            <span>{entry.lectureHall}</span>
                          </p>
                          {entry.faculty && (
                            <p className="text-[10px] text-slate-500 truncate">{entry.faculty}</p>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Right Panel: A4 Live Preview */}
          <div className="lg:col-span-8 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 uppercase tracking-wider">
                Xem Trước Thẻ QR Dán Phòng Học ({selectedRooms.length} phòng)
              </span>
              <span className="text-[11px] text-slate-500">
                {qrMode === 'telegram'
                  ? `Quét mở trực tiếp Telegram @${TELEGRAM_BOT_USERNAME}`
                  : 'Quét mở Chat báo hỏng ngay (Không cần đăng nhập) → Telegram'}
              </span>
            </div>

            {printFeedback && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                {printFeedback}
              </div>
            )}

            <div className="flex-1 overflow-auto bg-slate-200/80 p-3 sm:p-5 rounded-xl border border-slate-300 shadow-inner">
              <div className="bg-white shadow-lg rounded-lg p-4 sm:p-6 border border-slate-300 mx-auto max-w-[740px] min-h-[600px]">
                {selectedRooms.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-slate-400 space-y-2">
                    <QrCode className="h-12 w-12 text-slate-300" />
                    <p className="text-xs font-bold text-slate-600">Chưa chọn phòng học nào</p>
                    <p className="text-[11px]">Hãy chọn phòng học ở danh sách bên trái để hiển thị mã QR</p>
                  </div>
                ) : (
                  <div
                    ref={printGridRef}
                    className={`grid gap-4 ${gridDensity === 2 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}
                  >
                    {selectedRooms.map(entry => {
                      const qrValue = getQrValueForRoom(entry);
                      const isCompact = gridDensity === 6;

                      return (
                        <div
                          key={entry.key}
                          data-room-key={entry.key}
                          className="room-qr-card border-2 border-blue-900 rounded-xl bg-white overflow-hidden flex flex-col justify-between shadow-xs"
                        >
                          {/* Card Header */}
                          <div className="bg-blue-900 text-white px-3 py-2 flex items-center gap-2.5">
                            <div className="bg-white p-1 rounded-lg shrink-0">
                              <DUELogo size="sm" className="w-6 h-7" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[9px] font-bold uppercase tracking-wider text-sky-200 leading-tight">
                                Trường Đại Học Kinh Tế - ĐH Đà Nẵng
                              </div>
                              <div className="text-xs font-extrabold uppercase tracking-tight text-white leading-tight truncate">
                                QUÉT QR BÁO HỎNG THIẾT BỊ
                              </div>
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className={`p-3 flex flex-col items-center text-center gap-2.5 ${isCompact ? 'py-2.5' : 'py-3.5'}`}>
                            {/* Room + Lecture Hall Highlight */}
                            <div className="w-full rounded-lg bg-sky-50 border border-sky-200 px-3 py-2">
                              <div className={`${isCompact ? 'text-base' : 'text-lg'} font-black text-blue-950 tracking-tight leading-tight`}>
                                {formatRoomDisplay(entry.room).toUpperCase()}
                              </div>
                              <div className="text-xs font-bold text-sky-700 mt-0.5">
                                {entry.lectureHall}
                              </div>
                              {entry.faculty && (
                                <div className="text-[10px] font-medium text-slate-500 truncate mt-0.5">
                                  {entry.faculty}
                                </div>
                              )}
                            </div>

                            {/* QR Code */}
                            <div className="p-2.5 bg-white rounded-xl border-2 border-slate-900 shadow-2xs inline-flex items-center justify-center">
                              <QRCodeSVG
                                data-qr-svg="true"
                                value={qrValue}
                                size={gridDensity === 2 ? 190 : gridDensity === 4 ? 140 : 112}
                                level="M"
                              />
                            </div>

                            {/* Instructions */}
                            <div className="text-[10px] text-slate-600 leading-snug space-y-0.5 w-full">
                              <div className="font-bold text-slate-800">
                                {qrMode === 'telegram' ? (
                                  <>
                                    Quét bằng Camera để báo hỏng qua Telegram{' '}
                                    <span className="font-mono text-sky-700">@{TELEGRAM_BOT_USERNAME}</span>
                                  </>
                                ) : (
                                  'Quét bằng Camera để chat báo hỏng ngay — Không cần đăng nhập'
                                )}
                              </div>
                              <div className="text-slate-500">
                                Máy chiếu · Cáp HDMI/VGA · Điều hoà · Micro · Điện · Bàn ghế
                              </div>
                            </div>
                          </div>

                          {/* Card Footer + Non-print quick buttons */}
                          <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 flex items-center justify-between text-[10px] text-slate-500">
                            <span className="font-bold text-slate-700 truncate">
                              Phòng Cơ sở vật chất DUE
                            </span>
                            <div className="no-print-in-card flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCopyLink(entry)}
                                className="p-1 rounded hover:bg-slate-200 text-slate-600 transition"
                                title="Sao chép liên kết QR"
                              >
                                {copiedKey === entry.key ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleSvg(entry)}
                                className="p-1 rounded hover:bg-slate-200 text-slate-600 transition"
                                title="Tải file SVG mã QR phòng này"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              <a
                                href={qrValue}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 rounded hover:bg-sky-100 text-sky-700 transition"
                                title="Mở thử liên kết báo hỏng phòng này"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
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
            Sẵn sàng in <strong className="text-slate-900">{selectedRooms.length} mã QR phòng học</strong> ({qrMode === 'telegram' ? `Telegram @${TELEGRAM_BOT_USERNAME}` : 'Chat báo hỏng không cần đăng nhập → Telegram'}).
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={handlePrintA4}
              disabled={selectedRooms.length === 0}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-bold shadow-md transition active:scale-95"
            >
              <Printer className="h-4 w-4" />
              <span>In Khổ A4 ({selectedRooms.length} Phòng)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
