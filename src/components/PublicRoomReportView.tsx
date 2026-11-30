import React, { useEffect, useState } from 'react';
import { DUELogo } from './DUELogo';
import {
  TELEGRAM_BOT_USERNAME,
  STANDARD_ROOM_EQUIPMENT,
  buildRoomTelegramLink,
  formatRoomDisplay,
  formatRoomLocation
} from '../lib/telegramRoomQr';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  LogIn,
  MapPin,
  Send,
  Wrench
} from 'lucide-react';

interface PublicRoomReportViewProps {
  room: string;
  lectureHall: string;
  onExitToApp: () => void;
}

interface RoomDeviceItem {
  id: string;
  name: string;
  serialNumber: string;
  faculty: string;
  lectureHall: string;
  room: string;
  status: string;
}

const QUICK_ISSUE_CHIPS = [
  'Không kết nối được',
  'Không lên nguồn',
  'Mất tiếng / Hú rè',
  'Không mát / Chảy nước',
  'Đứt cáp HDMI / VGA'
];

export const PublicRoomReportView: React.FC<PublicRoomReportViewProps> = ({
  room,
  lectureHall,
  onExitToApp
}) => {
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [roomDevices, setRoomDevices] = useState<RoomDeviceItem[]>([]);
  const [resolvedRoom, setResolvedRoom] = useState(room);
  const [resolvedHall, setResolvedHall] = useState(lectureHall);
  const [resolvedFaculty, setResolvedFaculty] = useState('');

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [customDeviceName, setCustomDeviceName] = useState<string>('');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'urgent'>('low');
  const [reporterName, setReporterName] = useState<string>('Cán Bộ Khoa / Giảng Đường');
  const [description, setDescription] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedInfo, setSubmittedInfo] = useState<{
    incidentId: string;
    deviceName: string;
    telegramSent: boolean;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoadingDevices(true);
      try {
        const params = new URLSearchParams({ room, hall: lectureHall });
        const res = await fetch(`/api/public/room-devices?${params.toString()}`);
        const data = await res.json();
        if (mounted && res.ok && data.success) {
          setRoomDevices(data.devices || []);
          if (data.room) setResolvedRoom(data.room);
          if (data.lectureHall) setResolvedHall(data.lectureHall);
          if (data.faculty) setResolvedFaculty(data.faculty);
        }
      } catch {
        // Fallback to URL params
      } finally {
        if (mounted) setLoadingDevices(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [room, lectureHall]);

  const telegramDirectLink = buildRoomTelegramLink(
    resolvedRoom,
    resolvedHall,
    TELEGRAM_BOT_USERNAME
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const matchedDev = roomDevices.find(d => d.id === selectedDeviceId);
    const finalDeviceName = matchedDev ? matchedDev.name : customDeviceName.trim();

    if (!finalDeviceName) {
      setErrorMsg('Vui lòng chọn hoặc nhập tên thiết bị gặp sự cố.');
      return;
    }
    if (!description.trim()) {
      setErrorMsg('Vui lòng nhập mô tả chi tiết sự cố.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/room-incident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: matchedDev?.faculty || resolvedFaculty || resolvedHall || 'Phòng Cơ sở vật chất',
          deviceId: matchedDev ? matchedDev.id : 'custom',
          deviceName: finalDeviceName,
          deviceSn: matchedDev ? matchedDev.serialNumber : 'N/A',
          severity,
          reporterName: reporterName.trim() || 'Cán Bộ Khoa / Giảng Đường',
          description: description.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Không thể gửi báo cáo sự cố lúc này.');
        return;
      }

      setSubmittedInfo({
        incidentId: data.incidentId,
        deviceName: finalDeviceName,
        telegramSent: Boolean(data.telegramSent)
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Lỗi kết nối máy chủ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 py-5 px-3 sm:px-6 flex flex-col items-center">
      <div className="w-full max-w-xl space-y-4">
        {/* Header Card */}
        <div className="rounded-2xl bg-gradient-to-r from-blue-900 via-sky-900 to-indigo-900 text-white p-5 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="bg-white p-1.5 rounded-xl shrink-0">
                <DUELogo size="sm" />
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                  Phòng Cơ Sở Vật Chất • DUE
                </div>
                <h1 className="text-base sm:text-lg font-black leading-tight">
                  Báo Hỏng Nhanh Phòng Học
                </h1>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitToApp}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Đăng nhập</span>
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-white/10 border border-white/20 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-extrabold text-white">
                <MapPin className="h-4 w-4 text-sky-300 shrink-0" />
                <span>{formatRoomDisplay(resolvedRoom)}</span>
              </div>
              {resolvedHall && (
                <div className="flex items-center gap-1.5 text-xs text-sky-200 font-semibold">
                  <Building2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{resolvedHall}</span>
                </div>
              )}
            </div>

            <a
              href={telegramDirectLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs transition shadow-sm shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Báo qua @{TELEGRAM_BOT_USERNAME}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {/* Success Screen or Form */}
        {submittedInfo ? (
          <div className="rounded-2xl bg-white p-6 shadow-md border border-emerald-200 text-center space-y-4">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-extrabold text-slate-900">
                Đã Gửi Báo Hỏng Thành Công!
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Sự cố thiết bị <strong>{submittedInfo.deviceName}</strong> tại{' '}
                <strong>{formatRoomLocation(resolvedRoom, resolvedHall, resolvedFaculty)}</strong> đã được ghi nhận vào hệ thống DUE
                {submittedInfo.telegramSent
                  ? ` và chuyển tức thì tới nhóm kỹ thuật qua Telegram @${TELEGRAM_BOT_USERNAME}.`
                  : '.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSubmittedInfo(null);
                  setDescription('');
                  setSelectedDeviceId('');
                  setCustomDeviceName('');
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition"
              >
                Báo hỏng thiết bị khác tại phòng này
              </button>
              <a
                href={telegramDirectLink}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold transition inline-flex items-center justify-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5 text-sky-600" />
                <span>Mở Telegram Bot</span>
              </a>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-white p-5 sm:p-6 shadow-md border border-slate-200 space-y-4"
          >
            {/* Device Picker */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                1. Chọn thiết bị gặp sự cố tại {formatRoomDisplay(resolvedRoom)} *
              </label>

              {loadingDevices ? (
                <div className="text-xs text-slate-400 py-2">Đang tải danh sách thiết bị phòng...</div>
              ) : roomDevices.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {roomDevices.map(dev => {
                    const active = selectedDeviceId === dev.id;
                    return (
                      <button
                        key={dev.id}
                        type="button"
                        onClick={() => {
                          setSelectedDeviceId(dev.id);
                          setCustomDeviceName(dev.name);
                        }}
                        className={`p-3 rounded-xl border text-left transition flex items-start gap-2 ${
                          active
                            ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-500'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <Wrench className={`h-4 w-4 shrink-0 mt-0.5 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{dev.name}</div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            SN: {dev.serialNumber}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="pt-1">
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Hoặc chọn nhanh nhóm thiết bị phòng học:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STANDARD_ROOM_EQUIPMENT.map(item => {
                    const active = !selectedDeviceId && customDeviceName === item;
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => {
                          setSelectedDeviceId('');
                          setCustomDeviceName(item);
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>

              <input
                type="text"
                value={customDeviceName}
                onChange={e => {
                  setSelectedDeviceId('');
                  setCustomDeviceName(e.target.value);
                }}
                placeholder="Tên thiết bị cần báo hỏng..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {/* Severity & Reporter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-800">2. Mức độ sự cố</label>
                <select
                  value={severity}
                  onChange={e => setSeverity(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold bg-white text-slate-800 focus:border-sky-500 focus:outline-none"
                >
                  <option value="low">⚪ THẤP (Tạm sử dụng được)</option>
                  <option value="medium">🟡 TRUNG BÌNH (Cần xử lý sớm)</option>
                  <option value="high">🔴 CAO (Ảnh hưởng giảng dạy)</option>
                  <option value="urgent">🚨 KHẨN CẤP (Ngừng lớp học)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-800">3. Người báo cáo</label>
                <input
                  type="text"
                  value={reporterName}
                  onChange={e => setReporterName(e.target.value)}
                  placeholder="Tên giảng viên / sinh viên..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Fault description + Quick chips */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-800">
                4. Mô tả chi tiết sự cố *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_ISSUE_CHIPS.map(chip => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDescription(chip)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-sky-50 hover:text-sky-800 border border-slate-200 text-[11px] font-medium text-slate-700 transition"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                required
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Ví dụ: Không kết nối được, máy chiếu không lên hình, micro mất tiếng..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-800 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-extrabold uppercase tracking-wider shadow-md transition active:scale-[0.98] flex items-center justify-center gap-2"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'Đang gửi thông báo...' : `Gửi Báo Hỏng Ngay Qua @${TELEGRAM_BOT_USERNAME}`}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
