import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { DUELogo } from './DUELogo';
import {
  TELEGRAM_BOT_USERNAME,
  STANDARD_ROOM_EQUIPMENT,
  buildRoomTelegramLink,
  formatRoomDisplay,
  formatRoomLocation
} from '../lib/telegramRoomQr';
import {
  Camera,
  Send,
  ScanLine,
  ArrowUp,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileImage,
  RefreshCw,
  User as UserIcon,
  Wrench,
  RotateCcw,
  ExternalLink
} from 'lucide-react';

interface PublicRoomReportViewProps {
  room?: string;
  lectureHall?: string;
  initialCode?: string;
  onExitToApp?: () => void;
}

interface RoomDeviceItem {
  id: string;
  name: string;
  serialNumber: string;
  category?: string;
  specs?: string;
  faculty: string;
  lectureHall: string;
  room: string;
  status: string;
}

interface RoomSummary {
  room: string;
  lectureHall: string;
  faculty: string;
  deviceCount: number;
}

type SeverityLevel = 'low' | 'medium' | 'high' | 'urgent';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  time: string;
  kind?: 'normal' | 'ticket_created' | 'status_accepted' | 'status_resolved' | 'error';
  meta?: {
    incidentId?: string;
    deviceName?: string;
    deviceSn?: string;
    location?: string;
    severityLabel?: string;
    telegramSent?: boolean;
    telegramError?: string;
    technicianName?: string;
    resolutionNotes?: string;
  };
}

interface TrackedIncident {
  id: string;
  deviceName: string;
  lastStatus: string;
  lastAcceptedBy: string;
}

const SUPPORTED_BARCODE_FORMATS = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.CODE_93,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.DATA_MATRIX,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.PDF_417,
  Html5QrcodeSupportedFormats.AZTEC,
  Html5QrcodeSupportedFormats.CODABAR
];

const QUICK_FAULTS = [
  'Không kết nối được / Mất tín hiệu',
  'Không lên nguồn / Mất điện',
  'Mất tiếng / Micro bị hú rè',
  'Không mát / Chảy nước',
  'Đứt cáp HDMI / VGA',
  'Hư hỏng cần kiểm tra gấp'
];

const SEVERITY_OPTIONS: Array<{ value: SeverityLevel; label: string; activeClass: string }> = [
  { value: 'low', label: 'Thấp', activeClass: 'bg-slate-800 text-white border-slate-800' },
  { value: 'medium', label: 'Trung bình', activeClass: 'bg-amber-600 text-white border-amber-600' },
  { value: 'high', label: 'Cao', activeClass: 'bg-orange-600 text-white border-orange-600' },
  { value: 'urgent', label: 'Khẩn cấp', activeClass: 'bg-rose-600 text-white border-rose-600' }
];

const REPORTER_STORAGE_KEY = 'DUE_QUICK_CHAT_REPORTER_NAME';

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function severityLabelText(level: SeverityLevel): string {
  switch (level) {
    case 'urgent':
      return 'Khẩn cấp';
    case 'high':
      return 'Cao';
    case 'low':
      return 'Thấp';
    default:
      return 'Trung bình';
  }
}

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, ctx.currentTime);
    gain.gain.setValueAtTime(0.1, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // Ignore audio context restriction
  }
}

function inferDeviceFromFreeText(
  text: string,
  roomDevices: RoomDeviceItem[]
): { id: string; name: string; serialNumber: string; category?: string } {
  const lower = text.toLowerCase();

  for (const dev of roomDevices) {
    if (
      dev.name &&
      (lower.includes(dev.name.toLowerCase()) ||
        (dev.serialNumber && dev.serialNumber !== 'N/A' && lower.includes(dev.serialNumber.toLowerCase())))
    ) {
      return {
        id: dev.id,
        name: dev.name,
        serialNumber: dev.serialNumber || 'N/A',
        category: dev.category || ''
      };
    }
  }

  const keywordMap: Array<{ keywords: string[]; label: string }> = [
    { keywords: ['máy chiếu', 'may chieu', 'projector', 'màn chiếu', 'man chieu'], label: 'Máy chiếu' },
    { keywords: ['hdmi', 'dây cáp', 'day cap', 'cáp tín hiệu'], label: 'Dây cáp HDMI' },
    { keywords: ['vga'], label: 'Dây VGA' },
    { keywords: ['điều hoà', 'điều hòa', 'dieu hoa', 'máy lạnh', 'may lanh', 'chảy nước'], label: 'Điều hoà' },
    { keywords: ['micro', 'mic ', 'loa', 'âm thanh', 'am thanh', 'hú rè', 'mất tiếng'], label: 'Âm thanh / Micro' },
    { keywords: ['điện', 'bóng đèn', 'đèn', 'ổ cắm', 'quạt', 'cb ', 'mất điện'], label: 'Thiết bị điện' },
    { keywords: ['wifi', 'wi-fi', 'mạng', 'internet', 'lan'], label: 'Mạng / Wi-Fi' },
    { keywords: ['bàn', 'ghế', 'bảng', 'cửa'], label: 'Bàn ghế' }
  ];

  for (const rule of keywordMap) {
    if (rule.keywords.some(kw => lower.includes(kw))) {
      const matchedRoomDev = roomDevices.find(d =>
        d.name.toLowerCase().includes(rule.label.toLowerCase().split(' / ')[0])
      );
      if (matchedRoomDev) {
        return {
          id: matchedRoomDev.id,
          name: matchedRoomDev.name,
          serialNumber: matchedRoomDev.serialNumber || 'N/A',
          category: matchedRoomDev.category || rule.label
        };
      }
      return { id: 'custom', name: rule.label, serialNumber: 'N/A', category: rule.label };
    }
  }

  return { id: 'custom', name: 'Thiết bị phòng học', serialNumber: 'N/A', category: 'Thiết bị phòng học' };
}

