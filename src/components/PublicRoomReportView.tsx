import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { DUELogo } from './DUELogo';
import {
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_BOT_DISPLAY_NAME,
  RoomLocationKind,
  STANDARD_ROOM_EQUIPMENT,
  STANDARD_DEPARTMENT_EQUIPMENT,
  detectRoomLocationKind,
  getFaultConditionsForDevice,
  buildRoomTelegramLink,
  formatRoomDisplay,
  formatRoomLocation
} from '../lib/telegramRoomQr';
import { FACULTIES, LECTURE_HALLS } from '../data/mockData';
import { FunctionalUnit } from '../types';
import {
  DEFAULT_DEPARTMENT_ZONES,
  getDefaultZoneForUnitType
} from '../utils/roomQrUtils';
import { inferUnitType, normalizeUnitCompareKey } from '../utils/unitUtils';
import {
  Camera,
  Send,
  ScanLine,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileImage,
  RefreshCw,
  User as UserIcon,
  Wrench,
  RotateCcw,
  ExternalLink,
  MapPin,
  Check,
  Building2,
  GraduationCap,
  LogIn
} from 'lucide-react';

interface PublicRoomReportViewProps {
  room?: string;
  lectureHall?: string;
  faculty?: string;
  roomType?: RoomLocationKind;
  initialCode?: string;
  units?: FunctionalUnit[];
  onExitToApp?: () => void;
}

interface RoomDeviceItem {
  id: string;
  name: string;
  serialNumber: string;
  category?: string;
  specs?: string;
  assignedUser?: string;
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

interface PublicUnitSummary {
  id: string;
  code?: string;
  name: string;
  type?: string;
  location?: string;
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
    faultCondition?: string;
    faultNotes?: string;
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

const SEVERITY_OPTIONS: Array<{ value: SeverityLevel; label: string; activeClass: string }> = [
  { value: 'low', label: 'Thấp', activeClass: 'bg-slate-800 text-white border-slate-800' },
  { value: 'medium', label: 'Trung bình', activeClass: 'bg-amber-600 text-white border-amber-600' },
  { value: 'high', label: 'Cao', activeClass: 'bg-orange-600 text-white border-orange-600' },
  { value: 'urgent', label: 'Khẩn cấp', activeClass: 'bg-rose-600 text-white border-rose-600' }
];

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

function readRoomTypeFromUrl(): RoomLocationKind | undefined {
  if (typeof window === 'undefined') return undefined;
  const params = new URLSearchParams(window.location.search);
  const t = (params.get('type') || params.get('roomType') || '').trim().toLowerCase();
  if (t === 'dept' || t === 'department' || t === 'phongban') return 'department';
  if (t === 'classroom' || t === 'room' || t === 'phonghoc') return 'classroom';
  return undefined;
}

function readFacultyFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('faculty') || params.get('unit') || '').trim();
}

