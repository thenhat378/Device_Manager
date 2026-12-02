import React, { useEffect, useRef, useState } from 'react';
import { Device, HardwareComponentLink } from '../types';
import {
  AssetSerialPattern,
  buildDesktopAssetSerial,
  buildUnixShellCommand,
  buildWindowsPowerShellCommand,
  buildWindowsProbeBatFile,
  buildWindowsProbePs1File,
  computeHardwareFingerprint,
  detectBrowserPartialHardware,
  extractRoomCode,
  findLinkedDeviceByHardware,
  formatHardwareSpecsSummary,
  generateProbeCode,
  getNextMachineSeqInRoom,
  parseHardwareInput,
  suggestDesktopDeviceName
} from '../lib/pcHardwareProbe';
import {
  Cpu,
  HardDrive,
  MemoryStick,
  Terminal,
  Copy,
  Check,
  ClipboardPaste,
  Download,
  Sparkles,
  Link2,
  AlertTriangle,
  Monitor,
  RefreshCw,
  Upload,
  CheckCircle2,
  Radio
} from 'lucide-react';

interface DesktopHardwarePanelProps {
  devices: Device[];
  editingDeviceId: string | null;
  serialNumber: string;
  deviceName: string;
  category: string;
  room: string;
  hardwareProfile: HardwareComponentLink;
  onChangeHardwareProfile: (next: HardwareComponentLink) => void;
  onApplyLinkedAsset: (updates: {
    serialNumber?: string;
    name?: string;
    specs?: string;
    hardwareProfile: HardwareComponentLink;
  }) => void;
  onOpenExistingDevice: (device: Device) => void;
}