export const PublicRoomReportView: React.FC<PublicRoomReportViewProps> = ({
  room: initialRoom = '',
  lectureHall: initialHall = '',
  initialCode = ''
}) => {
  const hasInitialContext = Boolean(initialRoom.trim() || initialCode.trim());

  // Mode: 'scan' (camera/barcode scanner) vs 'chat' (active instant fault chat)
  const [viewMode, setViewMode] = useState<'scan' | 'chat'>(hasInitialContext ? 'chat' : 'scan');

  // Resolved Room & Devices Context
  const [resolvedRoom, setResolvedRoom] = useState<string>(
    initialRoom.trim() ? formatRoomDisplay(initialRoom) : ''
  );
  const [resolvedHall, setResolvedHall] = useState<string>(initialHall.trim());
  const [resolvedFaculty, setResolvedFaculty] = useState<string>(initialHall.trim() || 'Phòng Cơ sở vật chất');
  const [roomDevices, setRoomDevices] = useState<RoomDeviceItem[]>([]);
  const [isResolving, setIsResolving] = useState<boolean>(hasInitialContext);

  // Scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [availableRooms, setAvailableRooms] = useState<RoomSummary[]>([]);
  const [isScanningFile, setIsScanningFile] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanLockRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerElemId = 'public-quick-chat-scanner';

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatStep, setChatStep] = useState<'pick_device' | 'describe_fault' | 'submitted'>('pick_device');
  const [selectedDevice, setSelectedDevice] = useState<{
    id: string;
    name: string;
    serialNumber: string;
    category?: string;
  } | null>(null);
  const [severity, setSeverity] = useState<SeverityLevel>('medium');
  const [composerText, setComposerText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Required Reporter Name — starts blank by default, mandatory on submit
  const [reporterName, setReporterName] = useState<string>('');
  const [reporterError, setReporterError] = useState<string | null>(null);

  // Tracked incidents for real-time technician status updates in chat
  const [trackedIncidents, setTrackedIncidents] = useState<TrackedIncident[]>([]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const reporterInputRef = useRef<HTMLInputElement | null>(null);

  const appendMessage = (msg: Omit<ChatMessage, 'id' | 'time'>) => {
    setMessages(prev => [
      ...prev,
      {
        ...msg,
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: nowTimeLabel()
      }
    ]);
  };

  // Auto-scroll chat to latest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatStep, isSubmitting]);

  // Load room suggestions when in scan mode (for quick manual fallback if no camera)
  useEffect(() => {
    if (viewMode !== 'scan' || availableRooms.length > 0) return;
    fetch('/api/public/rooms')
      .then(r => r.json())
      .then(data => {
        if (data?.success && Array.isArray(data.rooms)) {
          setAvailableRooms(data.rooms);
        }
      })
      .catch(() => {});
  }, [viewMode, availableRooms.length]);

  // Stop camera helper
  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup warnings
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  // Start camera automatically in scan mode
  const startCamera = async () => {
    setCameraError(null);
    scanLockRef.current = false;

    const elem = document.getElementById(scannerElemId);
    if (!elem) return;

    try {
      await stopCamera();
      const html5QrCode = new Html5Qrcode(scannerElemId, {
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
        verbose: false,
        experimentalFeatures: {
          useBarCodeDetectorIfSupported: true
        }
      });
      scannerRef.current = html5QrCode;

      const config = {
        fps: 25,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
          width: Math.min(Math.floor(viewfinderWidth * 0.86), 340),
          height: Math.min(Math.floor(viewfinderHeight * 0.62), 210)
        }),
        disableFlip: false
      };

      const onDecoded = (decodedText: string) => {
        if (scanLockRef.current) return;
        scanLockRef.current = true;
        playScanBeep();
        if (navigator.vibrate) navigator.vibrate(100);
        void stopCamera();
        void resolveCodeAndStartChat(decodedText);
      };

      let started = false;
      try {
        await html5QrCode.start({ facingMode: 'environment' }, config, onDecoded, () => {});
        started = true;
      } catch {
        try {
          await html5QrCode.start({ facingMode: 'user' }, config, onDecoded, () => {});
          started = true;
        } catch {
          started = false;
        }
      }

      if (started) {
        setCameraActive(true);
      } else {
        setCameraError('Không thể mở camera trên thiết bị này. Bạn có thể chọn ảnh mã QR/vạch hoặc nhập tên phòng bên dưới.');
      }
    } catch {
      setCameraError('Trình duyệt chưa cấp quyền camera. Hãy cấp quyền camera, tải ảnh mã hoặc nhập nhanh tên phòng.');
    }
  };

  // Camera lifecycle when entering/leaving scan mode
  useEffect(() => {
    if (viewMode !== 'scan') {
      void stopCamera();
      return;
    }

    const timer = setTimeout(() => {
      void startCamera();
    }, 150);

    return () => {
      clearTimeout(timer);
      void stopCamera();
    };
  }, [viewMode]);

  // USB / Bluetooth HID barcode scanner listener when in scan mode
  useEffect(() => {
    if (viewMode !== 'scan') return;

    let buffer = '';
    let lastKeyAt = Date.now();

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const now = Date.now();
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && now - lastKeyAt > 80) {
        buffer = '';
        return;
      }
      if (e.key === 'Enter') {
        if (buffer.trim().length >= 2) {
          e.preventDefault();
          const code = buffer.trim();
          buffer = '';
          playScanBeep();
          void stopCamera();
          void resolveCodeAndStartChat(code);
        }
        buffer = '';
        return;
      }
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'Escape'].includes(e.key)) return;
      if (now - lastKeyAt > 100) buffer = '';
      lastKeyAt = now;
      if (e.key.length === 1) buffer += e.key;
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode]);

  // Initialize chat directly if opened via URL (?reportRoom=...&hall=... or ?scan=...)
  useEffect(() => {
    if (initialCode.trim()) {
      void resolveCodeAndStartChat(initialCode.trim());
    } else if (initialRoom.trim()) {
      void loadRoomAndStartChat(initialRoom.trim(), initialHall.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll live status of submitted incidents so technician Telegram/Web actions appear right inside chat
  useEffect(() => {
    const activeTickets = trackedIncidents.filter(t => t.lastStatus !== 'resolved');
    if (activeTickets.length === 0) return;

    const pollStatuses = async () => {
      for (const ticket of activeTickets) {
        try {
          const res = await fetch(`/api/public/incident-status/${encodeURIComponent(ticket.id)}`);
          if (!res.ok) continue;
          const data = await res.json();
          const inc = data?.incident;
          if (!inc) continue;

          const nextStatus = inc.status || 'open';
          const nextAcceptedBy = inc.acceptedBy || '';

          if (
            nextStatus === 'in_progress' &&
            (ticket.lastStatus !== 'in_progress' || (nextAcceptedBy && nextAcceptedBy !== ticket.lastAcceptedBy))
          ) {
            setTrackedIncidents(prev =>
              prev.map(item =>
                item.id === ticket.id
                  ? { ...item, lastStatus: 'in_progress', lastAcceptedBy: nextAcceptedBy }
                  : item
              )
            );
            appendMessage({
              sender: 'bot',
              kind: 'status_accepted',
              text: `${nextAcceptedBy || 'Kỹ thuật viên DUE'} đã tiếp nhận xử lý sự cố ${ticket.deviceName} và đang kiểm tra sửa chữa.`,
              meta: {
                incidentId: ticket.id,
                deviceName: ticket.deviceName,
                technicianName: nextAcceptedBy || 'Kỹ thuật viên DUE'
              }
            });
          } else if (nextStatus === 'resolved' && ticket.lastStatus !== 'resolved') {
            setTrackedIncidents(prev =>
              prev.map(item =>
                item.id === ticket.id
                  ? { ...item, lastStatus: 'resolved', lastAcceptedBy: nextAcceptedBy }
                  : item
              )
            );
            appendMessage({
              sender: 'bot',
              kind: 'status_resolved',
              text: `Sự cố ${ticket.deviceName} đã được khắc phục hoàn tất.`,
              meta: {
                incidentId: ticket.id,
                deviceName: ticket.deviceName,
                technicianName: inc.responderName || inc.acceptedBy || 'Kỹ thuật viên DUE',
                resolutionNotes: inc.resolutionNotes || 'Thiết bị đã hoạt động bình thường trở lại.'
              }
            });
          }
        } catch {
          // Transient polling error — retry next cycle
        }
      }
    };

    const interval = setInterval(() => {
      void pollStatuses();
    }, 5000);

    return () => clearInterval(interval);
  }, [trackedIncidents]);

  function startConversationForContext(params: {
    room: string;
    lectureHall: string;
    faculty: string;
    devices: RoomDeviceItem[];
    matchedDevice?: RoomDeviceItem | null;
  }) {
    const cleanRoom = formatRoomDisplay(params.room);
    setResolvedRoom(cleanRoom);
    setResolvedHall(params.lectureHall);
    setResolvedFaculty(params.faculty || params.lectureHall || 'Phòng Cơ sở vật chất');
    setRoomDevices(params.devices);
    setSeverity('medium');
    setComposerText('');
    setViewMode('chat');

    const locationStr = formatRoomLocation(cleanRoom, params.lectureHall);

    if (params.matchedDevice) {
      const dev = params.matchedDevice;
      setSelectedDevice({
        id: dev.id,
        name: dev.name,
        serialNumber: dev.serialNumber || 'N/A',
        category: dev.category || ''
      });
      setChatStep('describe_fault');
      setMessages([
        {
          id: `welcome-${Date.now()}`,
          sender: 'bot',
          time: nowTimeLabel(),
          text: `Đã nhận diện ${dev.name}${dev.category ? ` (${dev.category})` : ''}${dev.serialNumber && dev.serialNumber !== 'N/A' ? ` · SN: ${dev.serialNumber}` : ''} tại ${locationStr}. Vui lòng chọn lỗi bên dưới hoặc nhắn chi tiết sự cố.`
        }
      ]);
      setTimeout(() => composerInputRef.current?.focus(), 120);
      return;
    }

    setSelectedDevice(null);
    setChatStep('pick_device');
    const deviceHint =
      params.devices.length > 0
        ? `Phòng có ${params.devices.length} thiết bị đã đăng ký.`
        : 'Bạn có thể chọn nhanh hạng mục bên dưới hoặc nhắn trực tiếp lỗi đang gặp.';

    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: 'bot',
        time: nowTimeLabel(),
        text: `Đã nhận diện ${locationStr}. ${deviceHint} Bạn cần báo hỏng thiết bị nào?`
      }
    ]);
  }

  async function loadRoomAndStartChat(roomName: string, hallName: string) {
    setIsResolving(true);
    setViewMode('chat');
    try {
      const params = new URLSearchParams({ room: roomName });
      if (hallName) params.set('hall', hallName);
      const res = await fetch(`/api/public/room-devices?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        startConversationForContext({
          room: data.room || roomName,
          lectureHall: data.lectureHall || hallName,
          faculty: data.faculty || hallName || 'Phòng Cơ sở vật chất',
          devices: Array.isArray(data.devices) ? data.devices : []
        });
      } else {
        startConversationForContext({
          room: roomName,
          lectureHall: hallName,
          faculty: hallName || 'Phòng Cơ sở vật chất',
          devices: []
        });
      }
    } catch {
      startConversationForContext({
        room: roomName,
        lectureHall: hallName,
        faculty: hallName || 'Phòng Cơ sở vật chất',
        devices: []
      });
    } finally {
      setIsResolving(false);
    }
  }

  async function resolveCodeAndStartChat(rawCode: string) {
    const cleaned = rawCode.trim();
    if (!cleaned) return;
    setIsResolving(true);
    setViewMode('chat');

    try {
      const res = await fetch(`/api/public/resolve-scan?code=${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        startConversationForContext({
          room: data.room || cleaned,
          lectureHall: data.lectureHall || '',
          faculty: data.faculty || data.lectureHall || 'Phòng Cơ sở vật chất',
          devices: Array.isArray(data.devices) ? data.devices : [],
          matchedDevice: data.matchedDevice || null
        });
        // Keep URL shareable cleanly if room is known
        if (typeof window !== 'undefined' && data.room) {
          const urlParams = new URLSearchParams();
          urlParams.set('reportRoom', data.room);
          if (data.lectureHall) urlParams.set('hall', data.lectureHall);
          window.history.replaceState({}, '', `${window.location.pathname}?${urlParams.toString()}`);
        }
      } else {
        startConversationForContext({
          room: cleaned,
          lectureHall: '',
          faculty: 'Phòng Cơ sở vật chất',
          devices: []
        });
      }
    } catch {
      startConversationForContext({
        room: cleaned,
        lectureHall: '',
        faculty: 'Phòng Cơ sở vật chất',
        devices: []
      });
    } finally {
      setIsResolving(false);
    }
  }

  const handleImageFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsScanningFile(true);
    setCameraError(null);
    try {
      await stopCamera();
      const tempId = `${scannerElemId}-file`;
      const html5QrCode = new Html5Qrcode(tempId, {
        formatsToSupport: SUPPORTED_BARCODE_FORMATS,
        verbose: false
      });
      const result = await html5QrCode.scanFileV2(file, false);
      html5QrCode.clear();
      if (result?.decodedText) {
        playScanBeep();
        await resolveCodeAndStartChat(result.decodedText);
      } else {
        setCameraError('Không tìm thấy mã QR hoặc mã vạch trong ảnh. Hãy thử chụp rõ nét hơn.');
      }
    } catch {
      setCameraError('Không đọc được mã trong ảnh vừa chọn. Bạn có thể chụp lại hoặc nhập trực tiếp tên phòng.');
    } finally {
      setIsScanningFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleManualRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    const val = manualCode.trim();
    setManualCode('');
    void stopCamera();
    void resolveCodeAndStartChat(val);
  };

  const handlePickDevice = (device: {
    id: string;
    name: string;
    serialNumber: string;
    category?: string;
  }) => {
    setSelectedDevice(device);
    setChatStep('describe_fault');
    const typeLabel =
      device.category && device.category.toLowerCase() !== device.name.toLowerCase()
        ? `${device.name} · Loại: ${device.category}`
        : device.name;
    appendMessage({
      sender: 'user',
      text:
        device.serialNumber && device.serialNumber !== 'N/A'
          ? `${typeLabel} (SN: ${device.serialNumber})`
          : typeLabel
    });
    appendMessage({
      sender: 'bot',
      text: `Đã chọn ${typeLabel}. Vui lòng chọn lỗi thường gặp bên dưới hoặc nhập chi tiết tình trạng hư hỏng.`
    });
    setTimeout(() => composerInputRef.current?.focus(), 80);
  };

  const submitIncidentReport = async (
    targetDevice: { id: string; name: string; serialNumber: string; category?: string },
    descriptionText: string,
    chosenSeverity: SeverityLevel
  ) => {
    const cleanDesc = descriptionText.trim();
    if (!cleanDesc || isSubmitting) return;

    const finalReporter = reporterName.trim();
    if (!finalReporter) {
      setReporterError('Vui lòng nhập họ tên người báo cáo trước khi gửi.');
      reporterInputRef.current?.focus();
      return;
    }
    setReporterError(null);

    try {
      localStorage.setItem(REPORTER_STORAGE_KEY, finalReporter);
    } catch {
      // Ignore storage errors
    }

    appendMessage({
      sender: 'user',
      text: `${cleanDesc}${chosenSeverity !== 'medium' ? ` (${severityLabelText(chosenSeverity)})` : ''}`
    });

    setComposerText('');
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/public/room-incident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          deviceId: targetDevice.id,
          deviceName: targetDevice.name,
          deviceSn: targetDevice.serialNumber || 'N/A',
          reporterName: finalReporter,
          severity: chosenSeverity,
          description: cleanDesc
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể gửi báo cáo sự cố.');
      }

      const locationStr = formatRoomLocation(resolvedRoom, resolvedHall);
      const incidentId = data.incidentId || `QR-${Date.now().toString().slice(-6)}`;

      appendMessage({
        sender: 'bot',
        kind: 'ticket_created',
        text: data.telegramSent
          ? `Đã tiếp nhận và gửi ngay tới tổ Kỹ thuật CSVC qua @${TELEGRAM_BOT_USERNAME}. Bạn có thể giữ màn hình này để nhận thông báo khi kỹ thuật viên tiếp nhận.`
          : 'Đã ghi nhận báo cáo vào hệ thống Quản lý Thiết bị DUE.',
        meta: {
          incidentId,
          deviceName: targetDevice.name,
          deviceSn: targetDevice.serialNumber,
          location: locationStr,
          severityLabel: severityLabelText(chosenSeverity),
          telegramSent: Boolean(data.telegramSent),
          telegramError: data.telegramError
        }
      });

      setTrackedIncidents(prev => [
        ...prev,
        {
          id: incidentId,
          deviceName: targetDevice.name,
          lastStatus: 'open',
          lastAcceptedBy: ''
        }
      ]);
      setChatStep('submitted');
    } catch (err: any) {
      appendMessage({
        sender: 'bot',
        kind: 'error',
        text: err?.message || 'Gửi báo cáo chưa thành công. Vui lòng thử gửi lại.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendComposer = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = composerText.trim();
    if (!text || isSubmitting) return;

    if (!reporterName.trim()) {
      setReporterError('Vui lòng nhập họ tên người báo cáo trước khi gửi.');
      reporterInputRef.current?.focus();
      return;
    }

    if (chatStep === 'describe_fault' && selectedDevice) {
      await submitIncidentReport(selectedDevice, text, severity);
      return;
    }

    // Direct 1-message report shortcut (from pick_device or after a previous ticket)
    const inferred = inferDeviceFromFreeText(text, roomDevices);
    setSelectedDevice(inferred);
    await submitIncidentReport(inferred, text, severity);
  };

  const handleReportAnotherInSameRoom = () => {
    setSelectedDevice(null);
    setSeverity('medium');
    setChatStep('pick_device');
    appendMessage({
      sender: 'bot',
      text: `Bạn muốn báo hỏng thêm thiết bị nào tại ${formatRoomLocation(resolvedRoom, resolvedHall)}?`
    });
  };

  const telegramDeepLink = resolvedRoom
    ? buildRoomTelegramLink(resolvedRoom, resolvedHall, TELEGRAM_BOT_USERNAME)
    : `https://t.me/${TELEGRAM_BOT_USERNAME}`;

  const filteredRoomSuggestions = manualCode.trim()
    ? availableRooms
        .filter(
          r =>
            r.room.toLowerCase().includes(manualCode.toLowerCase()) ||
            r.lectureHall.toLowerCase().includes(manualCode.toLowerCase())
        )
        .slice(0, 6)
    : availableRooms.slice(0, 6);

  return (
    <div className="min-h-[100dvh] bg-slate-100 flex flex-col items-center">
      {/* Centered Single-Elevation Mobile-First App Shell */}
      <div className="w-full max-w-2xl h-[100dvh] bg-white sm:border-x border-slate-200 flex flex-col overflow-hidden">
        {/* Clean Minimal Header */}
        <header className="shrink-0 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0 p-1">
              <DUELogo size="sm" className="w-7 h-8" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate leading-tight">
                {viewMode === 'chat' && resolvedRoom ? resolvedRoom : 'Báo hỏng thiết bị nhanh'}
              </h1>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {viewMode === 'chat' && resolvedRoom
                  ? [
                      resolvedHall || resolvedFaculty,
                      roomDevices.length > 0 ? `${roomDevices.length} thiết bị` : 'Không cần đăng nhập'
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Quét mã vạch / QR dán tại phòng · Không cần đăng nhập'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {viewMode === 'chat' && (
              <button
                type="button"
                onClick={() => setViewMode('scan')}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                title="Quét mã phòng hoặc thiết bị khác"
              >
                <ScanLine className="h-4 w-4 text-[#0F4C81]" />
                <span className="hidden sm:inline">Quét mã khác</span>
              </button>
            )}

            <a
              href={telegramDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
              title={`Mở Telegram @${TELEGRAM_BOT_USERNAME}`}
            >
              <Send className="h-3.5 w-3.5 text-sky-600" />
              <span className="hidden sm:inline">Telegram</span>
            </a>
          </div>
        </header>

        {/* MODE 1: CAMERA BARCODE / QR SCANNER */}
        {viewMode === 'scan' ? (
          <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
            <style>{`
              #${scannerElemId} video {
                object-fit: cover !important;
                width: 100% !important;
                height: 100% !important;
                border-radius: 0.75rem !important;
              }
              #${scannerElemId} canvas { display: none !important; }
              #${scannerElemId}__dashboard_section,
              #${scannerElemId}__header_message,
              #${scannerElemId}__status_span { display: none !important; }
            `}</style>

            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                Đưa camera vào mã vạch hoặc QR dán tại phòng
              </h2>
              <p className="text-sm text-slate-600">
                Hệ thống tự nhận diện tên phòng và giảng đường để mở khung chat báo hỏng ngay lập tức.
              </p>
            </div>

            {/* Camera Viewfinder */}
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 aspect-[4/3] sm:aspect-[16/10] flex items-center justify-center">
              <div id={scannerElemId} className="w-full h-full" />
              <div id={`${scannerElemId}-file`} className="hidden" />

              {!cameraActive && !cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-white gap-2 p-4 text-center">
                  <Loader2 className="h-7 w-7 animate-spin text-sky-400" />
                  <p className="text-sm font-medium">Đang bật camera quét mã...</p>
                </div>
              )}

              {cameraActive && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-4/5 max-w-[300px] h-40 border-2 border-white/80 rounded-xl relative">
                    <div className="absolute inset-x-2 top-1/2 h-0.5 bg-sky-400/90 shadow-[0_0_12px_#38bdf8]" />
                  </div>
                </div>
              )}
            </div>

            {/* Camera Error + Actions */}
            {cameraError && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-sm text-amber-900 flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-2 flex-1">
                  <p>{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 underline underline-offset-2"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Thử mở lại camera
                  </button>
                </div>
              </div>
            )}

            {/* Upload Barcode/QR Photo Fallback */}
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageFileScan}
                className="hidden"
                id="public-scan-file-input"
              />
              <label
                htmlFor="public-scan-file-input"
                className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition"
              >
                {isScanningFile ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81]" />
                    <span>Đang đọc ảnh...</span>
                  </>
                ) : (
                  <>
                    <FileImage className="h-4 w-4 text-[#0F4C81]" />
                    <span>Chọn ảnh chụp mã vạch / QR</span>
                  </>
                )}
              </label>

              {resolvedRoom && (
                <button
                  type="button"
                  onClick={() => setViewMode('chat')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition"
                >
                  Quay lại chat {resolvedRoom}
                </button>
              )}
            </div>

            {/* Manual Room / Barcode Entry */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                Hoặc nhập nhanh mã phòng / mã thiết bị
              </p>

              <form onSubmit={handleManualRoomSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={e => setManualCode(e.target.value)}
                  placeholder="Nhập tên phòng (VD: D105, A203) hoặc mã SN..."
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15"
                />
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0F4C81] hover:bg-[#0c3d68] disabled:opacity-40 text-white text-sm font-semibold transition shrink-0"
                >
                  Vào chat
                </button>
              </form>

              {filteredRoomSuggestions.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                  {filteredRoomSuggestions.map(r => (
                    <button
                      key={`${r.room}-${r.lectureHall}`}
                      type="button"
                      onClick={() => {
                        void stopCamera();
                        void loadRoomAndStartChat(r.room, r.lectureHall);
                      }}
                      className="min-h-[44px] text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-[#0F4C81] hover:bg-slate-50 transition"
                    >
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {formatRoomDisplay(r.room)}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {r.lectureHall || r.faculty || `${r.deviceCount} thiết bị`}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </main>
        ) : (
          /* MODE 2: INSTANT CHAT STREAM */
          <>
            <main className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4 bg-slate-50/70">
              {isResolving ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2.5">
                  <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
                  <p className="text-sm font-medium">Đang nhận diện thông tin phòng học...</p>
                </div>
              ) : (
                <>
                  {/* Chat Message History */}
                  {messages.map(msg => {
                    const isUser = msg.sender === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[88%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                            isUser
                              ? 'bg-[#0F4C81] text-white rounded-br-sm'
                              : msg.kind === 'error'
                              ? 'bg-rose-50 text-rose-900 border border-rose-200 rounded-bl-sm'
                              : msg.kind === 'status_resolved'
                              ? 'bg-emerald-50 text-emerald-950 border border-emerald-200 rounded-bl-sm'
                              : msg.kind === 'status_accepted'
                              ? 'bg-sky-50 text-slate-900 border border-sky-200 rounded-bl-sm'
                              : 'bg-white text-slate-800 border border-slate-200 rounded-bl-sm'
                          }`}
                        >
                          {msg.kind === 'ticket_created' && msg.meta && (
                            <div className="space-y-2.5">
                              <div className="flex items-center gap-2 font-semibold text-emerald-700">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                <span>Đã gửi báo hỏng thành công</span>
                              </div>
                              <p className="text-slate-700">{msg.text}</p>
                              <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                                <div>
                                  <span className="text-slate-400">Thiết bị:</span>{' '}
                                  <strong className="text-slate-900">{msg.meta.deviceName}</strong>
                                  {msg.meta.deviceSn && msg.meta.deviceSn !== 'N/A' && (
                                    <span className="font-mono text-slate-500"> · {msg.meta.deviceSn}</span>
                                  )}
                                </div>
                                <div>
                                  <span className="text-slate-400">Vị trí:</span>{' '}
                                  <span className="text-slate-800">{msg.meta.location}</span>
                                </div>
                                <div>
                                  <span className="text-slate-400">Mức độ:</span>{' '}
                                  <span className="text-slate-800">{msg.meta.severityLabel}</span>
                                  <span className="text-slate-400"> · Mã phiếu: </span>
                                  <span className="font-mono text-slate-700">{msg.meta.incidentId?.slice(0, 10)}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          {msg.kind === 'status_accepted' && msg.meta && (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800">
                                <Wrench className="h-3.5 w-3.5" />
                                <span>Cập nhật từ tổ Kỹ thuật</span>
                              </div>
                              <p>{msg.text}</p>
                            </div>
                          )}

                          {msg.kind === 'status_resolved' && msg.meta && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Đã khắc phục xong</span>
                              </div>
                              <p>{msg.text}</p>
                              {msg.meta.resolutionNotes && (
                                <p className="text-xs text-emerald-900 pt-1 border-t border-emerald-200/70">
                                  Kết quả: {msg.meta.resolutionNotes}
                                </p>
                              )}
                            </div>
                          )}

                          {(!msg.kind || msg.kind === 'normal' || msg.kind === 'error') && (
                            <p>{msg.text}</p>
                          )}
                        </div>

                        <span className="text-[11px] text-slate-400 mt-1 px-1">{msg.time}</span>
                      </div>
                    );
                  })}

                  {/* Step 1 Interactive Picker inside Chat: Pick a device or equipment category */}
                  {chatStep === 'pick_device' && !isSubmitting && (
                    <div className="space-y-3 pt-1">
                      {roomDevices.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold text-slate-500 px-1">
                            Thiết bị trong {resolvedRoom}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {roomDevices.map(dev => (
                              <button
                                key={dev.id}
                                type="button"
                                onClick={() =>
                                  handlePickDevice({
                                    id: dev.id,
                                    name: dev.name,
                                    serialNumber: dev.serialNumber || 'N/A',
                                    category: dev.category || ''
                                  })
                                }
                                className="min-h-[48px] text-left px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-[#0F4C81] hover:bg-sky-50/40 transition"
                              >
                                <div className="text-sm font-semibold text-slate-900 truncate">
                                  {dev.name}
                                </div>
                                <div className="text-xs text-slate-500 truncate mt-0.5">
                                  {[
                                    dev.category ? `Loại: ${dev.category}` : 'Thiết bị phòng học',
                                    dev.serialNumber && dev.serialNumber !== 'N/A' ? `SN: ${dev.serialNumber}` : ''
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-500 px-1">
                          {roomDevices.length > 0 ? 'Hoặc chọn nhanh loại thiết bị' : 'Chọn nhanh loại thiết bị gặp sự cố'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {STANDARD_ROOM_EQUIPMENT.map(item => (
                            <button
                              key={item}
                              type="button"
                              onClick={() =>
                                handlePickDevice({
                                  id: 'custom',
                                  name: item,
                                  serialNumber: 'N/A',
                                  category: item
                                })
                              }
                              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#0F4C81] hover:text-[#0F4C81] text-sm font-medium text-slate-800 transition"
                            >
                              {item}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 2 Interactive Picker inside Chat: Selected Device/Type Card + Severity + 1-Tap Quick Faults */}
                  {chatStep === 'describe_fault' && selectedDevice && !isSubmitting && (
                    <div className="space-y-3 pt-1">
                      {/* Dynamic Selected Equipment / Category Info Card */}
                      <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-slate-500">
                            Loại thiết bị đang chọn
                          </div>
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {selectedDevice.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {[
                              selectedDevice.category &&
                              selectedDevice.category.toLowerCase() !== selectedDevice.name.toLowerCase()
                                ? `Loại: ${selectedDevice.category}`
                                : 'Nhóm thiết bị phòng học',
                              selectedDevice.serialNumber && selectedDevice.serialNumber !== 'N/A'
                                ? `SN: ${selectedDevice.serialNumber}`
                                : ''
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDevice(null);
                            setChatStep('pick_device');
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition"
                        >
                          Đổi thiết bị
                        </button>
                      </div>

                      {/* Compact Severity Selector */}
                      <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                        <span className="text-xs font-medium text-slate-500 mr-1">Mức độ:</span>
                        {SEVERITY_OPTIONS.map(opt => {
                          const active = severity === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setSeverity(opt.value)}
                              className={`min-h-[36px] px-3 py-1 rounded-lg border text-xs font-semibold transition ${
                                active
                                  ? opt.activeClass
                                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* 1-Tap Fault Quick Replies */}
                      <div className="flex flex-wrap gap-2">
                        {QUICK_FAULTS.map(fault => (
                          <button
                            key={fault}
                            type="button"
                            onClick={() => void submitIncidentReport(selectedDevice, fault, severity)}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#0F4C81] hover:text-[#0F4C81] text-sm font-medium text-slate-800 text-left transition"
                          >
                            {fault}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Post-Submit Quick Follow-up Actions */}
                  {chatStep === 'submitted' && !isSubmitting && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleReportAnotherInSameRoom}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-slate-300 hover:border-[#0F4C81] text-sm font-semibold text-slate-800 inline-flex items-center gap-2 transition"
                      >
                        <RotateCcw className="h-4 w-4 text-[#0F4C81]" />
                        <span>Báo thêm thiết bị khác</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('scan')}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-slate-300 hover:border-[#0F4C81] text-sm font-semibold text-slate-800 inline-flex items-center gap-2 transition"
                      >
                        <Camera className="h-4 w-4 text-[#0F4C81]" />
                        <span>Quét mã phòng khác</span>
                      </button>
                      <a
                        href={telegramDeepLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-sky-700 inline-flex items-center gap-1.5 transition"
                      >
                        <span>Mở Telegram</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}

                  {/* Sending indicator */}
                  {isSubmitting && (
                    <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                      <Loader2 className="h-4 w-4 animate-spin text-[#0F4C81]" />
                      <span>Đang gửi báo cáo tới bộ phận kỹ thuật...</span>
                    </div>
                  )}

                  <div ref={chatEndRef} />
                </>
              )}
            </main>

            {/* Bottom Chat Composer Bar */}
            <footer className="shrink-0 bg-white border-t border-slate-200 px-3 py-2.5 sm:px-4 space-y-2">
              {/* Required Reporter Name Field — Blank by Default */}
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <UserIcon className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={reporterInputRef}
                      type="text"
                      value={reporterName}
                      onChange={e => {
                        setReporterName(e.target.value);
                        if (reporterError && e.target.value.trim()) {
                          setReporterError(null);
                        }
                      }}
                      placeholder="Tên người báo cáo * (VD: Nguyễn Văn A - Giảng viên)"
                      className={`w-full min-h-[40px] rounded-xl border pl-8 pr-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition ${
                        reporterError
                          ? 'border-rose-500 bg-rose-50/40 ring-2 ring-rose-500/20'
                          : 'border-slate-300 bg-slate-50 focus:bg-white focus:border-[#0F4C81] focus:ring-2 focus:ring-[#0F4C81]/15'
                      }`}
                    />
                  </div>
                </div>
                {reporterError && (
                  <p className="text-xs font-medium text-rose-600 px-1 flex items-center gap-1">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{reporterError}</span>
                  </p>
                )}
              </div>

              {/* Message Input */}
              <form onSubmit={handleSendComposer} className="flex items-center gap-2">
                <input
                  ref={composerInputRef}
                  type="text"
                  value={composerText}
                  onChange={e => setComposerText(e.target.value)}
                  disabled={isSubmitting || isResolving}
                  placeholder={
                    chatStep === 'describe_fault' && selectedDevice
                      ? `Nhập tình trạng lỗi của ${selectedDevice.name}...`
                      : 'Nhắn trực tiếp sự cố (VD: Máy chiếu không lên hình)...'
                  }
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 transition"
                />
                <button
                  type="submit"
                  disabled={!composerText.trim() || isSubmitting || isResolving}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0F4C81] hover:bg-[#0c3d68] disabled:opacity-40 text-white flex items-center justify-center transition shrink-0"
                  title="Gửi báo hỏng"
                >
                  {isSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ArrowUp className="h-5 w-5" />
                  )}
                </button>
              </form>
            </footer>
          </>
        )}
      </div>
    </div>
  );
};