export const PublicRoomReportView: React.FC<PublicRoomReportViewProps> = ({
  room: initialRoom = '',
  lectureHall: initialHall = '',
  faculty: initialFacultyProp = '',
  roomType: initialRoomType,
  initialCode = '',
  units: initialUnits = [],
  onExitToApp
}) => {
  const initialFaculty = initialFacultyProp.trim() || readFacultyFromUrl();
  const hasInitialContext = Boolean(initialRoom.trim() || initialCode.trim());

  // Mode: 'scan' (location picker / barcode scanner) vs 'chat' (active instant room report)
  const [viewMode, setViewMode] = useState<'scan' | 'chat'>(hasInitialContext ? 'chat' : 'scan');
  // Entry sub-tab when selecting location: default to 'select' so PC users don't hit webcam errors
  const [entryTab, setEntryTab] = useState<'select' | 'scan'>('select');

  // Direct Desktop Location Picker State (Giảng đường vs Phòng ban)
  const [pickerMode, setPickerMode] = useState<RoomLocationKind>('classroom');
  const [pickerHall, setPickerHall] = useState<string>(LECTURE_HALLS[2] || 'Giảng đường D');
  const [pickerClassRoom, setPickerClassRoom] = useState<string>('');
  const [pickerClassFaculty, setPickerClassFaculty] = useState<string>('Phòng Cơ sở vật chất');
  const [pickerDeptUnit, setPickerDeptUnit] = useState<string>('');
  const [pickerDeptZone, setPickerDeptZone] = useState<string>(DEFAULT_DEPARTMENT_ZONES[0] || 'Nhà Điều hành');
  const [pickerDeptRoom, setPickerDeptRoom] = useState<string>('');

  // Resolved Room & Devices Context
  const [resolvedRoom, setResolvedRoom] = useState<string>(
    initialRoom.trim() ? formatRoomDisplay(initialRoom) : ''
  );
  const [resolvedHall, setResolvedHall] = useState<string>(initialHall.trim());
  const [resolvedFaculty, setResolvedFaculty] = useState<string>(
    initialFaculty || initialHall.trim() || 'Phòng Cơ sở vật chất'
  );
  const [locationKind, setLocationKind] = useState<RoomLocationKind>(() =>
    detectRoomLocationKind({
      room: initialRoom,
      lectureHall: initialHall,
      faculty: initialFaculty,
      roomType: initialRoomType || readRoomTypeFromUrl()
    })
  );
  const [roomDevices, setRoomDevices] = useState<RoomDeviceItem[]>([]);
  const [isResolving, setIsResolving] = useState<boolean>(hasInitialContext);

  // Scanner & catalog state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [availableRooms, setAvailableRooms] = useState<RoomSummary[]>([]);
  const [publicUnits, setPublicUnits] = useState<PublicUnitSummary[]>(() =>
    initialUnits
      .filter(u => u.isActive)
      .map(u => ({
        id: u.id,
        code: u.code,
        name: u.name,
        type: u.type,
        location: u.location || ''
      }))
  );
  const [isScanningFile, setIsScanningFile] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanLockRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerElemId = 'public-quick-chat-scanner';

  // Quick Report Form State
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [showReportForm, setShowReportForm] = useState(true);
  const [selectedDevice, setSelectedDevice] = useState<{
    id: string;
    name: string;
    serialNumber: string;
    category?: string;
    assignedUser?: string;
  } | null>(null);
  const [isCustomDeviceMode, setIsCustomDeviceMode] = useState(false);
  const [customDeviceName, setCustomDeviceName] = useState('');
  const [selectedCondition, setSelectedCondition] = useState<string>('');
  const [severity, setSeverity] = useState<SeverityLevel>('medium');
  const [descriptionNotes, setDescriptionNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Reporter Name — starts blank by default so the reporter enters their own name
  const [reporterName, setReporterName] = useState<string>('');

  // Tracked incidents for real-time technician status updates
  const [trackedIncidents, setTrackedIncidents] = useState<TrackedIncident[]>([]);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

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

  // Auto-scroll to latest confirmation/status message
  useEffect(() => {
    if (messages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSubmitting]);

  // Load room & unit suggestions when in entry/scan mode (for direct desktop selection without camera)
  useEffect(() => {
    if (viewMode !== 'scan' || (availableRooms.length > 0 && publicUnits.length > 0)) return;
    fetch('/api/public/rooms')
      .then(r => r.json())
      .then(data => {
        if (data?.success) {
          if (Array.isArray(data.rooms)) {
            setAvailableRooms(data.rooms);
          }
          if (Array.isArray(data.units) && data.units.length > 0) {
            setPublicUnits(data.units);
          }
        }
      })
      .catch(() => {});
  }, [viewMode, availableRooms.length, publicUnits.length]);

  const effectiveUnitList: PublicUnitSummary[] =
    publicUnits.length > 0
      ? publicUnits
      : FACULTIES.map((name, idx) => ({
          id: `fallback-${idx}`,
          name,
          type: inferUnitType(name),
          location: ''
        }));

  useEffect(() => {
    if (!pickerDeptUnit && effectiveUnitList.length > 0) {
      const first = effectiveUnitList[0];
      setPickerDeptUnit(first.name);
      setPickerDeptZone(first.location || getDefaultZoneForUnitType(inferUnitType(first.name)));
    }
  }, [effectiveUnitList, pickerDeptUnit]);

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

  // Camera lifecycle: only start webcam when user explicitly opens Camera Scan tab
  useEffect(() => {
    if (viewMode !== 'scan' || entryTab !== 'scan') {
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
  }, [viewMode, entryTab]);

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

  // Initialize chat directly if opened via URL (?reportRoom=...&hall=...&faculty=...&type=dept or ?scan=...)
  useEffect(() => {
    if (initialCode.trim()) {
      void resolveCodeAndStartChat(initialCode.trim());
    } else if (initialRoom.trim()) {
      void loadRoomAndStartChat(
        initialRoom.trim(),
        initialHall.trim(),
        initialRoomType || readRoomTypeFromUrl(),
        initialFaculty
      );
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
    roomType?: RoomLocationKind;
    devices: RoomDeviceItem[];
    matchedDevice?: RoomDeviceItem | null;
  }) {
    const cleanRoom = formatRoomDisplay(params.room);
    const kind = detectRoomLocationKind({
      room: params.room,
      lectureHall: params.lectureHall,
      faculty: params.faculty,
      roomType: params.roomType
    });
    setResolvedRoom(cleanRoom);
    setResolvedHall(params.lectureHall);
    setResolvedFaculty(params.faculty || params.lectureHall || 'Phòng Cơ sở vật chất');
    setLocationKind(kind);
    setRoomDevices(params.devices);
    setSeverity('medium');
    setSelectedCondition('');
    setDescriptionNotes('');
    setReporterName('');
    setIsCustomDeviceMode(false);
    setCustomDeviceName('');
    setShowReportForm(true);
    setMessages([]);
    setViewMode('chat');

    if (params.matchedDevice) {
      const dev = params.matchedDevice;
      setSelectedDevice({
        id: dev.id,
        name: dev.name,
        serialNumber: dev.serialNumber || 'N/A',
        category: dev.category || '',
        assignedUser: dev.assignedUser || ''
      });
    } else {
      setSelectedDevice(null);
    }
  }

  async function loadRoomAndStartChat(
    roomName: string,
    hallName: string,
    roomTypeOverride?: RoomLocationKind,
    facultyOverride?: string
  ) {
    setIsResolving(true);
    setViewMode('chat');
    const cleanFacultyOverride = (facultyOverride || '').trim();
    try {
      const params = new URLSearchParams({ room: roomName });
      if (hallName) params.set('hall', hallName);
      if (cleanFacultyOverride) params.set('faculty', cleanFacultyOverride);
      if (roomTypeOverride) params.set('type', roomTypeOverride === 'department' ? 'dept' : 'classroom');
      const res = await fetch(`/api/public/room-devices?${params.toString()}`);
      const data = await res.json();
      if (res.ok && data.success) {
        startConversationForContext({
          room: data.room || roomName,
          lectureHall: data.lectureHall || hallName,
          faculty: cleanFacultyOverride || data.faculty || hallName || 'Phòng Cơ sở vật chất',
          roomType: roomTypeOverride || data.roomType,
          devices: Array.isArray(data.devices) ? data.devices : []
        });
      } else {
        startConversationForContext({
          room: roomName,
          lectureHall: hallName,
          faculty: cleanFacultyOverride || hallName || 'Phòng Cơ sở vật chất',
          roomType: roomTypeOverride,
          devices: []
        });
      }
    } catch {
      startConversationForContext({
        room: roomName,
        lectureHall: hallName,
        faculty: cleanFacultyOverride || hallName || 'Phòng Cơ sở vật chất',
        roomType: roomTypeOverride,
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
        const resolvedKind = detectRoomLocationKind({
          room: data.room || cleaned,
          lectureHall: data.lectureHall || '',
          faculty: data.faculty || '',
          roomType: data.roomType
        });
        const finalFaculty = data.faculty || data.lectureHall || 'Phòng Cơ sở vật chất';
        startConversationForContext({
          room: data.room || cleaned,
          lectureHall: data.lectureHall || '',
          faculty: finalFaculty,
          roomType: resolvedKind,
          devices: Array.isArray(data.devices) ? data.devices : [],
          matchedDevice: data.matchedDevice || null
        });
        // Keep URL shareable cleanly with all 3 location fields
        if (typeof window !== 'undefined' && data.room) {
          const urlParams = new URLSearchParams();
          urlParams.set('reportRoom', data.room);
          if (data.lectureHall) urlParams.set('hall', data.lectureHall);
          if (finalFaculty) urlParams.set('faculty', finalFaculty);
          urlParams.set('type', resolvedKind === 'department' ? 'dept' : 'classroom');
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

  const handleDesktopPickerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void stopCamera();
    if (pickerMode === 'classroom') {
      const cleanRoom = pickerClassRoom.trim();
      if (!cleanRoom) return;
      const cleanHall = pickerHall.trim() || LECTURE_HALLS[0] || 'Giảng đường A';
      const cleanFaculty = pickerClassFaculty.trim() || 'Phòng Cơ sở vật chất';
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams();
        urlParams.set('reportRoom', cleanRoom);
        urlParams.set('hall', cleanHall);
        urlParams.set('faculty', cleanFaculty);
        urlParams.set('type', 'classroom');
        window.history.replaceState({}, '', `${window.location.pathname}?${urlParams.toString()}`);
      }
      void loadRoomAndStartChat(cleanRoom, cleanHall, 'classroom', cleanFaculty);
      return;
    }

    const cleanUnit = pickerDeptUnit.trim();
    if (!cleanUnit) return;
    const cleanZone = pickerDeptZone.trim() || 'Nhà Điều hành';
    const cleanRoom = pickerDeptRoom.trim() || cleanUnit;
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams();
      urlParams.set('reportRoom', cleanRoom);
      urlParams.set('hall', cleanZone);
      urlParams.set('faculty', cleanUnit);
      urlParams.set('type', 'dept');
      window.history.replaceState({}, '', `${window.location.pathname}?${urlParams.toString()}`);
    }
    void loadRoomAndStartChat(cleanRoom, cleanZone, 'department', cleanUnit);
  };

  const handleSubmitQuickReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDevice || isSubmitting) return;

    const cleanCondition = selectedCondition.trim();
    const cleanNotes = descriptionNotes.trim();
    if (!cleanCondition && !cleanNotes) return;

    const finalReporter =
      reporterName.trim() ||
      (locationKind === 'department' ? 'Cán bộ Phòng ban / Đơn vị' : 'Cán Bộ Khoa / Giảng Đường');

    const combinedDescription =
      cleanCondition && cleanNotes
        ? `${cleanCondition} — ${cleanNotes}`
        : cleanCondition || cleanNotes;

    setIsSubmitting(true);

    try {
      const res = await fetch('/api/public/room-incident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: resolvedRoom,
          lectureHall: resolvedHall,
          faculty: resolvedFaculty,
          roomType: locationKind,
          assignedUser: selectedDevice.assignedUser || '',
          deviceId: selectedDevice.id,
          deviceName: selectedDevice.name,
          deviceSn: selectedDevice.serialNumber || 'N/A',
          reporterName: finalReporter,
          severity,
          faultCondition: cleanCondition,
          faultNotes: cleanNotes,
          description: combinedDescription
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Không thể gửi báo cáo sự cố.');
      }

      const locationStr = formatRoomLocation(resolvedRoom, resolvedHall, resolvedFaculty);
      const incidentId = data.incidentId || `QR-${Date.now().toString().slice(-6)}`;

      appendMessage({
        sender: 'bot',
        kind: 'ticket_created',
        text: data.telegramSent
          ? `Đã tiếp nhận và gửi ngay tới tổ Kỹ thuật CSVC qua ${TELEGRAM_BOT_DISPLAY_NAME}. Bạn có thể giữ màn hình này để theo dõi khi kỹ thuật viên tiếp nhận.`
          : 'Đã ghi nhận báo cáo vào hệ thống Quản lý Thiết bị DUE.',
        meta: {
          incidentId,
          deviceName: selectedDevice.name,
          deviceSn: selectedDevice.serialNumber,
          location: locationStr,
          faultCondition: cleanCondition || undefined,
          faultNotes: cleanNotes || undefined,
          severityLabel: severityLabelText(severity),
          telegramSent: Boolean(data.telegramSent),
          telegramError: data.telegramError
        }
      });

      setTrackedIncidents(prev => [
        ...prev,
        {
          id: incidentId,
          deviceName: selectedDevice.name,
          lastStatus: 'open',
          lastAcceptedBy: ''
        }
      ]);
      setShowReportForm(false);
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

  const handleReportAnotherInSameRoom = () => {
    setSelectedDevice(null);
    setIsCustomDeviceMode(false);
    setCustomDeviceName('');
    setSelectedCondition('');
    setDescriptionNotes('');
    setReporterName('');
    setSeverity('medium');
    setShowReportForm(true);
  };

  const activeEquipmentPresets =
    locationKind === 'department' ? STANDARD_DEPARTMENT_EQUIPMENT : STANDARD_ROOM_EQUIPMENT;
  const activeFaultGroup = getFaultConditionsForDevice({
    deviceName: selectedDevice?.name,
    category: selectedDevice?.category,
    roomType: locationKind
  });
  const activeFaultPresets = activeFaultGroup.conditions;

  // Clear previously selected condition if it doesn't belong to the newly selected device type
  useEffect(() => {
    if (selectedCondition && !activeFaultPresets.includes(selectedCondition)) {
      setSelectedCondition('');
    }
  }, [activeFaultGroup.groupKey, selectedCondition, activeFaultPresets]);

  const handleSwitchLocationKind = (nextKind: RoomLocationKind) => {
    if (nextKind === locationKind) return;
    setLocationKind(nextKind);
    setSelectedCondition('');
    if (selectedDevice?.id === 'custom' && !isCustomDeviceMode) {
      setSelectedDevice(null);
    }
    if (typeof window !== 'undefined' && resolvedRoom) {
      const urlParams = new URLSearchParams(window.location.search);
      if (nextKind === 'department') {
        urlParams.set('type', 'dept');
      } else {
        urlParams.delete('type');
        urlParams.delete('roomType');
      }
      const qs = urlParams.toString();
      window.history.replaceState({}, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
    }
  };

  const telegramDeepLink = resolvedRoom
    ? buildRoomTelegramLink(resolvedRoom, resolvedHall, TELEGRAM_BOT_USERNAME, locationKind)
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
                onClick={() => {
                  setEntryTab('select');
                  setViewMode('scan');
                }}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                title="Đổi phòng hoặc quét mã khác"
              >
                <MapPin className="h-4 w-4 text-[#0F4C81]" />
                <span className="hidden sm:inline">Đổi vị trí</span>
              </button>
            )}

            <a
              href={telegramDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
              title={`Mở Telegram ${TELEGRAM_BOT_DISPLAY_NAME}`}
            >
              <Send className="h-3.5 w-3.5 text-sky-600" />
              <span className="hidden sm:inline">Telegram</span>
            </a>

            {onExitToApp && (
              <button
                type="button"
                onClick={onExitToApp}
                className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap shrink-0"
                title="Quay lại màn hình đăng nhập hệ thống"
              >
                <LogIn className="h-3.5 w-3.5 text-slate-500" />
                <span className="hidden sm:inline">Đăng nhập</span>
              </button>
            )}
          </div>
        </header>

        {/* MODE 1: DESKTOP DIRECT LOCATION PICKER & CAMERA BARCODE / QR SCANNER */}
        {viewMode === 'scan' ? (
          <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-5">
            {/* Clean 2-Tab Switcher: Select Location on PC vs Scan QR */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex w-full bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1">
                <button
                  type="button"
                  onClick={() => setEntryTab('select')}
                  className={`flex-1 min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap ${
                    entryTab === 'select'
                      ? 'bg-white text-[#0F4C81] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapPin className="h-4 w-4 shrink-0" />
                  <span>Chọn vị trí trực tiếp</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEntryTab('scan')}
                  className={`flex-1 min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap ${
                    entryTab === 'scan'
                      ? 'bg-white text-[#0F4C81] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="h-4 w-4 shrink-0" />
                  <span>Quét mã QR / Vạch</span>
                </button>
              </div>
            </div>

            {entryTab === 'select' ? (
              <div className="space-y-5">
                <div className="space-y-1">
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                    Chọn phòng học hoặc phòng ban cần báo hỏng
                  </h2>
                  <p className="text-sm text-slate-600">
                    Dùng trực tiếp trên máy tính mà không cần đăng nhập hay quét mã QR.
                  </p>
                </div>

                {/* 2-Mode Toggle: Giảng đường vs Phòng ban */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerMode('classroom')}
                    className={`min-h-[46px] px-3.5 py-2.5 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                      pickerMode === 'classroom'
                        ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F4C81]'
                    }`}
                  >
                    <GraduationCap className="h-4 w-4 shrink-0" />
                    <span>Giảng đường / Phòng học</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerMode('department')}
                    className={`min-h-[46px] px-3.5 py-2.5 rounded-xl border text-sm font-bold inline-flex items-center justify-center gap-2 transition ${
                      pickerMode === 'department'
                        ? 'bg-[#065F46] text-white border-[#065F46]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-[#065F46]'
                    }`}
                  >
                    <Building2 className="h-4 w-4 shrink-0" />
                    <span>Phòng ban / Đơn vị</span>
                  </button>
                </div>

                {/* Direct Location Form */}
                <form
                  onSubmit={handleDesktopPickerSubmit}
                  className="rounded-2xl bg-slate-50/80 border border-slate-200 p-4 space-y-3.5"
                >
                  {pickerMode === 'classroom' ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Khu vực Giảng đường <span className="text-rose-600">*</span>
                          </label>
                          <select
                            value={pickerHall}
                            onChange={e => setPickerHall(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#0F4C81] focus:outline-none"
                          >
                            {LECTURE_HALLS.map(h => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Tên phòng học <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={pickerClassRoom}
                            onChange={e => setPickerClassRoom(e.target.value)}
                            placeholder="VD: D105, A203, E301..."
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Đơn vị / Khoa quản lý (nếu có)
                        </label>
                        <select
                          value={pickerClassFaculty}
                          onChange={e => setPickerClassFaculty(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#0F4C81] focus:outline-none"
                        >
                          {effectiveUnitList.map(u => (
                            <option key={u.id} value={u.name}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={!pickerClassRoom.trim()}
                        className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] hover:bg-[#0c3d68] disabled:opacity-40 text-white text-sm font-bold transition"
                      >
                        Mở biểu mẫu báo hỏng phòng học
                      </button>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Chọn Phòng ban / Đơn vị chức năng <span className="text-rose-600">*</span>
                        </label>
                        <select
                          value={pickerDeptUnit}
                          onChange={e => {
                            const val = e.target.value;
                            setPickerDeptUnit(val);
                            const matched = effectiveUnitList.find(
                              u => normalizeUnitCompareKey(u.name) === normalizeUnitCompareKey(val)
                            );
                            if (matched) {
                              setPickerDeptZone(
                                matched.location || getDefaultZoneForUnitType(inferUnitType(matched.name))
                              );
                            }
                          }}
                          className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#065F46] focus:outline-none"
                        >
                          {effectiveUnitList.map(u => (
                            <option key={u.id} value={u.name}>
                              {u.code ? `[${u.code}] ${u.name}` : u.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Khu vực / Tòa nhà
                          </label>
                          <select
                            value={pickerDeptZone}
                            onChange={e => setPickerDeptZone(e.target.value)}
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#065F46] focus:outline-none"
                          >
                            {DEFAULT_DEPARTMENT_ZONES.map(z => (
                              <option key={z} value={z}>
                                {z}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Số phòng làm việc (tùy chọn)
                          </label>
                          <input
                            type="text"
                            value={pickerDeptRoom}
                            onChange={e => setPickerDeptRoom(e.target.value)}
                            placeholder="VD: H002, A202..."
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#065F46] focus:outline-none"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={!pickerDeptUnit.trim()}
                        className="w-full min-h-[44px] rounded-xl bg-[#065F46] hover:bg-[#054d39] disabled:opacity-40 text-white text-sm font-bold transition"
                      >
                        Mở biểu mẫu báo hỏng phòng ban
                      </button>
                    </>
                  )}
                </form>

                {/* Quick clickable suggestions from registered rooms */}
                {availableRooms.length > 0 && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-600">
                        Hoặc chọn nhanh phòng đã có thiết bị trên hệ thống
                      </p>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {availableRooms.length} phòng
                      </span>
                    </div>
                    <input
                      type="text"
                      value={manualCode}
                      onChange={e => setManualCode(e.target.value)}
                      placeholder="Lọc nhanh tên phòng, giảng đường hoặc mã SN..."
                      className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none"
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {filteredRoomSuggestions.map(r => (
                        <button
                          key={`${r.room}-${r.lectureHall}`}
                          type="button"
                          onClick={() => {
                            void stopCamera();
                            void loadRoomAndStartChat(
                              r.room,
                              r.lectureHall,
                              detectRoomLocationKind({
                                room: r.room,
                                lectureHall: r.lectureHall,
                                faculty: r.faculty
                              }),
                              r.faculty
                            );
                          }}
                          className="min-h-[48px] text-left px-3 py-2 rounded-xl border border-slate-200 hover:border-[#0F4C81] hover:bg-slate-50 transition"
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
                  </div>
                )}

                {resolvedRoom && (
                  <button
                    type="button"
                    onClick={() => setViewMode('chat')}
                    className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold transition"
                  >
                    Quay lại báo hỏng {resolvedRoom}
                  </button>
                )}
              </div>
            ) : (
              <>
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
                    Hệ thống tự nhận diện tên phòng, khu vực và đơn vị quản lý để mở biểu mẫu báo hỏng ngay.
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
                        void loadRoomAndStartChat(
                          r.room,
                          r.lectureHall,
                          detectRoomLocationKind({
                            room: r.room,
                            lectureHall: r.lectureHall,
                            faculty: r.faculty
                          }),
                          r.faculty
                        );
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
              </>
            )}
          </main>
        ) : (
          /* MODE 2: INSTANT CLASSROOM QR QUICK REPORT & LIVE TRACKING */
          <main className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4 bg-slate-50/70">
            {isResolving ? (
              <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-2.5">
                <Loader2 className="h-6 w-6 animate-spin text-[#0F4C81]" />
                <p className="text-sm font-medium">Đang nhận diện thông tin vị trí...</p>
              </div>
            ) : (
              <>
                {/* Identified Classroom / Department Location Banner */}
                <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`h-9 w-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        locationKind === 'department'
                          ? 'bg-emerald-50 border-emerald-200 text-[#065F46]'
                          : 'bg-sky-50 border-sky-200 text-[#0F4C81]'
                      }`}
                    >
                      {locationKind === 'department' ? (
                        <Building2 className="h-4 w-4" />
                      ) : (
                        <MapPin className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p
                        className={`text-xs font-semibold ${
                          locationKind === 'department' ? 'text-[#065F46]' : 'text-[#0F4C81]'
                        }`}
                      >
                        {locationKind === 'department'
                          ? 'Phòng ban / Đơn vị đã nhận diện từ mã QR'
                          : 'Phòng học / Giảng đường đã nhận diện từ mã QR'}
                      </p>
                      <p className="text-base font-bold text-slate-900 leading-snug">
                        {resolvedRoom || 'Chưa rõ phòng'}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-1 text-xs text-slate-600">
                        <div className="truncate">
                          <span className="text-slate-400">Khu vực: </span>
                          <span className="font-semibold text-slate-800">
                            {resolvedHall ||
                              (locationKind === 'department'
                                ? 'Khối Phòng ban / Hiệu bộ'
                                : 'Khu Giảng đường')}
                          </span>
                        </div>
                        <div className="truncate">
                          <span className="text-slate-400">Đơn vị quản lý: </span>
                          <span className="font-semibold text-slate-800">
                            {resolvedFaculty || 'Phòng Cơ sở vật chất'}
                          </span>
                        </div>
                      </div>
                      {roomDevices.length > 0 && (
                        <p className="text-xs text-slate-500 tabular-nums pt-0.5">
                          Có {roomDevices.length} thiết bị đã gắn mã tại vị trí này
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quick Switch: Phòng học / Phòng ban */}
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                    <span className="text-xs font-medium text-slate-500">Loại vị trí:</span>
                    <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleSwitchLocationKind('classroom')}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap ${
                          locationKind === 'classroom'
                            ? 'bg-white text-[#0F4C81] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        <span>Phòng học</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchLocationKind('department')}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 transition whitespace-nowrap ${
                          locationKind === 'department'
                            ? 'bg-white text-[#065F46] shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Building2 className="h-3.5 w-3.5" />
                        <span>Phòng ban</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Selection Report Form */}
                {showReportForm && (
                  <form onSubmit={handleSubmitQuickReport} className="space-y-4">
                    {/* 1. Chọn thiết bị */}
                    <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-900">
                          1. Chọn thiết bị <span className="text-rose-600">*</span>
                        </h2>
                        {selectedDevice && (
                          <span className="text-xs font-semibold text-[#0F4C81] truncate max-w-[180px]">
                            Đã chọn: {selectedDevice.name}
                          </span>
                        )}
                      </div>

                      {roomDevices.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-xs font-medium text-slate-500">
                            Thiết bị định danh tại {resolvedRoom}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {roomDevices.map(dev => {
                              const isSelected = selectedDevice?.id === dev.id;
                              return (
                                <button
                                  key={dev.id}
                                  type="button"
                                  onClick={() => {
                                    setIsCustomDeviceMode(false);
                                    setSelectedDevice({
                                      id: dev.id,
                                      name: dev.name,
                                      serialNumber: dev.serialNumber || 'N/A',
                                      category: dev.category || '',
                                      assignedUser: dev.assignedUser || ''
                                    });
                                  }}
                                  className={`min-h-[46px] text-left px-3.5 py-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${
                                    isSelected
                                      ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                                      : 'bg-slate-50/70 border-slate-200 hover:border-[#0F4C81] text-slate-900'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold truncate">{dev.name}</div>
                                    <div
                                      className={`text-xs truncate ${
                                        isSelected ? 'text-sky-100' : 'text-slate-500'
                                      }`}
                                    >
                                      {dev.serialNumber && dev.serialNumber !== 'N/A'
                                        ? `SN: ${dev.serialNumber}`
                                        : dev.category || (locationKind === 'department' ? 'Thiết bị phòng ban' : 'Thiết bị phòng học')}
                                      {dev.assignedUser ? ` · ${dev.assignedUser}` : ''}
                                    </div>
                                  </div>
                                  {isSelected && <Check className="h-4 w-4 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        {roomDevices.length > 0 && (
                          <p className="text-xs font-medium text-slate-500">
                            Hoặc chọn nhanh nhóm thiết bị có sẵn
                          </p>
                        )}
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {activeEquipmentPresets.map(item => {
                            const isSelected =
                              !isCustomDeviceMode &&
                              selectedDevice?.id === 'custom' &&
                              selectedDevice.name === item;
                            return (
                              <button
                                key={item}
                                type="button"
                                onClick={() => {
                                  setIsCustomDeviceMode(false);
                                  setSelectedDevice({
                                    id: 'custom',
                                    name: item,
                                    serialNumber: 'N/A',
                                    category: item
                                  });
                                }}
                                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition flex items-center justify-between gap-1.5 text-left ${
                                  isSelected
                                    ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                                    : 'bg-white border-slate-200 hover:border-[#0F4C81] text-slate-800'
                                }`}
                              >
                                <span className="truncate">{item}</span>
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => {
                              setIsCustomDeviceMode(true);
                              const trimmed = customDeviceName.trim();
                              if (trimmed) {
                                setSelectedDevice({
                                  id: 'custom',
                                  name: trimmed,
                                  serialNumber: 'N/A',
                                  category: 'Khác'
                                });
                              } else {
                                setSelectedDevice(null);
                              }
                            }}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition flex items-center justify-between gap-1.5 text-left ${
                              isCustomDeviceMode
                                ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                                : 'bg-slate-50 border-dashed border-slate-300 hover:border-[#0F4C81] text-slate-800'
                            }`}
                          >
                            <span className="truncate">Loại khác (tự nhập)</span>
                            {isCustomDeviceMode && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        </div>

                        {isCustomDeviceMode && (
                          <div className="pt-1">
                            <input
                              type="text"
                              autoFocus
                              value={customDeviceName}
                              onChange={e => {
                                const val = e.target.value;
                                setCustomDeviceName(val);
                                const trimmed = val.trim();
                                if (trimmed) {
                                  setSelectedDevice({
                                    id: 'custom',
                                    name: trimmed,
                                    serialNumber: 'N/A',
                                    category: 'Khác'
                                  });
                                } else {
                                  setSelectedDevice(null);
                                }
                              }}
                              placeholder={
                                locationKind === 'department'
                                  ? 'Nhập tên thiết bị khác (VD: Máy hủy giấy, Tủ lạnh, Máy chấm công...)'
                                  : 'Nhập tên thiết bị khác (VD: Quạt trần, Đèn bảng, Ổ cắm...)'
                              }
                              className="w-full min-h-[44px] rounded-xl border border-[#0F4C81]/40 bg-sky-50/40 focus:bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 transition"
                            />
                          </div>
                        )}
                      </div>
                    </section>

                    {/* 2. Tình trạng hư hỏng */}
                    <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-900">
                          2. Tình trạng hư hỏng
                        </h2>
                        <span className="text-xs font-medium text-slate-500">
                          {selectedDevice
                            ? `Gợi ý theo: ${activeFaultGroup.groupLabel}`
                            : 'Chọn thiết bị ở bước 1 để hiện đúng tình trạng'}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {activeFaultPresets.map(condition => {
                          const active = selectedCondition === condition;
                          return (
                            <button
                              key={condition}
                              type="button"
                              onClick={() =>
                                setSelectedCondition(prev => (prev === condition ? '' : condition))
                              }
                              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold transition inline-flex items-center gap-1.5 ${
                                active
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white border-slate-200 hover:border-rose-400 text-slate-800'
                              }`}
                            >
                              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                              <span>{condition}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Mức độ */}
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-600 mr-1">Mức độ:</span>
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
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* 3. Mô tả (Tùy chọn) & Người báo */}
                    <section className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xs">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>3. Mô tả sự cố</span>
                          <span className="font-normal text-slate-400">Có thể nhập hoặc không cần nhập</span>
                        </label>
                        <textarea
                          rows={2}
                          value={descriptionNotes}
                          onChange={e => setDescriptionNotes(e.target.value)}
                          placeholder="Ví dụ: Đèn nguồn nháy đỏ, không nhận HDMI... (có thể bỏ trống)"
                          className="w-full rounded-xl border border-slate-300 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 transition"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                          <span>Người báo cáo</span>
                          <span className="font-normal text-slate-400">Không bắt buộc</span>
                        </label>
                        <div className="relative">
                          <UserIcon className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={reporterName}
                            onChange={e => setReporterName(e.target.value)}
                            placeholder="Nhập tên người báo..."
                            className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white pl-8 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 transition"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={
                          isSubmitting ||
                          !selectedDevice ||
                          (!selectedCondition && !descriptionNotes.trim())
                        }
                        className="w-full min-h-[48px] rounded-xl bg-[#0F4C81] hover:bg-[#0c3d68] disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-bold flex items-center justify-center gap-2 transition shadow-sm"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Đang gửi tin báo tới Phòng CSVC...</span>
                          </>
                        ) : (
                          <>
                            <Send className="h-4 w-4" />
                            <span>
                              {selectedDevice
                                ? `Gửi báo hỏng: ${selectedDevice.name}`
                                : 'Chọn thiết bị & tình trạng để gửi'}
                            </span>
                          </>
                        )}
                      </button>
                    </section>
                  </form>
                )}

                {/* Submitted Confirmation & Live Status Feed */}
                {messages.length > 0 && (
                  <div className="space-y-3">
                    {messages.map(msg => (
                      <div
                        key={msg.id}
                        className={`rounded-2xl p-4 text-sm leading-relaxed border ${
                          msg.kind === 'error'
                            ? 'bg-rose-50 text-rose-900 border-rose-200'
                            : msg.kind === 'status_resolved'
                            ? 'bg-emerald-50 text-emerald-950 border-emerald-200'
                            : msg.kind === 'status_accepted'
                            ? 'bg-sky-50 text-slate-900 border-sky-200'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        {msg.kind === 'ticket_created' && msg.meta && (
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 font-bold text-emerald-700">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                <span>Đã gửi báo hỏng thành công</span>
                              </div>
                              <span className="text-[11px] text-slate-400">{msg.time}</span>
                            </div>
                            <p className="text-slate-700 text-xs sm:text-sm">{msg.text}</p>
                            <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                              <div>
                                <span className="text-slate-400">Vị trí:</span>{' '}
                                <span className="text-slate-800 font-medium">{msg.meta.location}</span>
                              </div>
                              <div>
                                <span className="text-slate-400">Thiết bị:</span>{' '}
                                <strong className="text-slate-900">{msg.meta.deviceName}</strong>
                                {msg.meta.deviceSn && msg.meta.deviceSn !== 'N/A' && (
                                  <span className="font-mono text-slate-500"> · {msg.meta.deviceSn}</span>
                                )}
                              </div>
                              {msg.meta.faultCondition && (
                                <div>
                                  <span className="text-slate-400">Tình trạng:</span>{' '}
                                  <span className="font-semibold text-rose-700">{msg.meta.faultCondition}</span>
                                </div>
                              )}
                              {msg.meta.faultNotes && (
                                <div>
                                  <span className="text-slate-400">Mô tả:</span>{' '}
                                  <span className="text-slate-800">{msg.meta.faultNotes}</span>
                                </div>
                              )}
                              <div>
                                <span className="text-slate-400">Mức độ:</span>{' '}
                                <span className="text-slate-800">{msg.meta.severityLabel}</span>
                                <span className="text-slate-400"> · Mã phiếu: </span>
                                <span className="font-mono text-slate-700">
                                  {msg.meta.incidentId?.slice(0, 10)}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}

                        {msg.kind === 'status_accepted' && msg.meta && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs font-semibold text-sky-800">
                              <span className="flex items-center gap-1.5">
                                <Wrench className="h-3.5 w-3.5" />
                                Cập nhật từ tổ Kỹ thuật
                              </span>
                              <span className="text-slate-400 font-normal">{msg.time}</span>
                            </div>
                            <p>{msg.text}</p>
                          </div>
                        )}

                        {msg.kind === 'status_resolved' && msg.meta && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
                              <span className="flex items-center gap-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Đã khắc phục xong
                              </span>
                              <span className="text-slate-400 font-normal">{msg.time}</span>
                            </div>
                            <p>{msg.text}</p>
                            {msg.meta.resolutionNotes && (
                              <p className="text-xs text-emerald-900 pt-1 border-t border-emerald-200/70">
                                Kết quả: {msg.meta.resolutionNotes}
                              </p>
                            )}
                          </div>
                        )}

                        {msg.kind === 'error' && <p>{msg.text}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Post-Submit Quick Follow-up Actions */}
                {!showReportForm && !isSubmitting && (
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

                <div ref={chatEndRef} />
              </>
            )}
          </main>
        )}
      </div>
    </div>
  );
};