export const DesktopHardwarePanel: React.FC<DesktopHardwarePanelProps> = ({
  devices,
  editingDeviceId,
  serialNumber,
  deviceName,
  category,
  room,
  hardwareProfile,
  onChangeHardwareProfile,
  onApplyLinkedAsset,
  onOpenExistingDevice
}) => {
  const [osTab, setOsTab] = useState<'windows' | 'unix' | 'browser'>('windows');
  const [probeCode, setProbeCode] = useState<string>(() => generateProbeCode());
  const [isListeningProbe, setIsListeningProbe] = useState(false);
  const [probeStatusMsg, setProbeStatusMsg] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [pasteBox, setPasteBox] = useState('');
  const [pasteBoxHighlight, setPasteBoxHighlight] = useState(false);
  const [parseFeedback, setParseFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [serialPattern, setSerialPattern] = useState<AssetSerialPattern>('pc_room_seq');
  const [machineSeq, setMachineSeq] = useState<number>(() =>
    getNextMachineSeqInRoom({ room, devices, excludeDeviceId: editingDeviceId })
  );
  const [autoSyncSpecs, setAutoSyncSpecs] = useState(true);
  const [detectingBrowser, setDetectingBrowser] = useState(false);

  const fileImportRef = useRef<HTMLInputElement>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Re-suggest next machine STT in the selected room when room or device list changes
  useEffect(() => {
    if (!editingDeviceId) {
      setMachineSeq(getNextMachineSeqInRoom({ room, devices, excludeDeviceId: editingDeviceId }));
    }
  }, [room, devices, editingDeviceId]);

  const roomCode = extractRoomCode(room);
  const formattedSeq = machineSeq < 100 ? String(Math.max(1, machineSeq)).padStart(2, '0') : String(machineSeq);
  const previewPcCode = `PC-${roomCode}-${formattedSeq}`;

  const serverOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const activeCommand =
    osTab === 'windows'
      ? buildWindowsPowerShellCommand({ probeCode, serverOrigin })
      : buildUnixShellCommand({ probeCode, serverOrigin });

  const fingerprint = computeHardwareFingerprint(hardwareProfile);
  const effectiveProfile: HardwareComponentLink = {
    ...hardwareProfile,
    hardwareFingerprint: fingerprint || hardwareProfile.hardwareFingerprint || '',
    linkedAssetCode: serialNumber.trim() || hardwareProfile.linkedAssetCode || ''
  };

  const matchedExisting = findLinkedDeviceByHardware(devices, effectiveProfile, editingDeviceId);

  const applyCollectedHardware = (
    incoming: Partial<HardwareComponentLink>,
    sourceLabel: string,
    method: HardwareComponentLink['collectionMethod']
  ) => {
    const merged: HardwareComponentLink = {
      ...hardwareProfile,
      ...Object.fromEntries(
        Object.entries(incoming).filter(([, v]) => typeof v === 'string' && v.trim() !== '')
      ),
      collectionMethod: method,
      lastSyncedAt: new Date().toISOString()
    };
    merged.hardwareFingerprint = computeHardwareFingerprint(merged);

    // Auto-generate serial number (PC-MaPhong-STT) if missing
    const nextSerial =
      serialNumber.trim() ||
      buildDesktopAssetSerial({
        category,
        room,
        hostname: merged.hostname,
        biosSerial: merged.biosSerial,
        machineSeq,
        existingSerials: devices.filter((d) => d.id !== editingDeviceId).map((d) => d.serialNumber),
        pattern: serialPattern
      });

    merged.linkedAssetCode = nextSerial;

    const nextName = deviceName.trim() || suggestDesktopDeviceName(merged, room);
    const nextSpecs = autoSyncSpecs ? formatHardwareSpecsSummary(merged) : undefined;

    onChangeHardwareProfile(merged);
    onApplyLinkedAsset({
      serialNumber: !serialNumber.trim() ? nextSerial : undefined,
      name: !deviceName.trim() ? nextName : undefined,
      specs: nextSpecs,
      hardwareProfile: merged
    });

    setParseFeedback({
      type: 'success',
      text: `${sourceLabel} thành công! Đã ghép cấu hình phần cứng với mã tài sản ${nextSerial}.`
    });
  };

  // Poll server for live hardware probe pushed from target desktop
  useEffect(() => {
    if (!isListeningProbe) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/devices/hardware-probe/${encodeURIComponent(probeCode)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.found && data?.payload) {
          setIsListeningProbe(false);
          setProbeStatusMsg(`Đã nhận dữ liệu trực tiếp từ máy ${data.payload.hostname || probeCode}!`);
          applyCollectedHardware(
            data.payload,
            `Đồng bộ tự động từ máy ${data.payload.hostname || probeCode}`,
            'probe_push'
          );
        }
      } catch {
        // Retry next interval
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isListeningProbe, probeCode]);

  // Global Ctrl+V capture when user pastes hardware JSON anywhere inside the panel
  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isPasteBox = target === pasteTextareaRef.current;
      const isOtherEditable =
        !isPasteBox &&
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isOtherEditable) return;

      const text = e.clipboardData?.getData('text/plain') || '';
      if (!text.trim()) return;
      const parsed = parseHardwareInput(text);
      if (parsed) {
        e.preventDefault();
        setPasteBox(text);
        setPasteBoxHighlight(false);
        applyCollectedHardware(parsed, 'Dán cấu hình (Ctrl+V)', 'clipboard_paste');
      } else if (isPasteBox) {
        setParseFeedback({
          type: 'error',
          text: 'Dữ liệu vừa dán chưa đúng định dạng cấu hình phần cứng. Hãy copy lại kết quả từ lệnh PowerShell.'
        });
      }
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hardwareProfile, serialNumber, deviceName, room, category, machineSeq, serialPattern, autoSyncSpecs]);

  const handleCopyCommand = async () => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeCommand);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const tmp = document.createElement('textarea');
        tmp.value = activeCommand;
        tmp.setAttribute('readonly', '');
        tmp.style.position = 'fixed';
        tmp.style.opacity = '0';
        document.body.appendChild(tmp);
        tmp.select();
        copied = document.execCommand('copy');
        document.body.removeChild(tmp);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedCmd(true);
      setIsListeningProbe(true);
      setProbeStatusMsg(`Đã copy lệnh (Mã kết nối ${probeCode}). Chạy lệnh trên máy đích rồi nhấn Ctrl+V vào ô dán hoặc chờ đồng bộ.`);
      setTimeout(() => setCopiedCmd(false), 2500);
    } else {
      setParseFeedback({
        type: 'info',
        text: 'Hãy bôi đen đoạn lệnh ở khung đen bên dưới và nhấn Ctrl+C để copy.'
      });
    }
  };

  const focusPasteTextareaWithHint = (hintText: string) => {
    setPasteBoxHighlight(true);
    setParseFeedback({
      type: 'info',
      text: hintText
    });
    setTimeout(() => {
      pasteTextareaRef.current?.focus();
      pasteTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 30);
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        focusPasteTextareaWithHint(
          'Ô dán đã sẵn sàng — nhấn Ctrl+V (hoặc chuột phải → Dán) để điền cấu hình tự động.'
        );
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setParseFeedback({
          type: 'error',
          text: 'Clipboard đang trống. Hãy chạy lệnh trên máy tính trước rồi bấm Dán lại.'
        });
        return;
      }
      setPasteBox(text);
      setPasteBoxHighlight(false);
      const parsed = parseHardwareInput(text);
      if (!parsed) {
        setParseFeedback({
          type: 'error',
          text: 'Không nhận diện được thông tin phần cứng trong Clipboard. Hãy kiểm tra lại dữ liệu JSON hoặc systeminfo.'
        });
        return;
      }
      applyCollectedHardware(parsed, 'Đọc dữ liệu từ Clipboard', 'clipboard_paste');
    } catch {
      focusPasteTextareaWithHint(
        'Trình duyệt giới hạn đọc Clipboard tự động trong khung nhúng — con trỏ đã đặt sẵn vào ô bên dưới, bạn chỉ cần nhấn Ctrl+V!'
      );
    }
  };

  const handleParseManualText = (raw: string) => {
    setPasteBox(raw);
    setPasteBoxHighlight(false);
    if (!raw.trim()) {
      setParseFeedback(null);
      return;
    }
    const parsed = parseHardwareInput(raw);
    if (parsed) {
      applyCollectedHardware(parsed, 'Phân tích dữ liệu phần cứng', 'clipboard_paste');
    }
  };

  const handleImportProbeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      const parsed = parseHardwareInput(text);
      if (parsed) {
        applyCollectedHardware(parsed, `Nhập từ file ${file.name}`, 'script_import');
      } else {
        setParseFeedback({
          type: 'error',
          text: `Không đọc được thông tin phần cứng từ file ${file.name}.`
        });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleDownloadPs1Script = () => {
    const content = buildWindowsProbePs1File({ probeCode, serverOrigin });
    const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lay-cau-hinh-pc-${probeCode}.ps1`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsListeningProbe(true);
  };

  const handleDownloadBatScript = () => {
    const content = buildWindowsProbeBatFile({ probeCode, serverOrigin });
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `LayCauHinhPC_${probeCode}.bat`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsListeningProbe(true);
    setProbeStatusMsg(
      `Đã tải file .bat (Mã ${probeCode}). Chạy file trên máy tính đích → sau đó nhấn Ctrl+V vào ô bên dưới hoặc chọn file <TênMáy>_cauhinh.json vừa tạo để nhập.`
    );
  };

  const handleBrowserQuickProbe = async () => {
    setDetectingBrowser(true);
    try {
      const partial = await detectBrowserPartialHardware();
      applyCollectedHardware(partial, 'Đọc thông tin cơ bản từ trình duyệt', 'browser_partial');
    } finally {
      setDetectingBrowser(false);
    }
  };

  const handleFieldChange = (field: keyof HardwareComponentLink, val: string) => {
    const updated: HardwareComponentLink = {
      ...hardwareProfile,
      [field]: val,
      collectionMethod: hardwareProfile.collectionMethod || 'manual',
      lastSyncedAt: new Date().toISOString()
    };
    updated.hardwareFingerprint = computeHardwareFingerprint(updated);
    updated.linkedAssetCode = serialNumber.trim() || updated.linkedAssetCode;
    onChangeHardwareProfile(updated);
    if (autoSyncSpecs) {
      onApplyLinkedAsset({
        specs: formatHardwareSpecsSummary(updated),
        hardwareProfile: updated
      });
    }
  };

  const handleAutoGenerateSerialAndLink = () => {
    const generatedSn = buildDesktopAssetSerial({
      category,
      room,
      hostname: effectiveProfile.hostname,
      biosSerial: effectiveProfile.biosSerial,
      machineSeq,
      existingSerials: devices.filter((d) => d.id !== editingDeviceId).map((d) => d.serialNumber),
      pattern: serialPattern
    });
    const linkedProfile: HardwareComponentLink = {
      ...effectiveProfile,
      hardwareFingerprint: computeHardwareFingerprint(effectiveProfile),
      linkedAssetCode: generatedSn,
      lastSyncedAt: new Date().toISOString()
    };
    const suggestedName = deviceName.trim() || suggestDesktopDeviceName(linkedProfile, room);
    const formattedSpecs = autoSyncSpecs ? formatHardwareSpecsSummary(linkedProfile) : undefined;

    onChangeHardwareProfile(linkedProfile);
    onApplyLinkedAsset({
      serialNumber: generatedSn,
      name: suggestedName,
      specs: formattedSpecs,
      hardwareProfile: linkedProfile
    });
    setParseFeedback({
      type: 'success',
      text: `Đã tự động sinh mã tài sản ${generatedSn} và liên kết với cấu hình phần cứng (${linkedProfile.hardwareFingerprint || 'PC'}).`
    });
  };

  return (
    <div className="rounded-2xl border border-blue-200 bg-slate-50/90 p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="flex items-start gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>Cấu Hình Máy Tính Để Bàn & Tự Động Liên Kết Phần Cứng</span>
              {fingerprint && (
                <span className="rounded-md bg-blue-100 text-blue-800 border border-blue-200 px-2 py-0.5 text-[11px] font-mono font-bold">
                  {fingerprint}
                </span>
              )}
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              Thu thập tự động CPU, RAM, Mainboard, Ổ cứng, Serial, Tên máy và ghép chặt vào Mã tài sản (SN) để quản lý PC lắp ráp.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleAutoGenerateSerialAndLink}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 text-xs font-bold transition shrink-0 shadow-xs active:scale-95"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-300" />
          Sinh Mã Seri & Ghép Cấu Hình
        </button>
      </div>

      {/* Step 1: Auto-Collect Options */}
      <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setOsTab('windows')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                osTab === 'windows' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Windows (PowerShell)
            </button>
            <button
              type="button"
              onClick={() => setOsTab('unix')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                osTab === 'unix' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              macOS / Linux
            </button>
            <button
              type="button"
              onClick={() => setOsTab('browser')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                osTab === 'browser' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Quét nhanh trình duyệt
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
              Mã phiên: {probeCode}
            </span>
            <button
              type="button"
              onClick={() => {
                setProbeCode(generateProbeCode());
                setIsListeningProbe(false);
                setProbeStatusMsg(null);
              }}
              className="text-slate-500 hover:text-slate-800 p-1 rounded hover:bg-slate-100"
              title="Đổi mã kết nối mới"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {osTab === 'browser' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3">
            <div className="text-xs text-amber-900 space-y-0.5">
              <p className="font-bold">Lưu ý bảo mật trình duyệt:</p>
              <p>
                Trình duyệt web chỉ đọc được số luồng CPU, RAM ước lượng, GPU và hệ điều hành. Để lấy chính xác <strong>Mainboard, Serial BIOS, Tên máy và Ổ cứng</strong>, hãy dùng tab <strong>Windows (PowerShell)</strong>.
              </p>
            </div>
            <button
              type="button"
              disabled={detectingBrowser}
              onClick={handleBrowserQuickProbe}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 text-xs font-bold shrink-0 transition"
            >
              <Monitor className="h-3.5 w-3.5" />
              {detectingBrowser ? 'Đang đọc...' : 'Đọc từ trình duyệt này'}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                {osTab === 'windows'
                  ? 'Bấm "Tải File Chạy Ngay (.bat)" để chạy trực tiếp, hoặc mở PowerShell / CMD → dán lệnh bên dưới (tự lấy CPU, RAM, Mainboard, Ổ cứng, Serial, Tên máy):'
                  : 'Mở Terminal trên máy tính đích và dán lệnh bên dưới để tự động thu thập cấu hình:'}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyCommand}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold transition"
                >
                  {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCmd ? 'Đã Copy Lệnh' : 'Copy Lệnh 1 Dòng'}
                </button>
                {osTab === 'windows' && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadBatScript}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3 py-1.5 text-xs font-bold transition"
                      title="Tải file .bat - bấm đúp chuột chạy trực tiếp trên Windows không cần mở PowerShell"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-600" />
                      Tải File Chạy Ngay (.bat)
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPs1Script}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 text-xs font-bold transition"
                      title="Tải file script PowerShell (.ps1) lưu cả file JSON"
                    >
                      <Download className="h-3.5 w-3.5 text-blue-600" />
                      Script (.ps1)
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="relative">
              <div className="flex items-start gap-2 rounded-xl bg-slate-900 text-emerald-300 p-3 font-mono text-[11px] overflow-x-auto leading-relaxed">
                <Terminal className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                <code className="break-all select-all">{activeCommand}</code>
              </div>
            </div>

            {/* Live listener status + Quick Clipboard Paste & File Import */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold transition shadow-2xs"
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  Dán Cấu Hình Từ Clipboard
                </button>

                <input
                  ref={fileImportRef}
                  type="file"
                  accept=".json,.txt,.log"
                  onChange={handleImportProbeFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileImportRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 px-3 py-1.5 text-xs font-semibold transition"
                >
                  <Upload className="h-3.5 w-3.5 text-slate-500" />
                  Nhập file .json / systeminfo
                </button>

                <button
                  type="button"
                  onClick={() => setIsListeningProbe((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    isListeningProbe
                      ? 'border-blue-300 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Radio className={`h-3.5 w-3.5 ${isListeningProbe ? 'animate-pulse text-blue-600' : 'text-slate-400'}`} />
                  {isListeningProbe ? `Đang chờ máy ${probeCode}...` : 'Bật chờ đồng bộ trực tiếp'}
                </button>
              </div>
            </div>

            {probeStatusMsg && (
              <p className="text-[11px] text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5 font-medium">
                {probeStatusMsg}
              </p>
            )}

            <div>
              <textarea
                ref={pasteTextareaRef}
                rows={2}
                value={pasteBox}
                onChange={(e) => handleParseManualText(e.target.value)}
                placeholder="Nhấn Ctrl+V (hoặc chuột phải → Dán) kết quả JSON / systeminfo từ máy tính vào đây..."
                className={`w-full rounded-xl border px-3 py-2 text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition ${
                  pasteBoxHighlight
                    ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-300'
                    : 'border-slate-300 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-blue-200'
                }`}
              />
            </div>
          </div>
        )}

        {parseFeedback && (
          <div
            className={`rounded-xl px-3 py-2 text-xs font-medium flex items-center gap-2 border ${
              parseFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : parseFeedback.type === 'info'
                ? 'bg-blue-50 border-blue-200 text-blue-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {parseFeedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : parseFeedback.type === 'info' ? (
              <ClipboardPaste className="h-4 w-4 text-blue-600 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            )}
            <span>{parseFeedback.text}</span>
          </div>
        )}
      </div>

      {/* Hardware Duplicate / Existing Link Alert */}
      {matchedExisting && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs text-amber-900">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>Phát hiện phần cứng này đã liên kết với thiết bị đang có trên hệ thống!</span>
            </div>
            <p>
              Thiết bị: <strong>{matchedExisting.device.name}</strong> · Mã tài sản:{' '}
              <span className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-amber-200">
                {matchedExisting.device.serialNumber}
              </span>{' '}
              ({matchedExisting.device.location.lectureHall} - {matchedExisting.device.location.room})
            </p>
            <p className="text-[11px] text-amber-800">
              Dấu hiệu khớp: {matchedExisting.matchReasons.join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenExistingDevice(matchedExisting.device)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3 py-2 text-xs font-bold shrink-0 transition"
          >
            <Link2 className="h-3.5 w-3.5" />
            Cập nhật thiết bị này
          </button>
        </div>
      )}

      {/* Step 2: Structured 7 Hardware Components + OS/GPU */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
            <Cpu className="h-3.5 w-3.5 text-blue-600" />
            CPU (Loại chip, số nhân/luồng, xung)
          </label>
          <input
            type="text"
            value={hardwareProfile.cpu || ''}
            onChange={(e) => handleFieldChange('cpu', e.target.value)}
            placeholder="vd: Intel Core i5-12400 (6C/12T @ 2.5GHz)"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
            <MemoryStick className="h-3.5 w-3.5 text-emerald-600" />
            RAM (Dung lượng, loại DDR3/DDR4/DDR5, Bus)
          </label>
          <input
            type="text"
            value={hardwareProfile.ram || ''}
            onChange={(e) => handleFieldChange('ram', e.target.value)}
            placeholder="vd: 16 GB DDR4-3200MHz (2 thanh: 8GB+8GB)"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
            <Cpu className="h-3.5 w-3.5 text-indigo-600" />
            Mainboard (Hãng, Model, Phiên bản)
          </label>
          <input
            type="text"
            value={hardwareProfile.mainboard || ''}
            onChange={(e) => handleFieldChange('mainboard', e.target.value)}
            placeholder="vd: ASUS PRIME B660M-K D4 (Rev 1.xx)"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
            <HardDrive className="h-3.5 w-3.5 text-amber-600" />
            Ổ cứng (Loại NVMe/SATA SSD/HDD, Dung lượng)
          </label>
          <input
            type="text"
            value={hardwareProfile.storage || ''}
            onChange={(e) => handleFieldChange('storage', e.target.value)}
            placeholder="vd: [NVMe SSD] Kingston SNV2S500G (500GB)"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1">
            Serial Phần Cứng (BIOS / Mainboard)
          </label>
          <input
            type="text"
            value={hardwareProfile.biosSerial || ''}
            onChange={(e) => handleFieldChange('biosSerial', e.target.value)}
            placeholder="vd: 220498123456"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
            <Monitor className="h-3.5 w-3.5 text-slate-600" />
            Tên máy (Hostname)
          </label>
          <input
            type="text"
            value={hardwareProfile.hostname || ''}
            onChange={(e) => handleFieldChange('hostname', e.target.value)}
            placeholder="vd: LAB01-PC12"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1">
            Hệ điều hành (tùy chọn)
          </label>
          <input
            type="text"
            value={hardwareProfile.os || ''}
            onChange={(e) => handleFieldChange('os', e.target.value)}
            placeholder="vd: Windows 11 Pro"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-700 mb-1">
            Card màn hình / GPU (tùy chọn)
          </label>
          <input
            type="text"
            value={hardwareProfile.gpu || ''}
            onChange={(e) => handleFieldChange('gpu', e.target.value)}
            placeholder="vd: Intel UHD Graphics 730"
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>
      </div>

      {/* Step 3: Asset Code Pairing & Sync Bar */}
      <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-bold text-slate-700">Cấu trúc mã tài sản:</span>
            <select
              value={serialPattern}
              onChange={(e) => setSerialPattern(e.target.value as AssetSerialPattern)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
            >
              <option value="pc_room_seq">PC-Mã phòng-STT máy ({previewPcCode})</option>
              <option value="host_year">DUE-PC-Năm-Tên máy/Serial</option>
              <option value="due_pc">DUE-PC-Mã phòng-Serial</option>
            </select>

            {serialPattern === 'pc_room_seq' && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                <span className="text-slate-500 font-medium">Mã phòng:</span>
                <span className="font-mono font-bold text-slate-900">{roomCode}</span>
                <span className="text-slate-300">|</span>
                <label className="text-slate-500 font-medium" htmlFor="pc-machine-seq-input">STT máy:</label>
                <input
                  id="pc-machine-seq-input"
                  type="number"
                  min={1}
                  max={999}
                  value={machineSeq}
                  onChange={(e) => setMachineSeq(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center font-mono font-bold text-slate-900"
                />
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 font-medium">
            <input
              type="checkbox"
              checked={autoSyncSpecs}
              onChange={(e) => setAutoSyncSpecs(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>Tự động điền thông số vào tem QR</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="text-slate-600">Liên kết hiện tại:</span>
            <span className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
              {serialNumber.trim() || previewPcCode}
            </span>
            <span className="text-slate-400">↔</span>
            <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
              {fingerprint || 'Chờ phần cứng'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500">
            Mẫu tự động: <strong className="font-mono text-slate-800">{previewPcCode}</strong>
          </span>
        </div>
      </div>
    </div>
  );
};
