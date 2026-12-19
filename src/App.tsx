/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState, useRef } from 'react';
import { parseJsonSafe } from './utils/http';
import { 
  Device, 
  InspectionRecord, 
  PartReplacementRecord, 
  IncidentReport, 
  User, 
  UserRole, 
  ToastMessage,
  ToastType,
  DeviceTransferRecord,
  DeviceInventoryRecord,
  TelegramTeamMember,
  KnowledgeBaseEntry,
  AiIncidentAnalysisResult,
  RepairHistoryEvent,
  FunctionalUnit,
  CampusArea
} from './types';
import { db, auth } from './lib/firebase';
import { 
  collection, 
  onSnapshot, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  addDoc, 
  getDocFromServer,
  arrayUnion,
  increment,
  query, 
  orderBy 
} from 'firebase/firestore';
import { handleFirestoreError, OperationType } from './lib/errorHandling';
import { DEFAULT_KNOWLEDGE_BASE_ENTRIES } from './data/knowledgeBaseDefaults';
import { FACULTIES, LECTURE_HALLS } from './data/mockData';
import {
  FunctionalUnitDraft,
  buildDefaultFunctionalUnits,
  mergeUnitNames,
  normalizeUniqueUnitCodes,
  normalizeUnitCompareKey,
  slugifyUnitId
} from './utils/unitUtils';
import {
  CampusAreaDraft,
  DEFAULT_FUNCTIONAL_ZONES,
  buildDefaultCampusAreas,
  mergeAreaNames,
  normalizeAreaCompareKey,
  normalizeUniqueAreaCodes,
  slugifyAreaId
} from './utils/areaUtils';
import { Header } from './components/Header';
import { Sidebar, AppTab } from './components/Sidebar';
import { LoginForm } from './components/LoginForm';
import { DeviceManagement } from './components/DeviceManagement';
import { UnitManagement } from './components/UnitManagement';
import { AreaManagement } from './components/AreaManagement';
import { IncidentCenter } from './components/IncidentCenter';
import { MaintenanceForm } from './components/MaintenanceForm';
import { DeviceTransferManagement } from './components/DeviceTransferManagement';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { UserManagement } from './components/UserManagement';
import { DeviceInventory } from './components/DeviceInventory';
import { QRScannerModal } from './components/QRScannerModal';
import { QRGeneratorModal } from './components/QRGeneratorModal';
import { BatchQRPrintModal } from './components/BatchQRPrintModal';
import { RoomQRPrintModal } from './components/RoomQRPrintModal';
import { PublicRoomReportView } from './components/PublicRoomReportView';
import { ToastContainer } from './components/ToastContainer';
import { AdminProfileModal } from './components/AdminProfileModal';
import { QuickChatbot } from './components/QuickChatbot';
import { TelegramConfigModal } from './components/TelegramConfigModal';
import { StaffChatbotPortal } from './components/StaffChatbotPortal';
import {
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_BOT_DISPLAY_NAME,
  parseScannedQrPayload,
  normalizeRoomName
} from './lib/telegramRoomQr';

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<AppTab>('devices');
  const [isAdminProfileOpen, setIsAdminProfileOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isChatbotOpen, setIsChatbotOpen] = useState(false);

  // Clean up any legacy client-side auth storage & restore HttpOnly session on refresh
  useEffect(() => {
    try {
      localStorage.removeItem('current_user');
      localStorage.removeItem('DUE_REGISTERED_USERS_V1');
    } catch {
      // Ignore storage access errors in restricted iframes
    }

    let active = true;
    fetch('/api/auth/session', {
      credentials: 'same-origin',
      cache: 'no-store'
    })
      .then((res) => (res.ok ? parseJsonSafe(res) : null))
      .then((data) => {
        if (!active) return;
        if (data?.authenticated && data?.user && data?.token) {
          setCurrentUser(data.user);
          setAuthToken(data.token);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsRestoringSession(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (currentUser?.role === 'staff') {
      setActiveTab('maintenance');
    }
  }, [currentUser]);

  // Core App State
  const [devices, setDevices] = useState<Device[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [replacements, setReplacements] = useState<PartReplacementRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentReport[]>([]);
  const [transfers, setTransfers] = useState<DeviceTransferRecord[]>([]);
  const [inventories, setInventories] = useState<DeviceInventoryRecord[]>([]);
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeBaseEntry[]>([]);
  const [units, setUnits] = useState<FunctionalUnit[]>([]);
  const hasSeededUnitsRef = useRef(false);
  const [areas, setAreas] = useState<CampusArea[]>([]);
  const hasSeededAreasRef = useRef(false);
  const [selectedTransferDeviceId, setSelectedTransferDeviceId] = useState<string | null>(null);
  const [selectedInventoryDevice, setSelectedInventoryDevice] = useState<Device | null>(null);

  const facultyOptions = useMemo(
    () => mergeUnitNames(units, devices, FACULTIES),
    [units, devices]
  );

  const areaOptions = useMemo(
    () => mergeAreaNames(areas, devices),
    [areas, devices]
  );

  // Toast Notifications State
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Modals
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerCallback, setScannerCallback] = useState<((sn: string) => void) | null>(null);

  const [isQRGenOpen, setIsQRGenOpen] = useState(false);
  const [selectedQRDevice, setSelectedQRDevice] = useState<Device | null>(null);

  const [isBatchQRPrintOpen, setIsBatchQRPrintOpen] = useState(false);
  const [isRoomQRPrintOpen, setIsRoomQRPrintOpen] = useState(false);

  // Public Classroom/Department Barcode/QR Quick Chat Report Mode (zero login required)
  const [publicReportRoom, setPublicReportRoom] = useState<{
    room: string;
    lectureHall: string;
    faculty?: string;
    roomType?: 'classroom' | 'department';
    initialCode?: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('reportRoom') || params.get('room') || params.get('roomName');
    const facultyParam = (params.get('faculty') || params.get('unit') || '').trim();
    const scanParam =
      params.get('scan') ||
      params.get('code') ||
      params.get('sn') ||
      params.get('serialNumber') ||
      params.get('deviceId');
    const quickParam = params.get('quickReport');
    const typeParam = (params.get('type') || params.get('roomType') || '').trim().toLowerCase();
    const roomType: 'classroom' | 'department' | undefined =
      typeParam === 'dept' || typeParam === 'department' || typeParam === 'phongban'
        ? 'department'
        : typeParam === 'classroom' || typeParam === 'room' || typeParam === 'phonghoc'
        ? 'classroom'
        : undefined;
    if (roomParam) {
      return {
        room: roomParam.trim(),
        lectureHall: (params.get('hall') || params.get('lectureHall') || '').trim(),
        faculty: facultyParam || undefined,
        roomType
      };
    }
    if (scanParam) {
      return {
        room: '',
        lectureHall: '',
        faculty: facultyParam || undefined,
        roomType,
        initialCode: scanParam.trim()
      };
    }
    if (quickParam === '1' || quickParam === 'true') {
      return { room: '', lectureHall: '', faculty: facultyParam || undefined, roomType };
    }
    return null;
  });

  // Telegram Integration State (Chat ID & Team Members — Bot Token stays securely on server)
  const [telegramChatId, setTelegramChatId] = useState<string>(() => localStorage.getItem('DUE_TELEGRAM_CHAT_ID') || '');
  const [telegramTeamMembers, setTelegramTeamMembers] = useState<TelegramTeamMember[]>([]);
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);

  // PWA Install Prompt State
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallApp = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;
      if (choiceResult.outcome === 'accepted') {
        console.log('User accepted the install prompt');
      } else {
        console.log('User dismissed the install prompt');
      }
      setDeferredPrompt(null);
      setIsInstallable(false);
    }
  };

  const isFirstLoadIncidents = useRef(true);

  const triggerDeviceNotification = (title: string, body: string, url: string = '/') => {
    if (!('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (localStorage.getItem('DUE_ENABLE_DEVICE_NOTIFICATIONS') === 'false') return;

    const options = {
      body,
      icon: '/icon.svg',
      badge: '/icon.svg',
      vibrate: [100, 50, 100],
      data: { url }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((registration) => {
        registration.showNotification(title, options);
      }).catch(() => {
        new Notification(title, options);
      });
    } else {
      new Notification(title, options);
    }
  };

  // Toast Helper
  const addToast = (
    title: string, 
    message: string, 
    type: ToastType = 'info', 
    deviceSn?: string,
    onClick?: () => void
  ) => {
    const newToast: ToastMessage = {
      id: 'toast-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      title,
      message,
      type,
      timestamp: new Date().toISOString(),
      deviceSn,
      onClick
    };
    setToasts(prev => [newToast, ...prev].slice(0, 6));

    // Auto clear toast after 5s (or 8s if actionable)
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== newToast.id));
    }, onClick ? 8000 : 5000);
  };

  const handleDismissToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  const handleClearAllToasts = () => {
    setToasts([]);
  };

  // Test notification trigger
  const handleTriggerTestToast = () => {
    const sampleTypes: { title: string; message: string; type: ToastType; sn: string }[] = [
      {
        title: 'Cảnh Báo Hư Hỏng Thiết Bị!',
        message: 'Máy chiếu Panasonic PT-LB386 tại phòng A101 vừa báo sự cố bóng đèn hỏng.',
        type: 'error',
        sn: 'SN-PJ386-9921'
      },
      {
        title: 'Cần Bảo Trì Định Kỳ',
        message: 'Máy tính PC Dell Vostro tại B204 cần vệ sinh quạt tản nhiệt.',
        type: 'warning',
        sn: 'SN-PC-DELL-8830'
      },
      {
        title: 'Thay Thế Vật Tư Thành Công',
        message: 'Đã thay mới Micro không dây Shure SVX288 cho phòng A102.',
        type: 'success',
        sn: 'SN-MIC-SHURE-221'
      }
    ];
    const item = sampleTypes[Math.floor(Math.random() * sampleTypes.length)];
    addToast(item.title, item.message, item.type, item.sn);
  };

  // Sync Functional Units catalog in real-time (available on login/register & all app tabs)
  useEffect(() => {
    const unitsDocRef = doc(db, 'settings', 'functional_units');
    const unsubUnits = onSnapshot(
      unitsDocRef,
      (snapshot) => {
        if (snapshot.exists() && Array.isArray(snapshot.data()?.items)) {
          const loaded = snapshot.data().items as FunctionalUnit[];
          const { units: normalizedUnits, changed } = normalizeUniqueUnitCodes(loaded);
          setUnits(normalizedUnits);
          if (changed) {
            setDoc(unitsDocRef, {
              items: normalizedUnits,
              updatedAt: new Date().toISOString()
            }).catch((err) => {
              console.warn('Auto-heal functional_units codes warning:', err);
            });
          }
          return;
        }
        const seeded = buildDefaultFunctionalUnits(FACULTIES);
        setUnits(seeded);
        if (!hasSeededUnitsRef.current) {
          hasSeededUnitsRef.current = true;
          setDoc(unitsDocRef, {
            items: seeded,
            updatedAt: new Date().toISOString()
          }).catch((err) => {
            console.warn('Auto-seed functional_units warning:', err);
          });
        }
      },
      (error) => {
        console.warn('Functional units sync fallback:', error);
        setUnits(prev => (prev.length > 0 ? prev : buildDefaultFunctionalUnits(FACULTIES)));
      }
    );
    return () => unsubUnits();
  }, []);

  // Sync Campus Areas catalog (Khu Giảng đường & Khu Chức năng) in real-time
  useEffect(() => {
    const areasDocRef = doc(db, 'settings', 'campus_areas');
    const unsubAreas = onSnapshot(
      areasDocRef,
      (snapshot) => {
        if (snapshot.exists() && Array.isArray(snapshot.data()?.items)) {
          const loaded = snapshot.data().items as CampusArea[];
          const { areas: normalizedAreas, changed } = normalizeUniqueAreaCodes(loaded);
          setAreas(normalizedAreas);
          if (changed) {
            setDoc(areasDocRef, {
              items: normalizedAreas,
              updatedAt: new Date().toISOString()
            }).catch((err) => {
              console.warn('Auto-heal campus_areas codes warning:', err);
            });
          }
          return;
        }
        const seeded = buildDefaultCampusAreas(LECTURE_HALLS, DEFAULT_FUNCTIONAL_ZONES);
        setAreas(seeded);
        if (!hasSeededAreasRef.current) {
          hasSeededAreasRef.current = true;
          setDoc(areasDocRef, {
            items: seeded,
            updatedAt: new Date().toISOString()
          }).catch((err) => {
            console.warn('Auto-seed campus_areas warning:', err);
          });
        }
      },
      (error) => {
        console.warn('Campus areas sync fallback:', error);
        setAreas(prev =>
          prev.length > 0 ? prev : buildDefaultCampusAreas(LECTURE_HALLS, DEFAULT_FUNCTIONAL_ZONES)
        );
      }
    );
    return () => unsubAreas();
  }, []);

  // Fetch from Express backend on mount
  useEffect(() => {
    if (!currentUser) return;

    const unsubDevices = onSnapshot(collection(db, 'devices'), 
      (snapshot) => setDevices(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Device)).filter(d => d.id !== '_settings')),
      (error) => handleFirestoreError(error, OperationType.LIST, 'devices')
    );
    const unsubInspections = onSnapshot(collection(db, 'inspections'), 
      (snapshot) => setInspections(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as InspectionRecord))),
      (error) => handleFirestoreError(error, OperationType.LIST, 'inspections')
    );
    const unsubReplacements = onSnapshot(collection(db, 'replacements'), 
      (snapshot) => setReplacements(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PartReplacementRecord))),
      (error) => handleFirestoreError(error, OperationType.LIST, 'replacements')
    );
    const unsubIncidents = onSnapshot(collection(db, 'incidents'), 
      (snapshot) => {
        const parsed = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as IncidentReport));
        setIncidents(parsed);

        // Check if it's the very first snapshot load (ignore historical records)
        if (isFirstLoadIncidents.current) {
          isFirstLoadIncidents.current = false;
          return;
        }

        // Only notify on active changes to the database
        snapshot.docChanges().forEach((change) => {
          const incData = { id: change.doc.id, ...change.doc.data() } as IncidentReport;
          
          if (change.type === 'added') {
            triggerDeviceNotification(
              `🚨 BÁO SỰ CỐ MỚI: ${incData.deviceName}`,
              `Vị trí: ${incData.room} - ${incData.faculty}. Mức độ: ${(incData.severity || 'trung bình').toUpperCase()}`,
              '/maintenance'
            );
          } else if (change.type === 'modified') {
            if (incData.status === 'in_progress') {
              triggerDeviceNotification(
                `🔧 SỰ CỐ ĐÃ ĐƯỢC TIẾP NHẬN`,
                `Sự cố của ${incData.deviceName} (SN: ${incData.deviceSn}) tại phòng ${incData.room} đã được tiếp nhận để xử lý.`,
                '/maintenance'
              );
              addToast(
                `🔧 Đã Tiếp Nhận Sự Cố`,
                `Kỹ thuật viên đã tiếp nhận sự cố thiết bị ${incData.deviceName} (Mã: ${incData.deviceSn}) tại phòng ${incData.room} và đang xử lý!`,
                'info',
                incData.deviceSn
              );
            } else if (incData.status === 'resolved') {
              triggerDeviceNotification(
                `✅ ĐÃ KHẮC PHỤC XONG`,
                `Sự cố của ${incData.deviceName} (SN: ${incData.deviceSn}) đã sửa xong: ${incData.resolutionNotes || 'Đã khắc phục hoàn tất'}`,
                '/maintenance'
              );
              addToast(
                `✅ Đã Khắc Phục Sự Cố`,
                `Sự cố thiết bị ${incData.deviceName} (Mã: ${incData.deviceSn}) tại phòng ${incData.room} đã được sửa xong: ${incData.resolutionNotes || 'Hoạt động tốt'}`,
                'success',
                incData.deviceSn
              );
            }
          }
        });
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'incidents')
    );
    const unsubTransfers = onSnapshot(collection(db, 'transfers'), 
      (snapshot) => setTransfers(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as DeviceTransferRecord))),
      (error) => handleFirestoreError(error, OperationType.LIST, 'transfers')
    );
    const unsubInventories = onSnapshot(collection(db, 'inventories'), 
      (snapshot) => setInventories(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as DeviceInventoryRecord))),
      (error) => handleFirestoreError(error, OperationType.LIST, 'inventories')
    );
    const unsubKnowledgeBase = onSnapshot(collection(db, 'ai_knowledge_base'),
      (snapshot) => setKnowledgeBase(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as KnowledgeBaseEntry))),
      (error) => handleFirestoreError(error, OperationType.LIST, 'ai_knowledge_base')
    );

    // Validate Firestore server connectivity on session boot
    getDocFromServer(doc(db, 'settings', 'app_config')).catch((error) => {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    });

    // Sync app_config (Telegram Chat ID & Team Members) across all sessions in real-time
    const unsubConfig = onSnapshot(doc(db, 'settings', 'app_config'), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data?.telegramChatId) {
          setTelegramChatId(data.telegramChatId);
          localStorage.setItem('DUE_TELEGRAM_CHAT_ID', data.telegramChatId);
        }
        if (Array.isArray(data?.telegramTeamMembers)) {
          setTelegramTeamMembers(data.telegramTeamMembers);
        }
      }
    }, (error) => {
      console.warn('App config sync:', error);
    });
    
    return () => {
      unsubDevices();
      unsubInspections();
      unsubReplacements();
      unsubIncidents();
      unsubTransfers();
      unsubInventories();
      unsubKnowledgeBase();
      unsubConfig();
    };
  }, [currentUser]);

  useEffect(() => {
    if (currentUser?.role === 'staff' && activeTab !== 'maintenance') {
      setActiveTab('maintenance');
    }
  }, [currentUser, activeTab]);

  const sanitizeForFirestore = <T extends Record<string, any>>(obj: T): T => {
    const cleanValue = (val: any): any => {
      if (val === undefined) return undefined;
      if (Array.isArray(val)) {
        return val.map(cleanValue).filter((item) => item !== undefined);
      }
      if (val && typeof val === 'object' && !(val instanceof Date)) {
        return Object.fromEntries(
          Object.entries(val)
            .map(([k, v]) => [k, cleanValue(v)] as const)
            .filter(([_, v]) => v !== undefined)
        );
      }
      return val;
    };
    return cleanValue(obj) as T;
  };

  // Device Actions
  const handleAddDevice = async (deviceData: Omit<Device, 'id' | 'createdAt' | 'updatedAt'>) => {
    const newDev: Omit<Device, 'id'> = {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...deviceData
    };
    
    addToast('Đã thêm thiết bị mới', `Khai báo thiết bị ${deviceData.name} thành công.`, 'success', deviceData.serialNumber);

    try {
      await addDoc(collection(db, 'devices'), sanitizeForFirestore(newDev));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'devices');
    }
  };

  const handleImportDevices = async (imported: Device[]) => {
    try {
      // Check for duplicates with existing devices
      const existingSns = new Set(devices.map(d => d.serialNumber.trim().toLowerCase()));
      const duplicatesInImport = new Set<string>();
      const seenImportSns = new Set<string>();

      const validImported = imported.filter(item => {
        const sn = item.serialNumber.trim().toLowerCase();
        if (existingSns.has(sn)) {
          duplicatesInImport.add(item.serialNumber);
          return false;
        }
        if (seenImportSns.has(sn)) {
          duplicatesInImport.add(item.serialNumber);
          return false;
        }
        seenImportSns.add(sn);
        return true;
      });

      if (duplicatesInImport.size > 0) {
        alert(`Cảnh báo: Phát hiện ${duplicatesInImport.size} thiết bị có mã số sê-ri đã tồn tại hoặc bị trùng trong danh sách nhập khẩu. Các thiết bị này sẽ bị bỏ qua để tránh trùng lặp.\nDanh sách sê-ri trùng: ${Array.from(duplicatesInImport).join(', ')}`);
      }

      if (validImported.length === 0) {
        addToast('Không có thiết bị mới', 'Tất cả thiết bị nhập vào đều có mã sê-ri đã tồn tại trên hệ thống.', 'warning');
        return;
      }

      const batchRequests = validImported.map(item => {
        const newRecord: Omit<Device, 'id'> = {
           createdAt: new Date().toISOString(),
           updatedAt: new Date().toISOString(),
           serialNumber: item.serialNumber,
           name: item.name,
           category: item.category,
           location: item.location,
           status: item.status,
           purchaseDate: item.purchaseDate,
           warrantyUntil: item.warrantyUntil,
           supplier: item.supplier,
           nextMaintenanceDate: item.nextMaintenanceDate, specs: item.specs || '',
           assignedUser: item.assignedUser || '',
           ...(item.hardwareProfile ? { hardwareProfile: item.hardwareProfile } : {}),
           notes: item.notes
        };
        return addDoc(collection(db, 'devices'), sanitizeForFirestore(newRecord));
      });
      await Promise.all(batchRequests);
      addToast('Nhập file thành công', `Đã đồng bộ ${validImported.length} thiết bị vào danh mục.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'devices');
    }
  };

  const handleDeleteMultipleDevices = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (currentUser?.role !== 'admin') {
      addToast('Quyền truy cập bị từ chối', 'Chỉ Quản trị viên mới được phép xóa thiết bị.', 'error');
      return;
    }
    try {
      const batchRequests = ids.map(id => deleteDoc(doc(db, 'devices', id)));
      await Promise.all(batchRequests);
      addToast('Xóa hàng loạt', `Đã xóa thành công ${ids.length} thiết bị khỏi danh sách.`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'devices');
    }
  };

  const handleUpdateDevice = async (id: string, updates: Partial<Device>) => {
    const targetDev = devices.find(d => d.id === id);
    
    if (updates.status && targetDev) {
      if (updates.status === 'damaged') {
        addToast(
          'Cảnh báo: Thiết bị Hư Hỏng!',
          `Thiết bị ${targetDev.name} (${targetDev.serialNumber}) đã chuyển sang trạng thái Hư Hỏng / Sự Cố!`,
          'error',
          targetDev.serialNumber
        );
      } else if (updates.status === 'maintenance_needed') {
        addToast(
          'Thông báo: Cần Bảo Trì!',
          `Thiết bị ${targetDev.name} (${targetDev.serialNumber}) cần được kiểm tra bảo trì.`,
          'warning',
          targetDev.serialNumber
        );
      } else if (updates.status === 'active') {
        addToast(
          'Thiết bị Sẵn Sàng',
          `Thiết bị ${targetDev.name} (${targetDev.serialNumber}) đã sẵn sàng hoạt động tốt.`,
          'success',
          targetDev.serialNumber
        );
      } else if (updates.status === 'decommissioned') {
        addToast(
          'Thanh Lý Thiết Bị',
          `Thiết bị ${targetDev.name} (${targetDev.serialNumber}) đã chuyển trạng thái thanh lý.`,
          'info',
          targetDev.serialNumber
        );
      }
    }

    try {
      await updateDoc(doc(db, 'devices', id), sanitizeForFirestore({ ...updates, updatedAt: new Date().toISOString() }));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `devices/${id}`);
    }
  };

  const handleDeleteDevice = async (id: string) => {
    if (currentUser?.role !== 'admin') {
      addToast('Quyền truy cập bị từ chối', 'Chỉ Quản trị viên mới được phép xóa thiết bị.', 'error');
      return;
    }
    const targetDev = devices.find(d => d.id === id);
    if (targetDev) {
      addToast('Đã xóa thiết bị', `Đã xóa thiết bị ${targetDev.name} khỏi danh sách.`, 'info', targetDev.serialNumber);
    }

    try {
      await deleteDoc(doc(db, 'devices', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `devices/${id}`);
    }
  };

  // Device Transfer & Recall Actions
  const handleAddTransfer = async (transferData: Omit<DeviceTransferRecord, 'id' | 'createdAt'>) => {
    const newRecord: Omit<DeviceTransferRecord, 'id'> = {
      createdAt: new Date().toISOString(),
      ...transferData
    };

    const dev = devices.find(d => d.id === transferData.deviceId || d.serialNumber === transferData.deviceSn);

    const title = transferData.type === 'transfer' ? 'Bàn giao / Điều chuyển thành công' : 'Thu hồi thiết bị về kho';
    const message = transferData.type === 'transfer'
      ? `Đã chuyển thiết bị ${transferData.deviceName} đến ${transferData.toLocation.faculty} (${transferData.toLocation.room})`
      : `Đã thu hồi thiết bị ${transferData.deviceName} về kho trung tâm thành công`;

    addToast(title, message, 'success', transferData.deviceSn);

    try {
      await addDoc(collection(db, 'transfers'), sanitizeForFirestore(newRecord));
      if (dev) {
         await updateDoc(doc(db, 'devices', dev.id), { 
             location: { ...transferData.toLocation },
             updatedAt: new Date().toISOString()
         });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'transfers');
    }
  };

  // Inspection Actions
  const handleAddInspection = async (
    record: Omit<InspectionRecord, 'id'>,
    damageReport?: { severity: 'low' | 'medium' | 'high' | 'urgent'; description: string }
  ) => {
    const newRecord: Omit<InspectionRecord, 'id'> = { ...record };
    
    const dev = devices.find(d => d.id === record.deviceId || d.serialNumber === record.deviceSn);
    let newStatus = dev?.status;

    if (dev) {
        if (record.result === 'warning') {
          newStatus = 'maintenance_needed';
          addToast('Cảnh Báo Kiểm Tra Định Kỳ!', `Kết quả kiểm tra: Thiết bị ${record.deviceName} (${record.deviceSn}) cần được BẢO TRÌ!`, 'warning', record.deviceSn);
        } else if (record.result === 'failed') {
          newStatus = 'damaged';
          addToast('Cảnh Báo Hư Hỏng Khẩn Cấp!', `Kiểm tra thất bại: Thiết bị ${record.deviceName} (${record.deviceSn}) gặp sự cố HƯ HỎNG!`, 'error', record.deviceSn);
        } else if (record.result === 'passed') {
          if (dev.status !== 'active') newStatus = 'active';
          addToast('Kiểm Tra Đạt Yêu Cầu', `Thiết bị ${record.deviceName} (${record.deviceSn}) đã kiểm tra hoạt động tốt.`, 'success', record.deviceSn);
        }
    }

    try {
      await addDoc(collection(db, 'inspections'), sanitizeForFirestore(newRecord));
      if (dev && newStatus && dev.status !== newStatus) {
        await updateDoc(doc(db, 'devices', dev.id), { status: newStatus, updatedAt: new Date().toISOString() });
      }

      if (damageReport && damageReport.description.trim() && dev) {
        const newIncident: Omit<IncidentReport, 'id'> = {
          deviceId: dev.id,
          deviceSn: dev.serialNumber,
          deviceName: dev.name,
          reporterName: record.inspectorName,
          faculty: dev.location.faculty,
          room: dev.location.room,
          severity: damageReport.severity,
          status: 'open',
          description: `[Biên bản kiểm tra ngày ${record.inspectionDate}]: ${damageReport.description}`,
          reportedAt: new Date().toISOString()
        };
        await addDoc(collection(db, 'incidents'), sanitizeForFirestore(newIncident));
        addToast('Lập Phiếu Báo Cáo Hư Hỏng', `Đã tạo phiếu báo cáo sự cố tự động cho thiết bị ${dev.name} (${dev.serialNumber}).`, 'error', dev.serialNumber);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'inspections');
    }
  };

  // Replacement Actions
  const handleAddReplacement = async (record: Omit<PartReplacementRecord, 'id'>) => {
    const newRecord: Omit<PartReplacementRecord, 'id'> = { ...record };
    
    const dev = devices.find(d => d.id === record.deviceId || d.serialNumber === record.deviceSn);

    addToast('Thay Vật Tư Hoàn Tất', `Đã thay ${record.partName} cho ${record.deviceName} (${record.deviceSn}). Trạng thái: Hoạt động tốt.`, 'success', record.deviceSn);

    try {
      await addDoc(collection(db, 'replacements'), sanitizeForFirestore(newRecord));
      if (dev && dev.status !== 'active') {
        await updateDoc(doc(db, 'devices', dev.id), { status: 'active', updatedAt: new Date().toISOString() });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'replacements');
    }
  };

  // Inventory Check Actions
  const handleAddInventory = async (record: Omit<DeviceInventoryRecord, 'id' | 'createdAt'>) => {
    const newRecord: Omit<DeviceInventoryRecord, 'id'> = {
      ...record,
      createdAt: new Date().toISOString()
    };
    try {
      await addDoc(collection(db, 'inventories'), sanitizeForFirestore(newRecord));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'inventories');
    }
  };

  const handleUpdateDeviceStatus = async (id: string, status: any, notes?: string) => {
    const updates: Record<string, any> = {
      status,
      updatedAt: new Date().toISOString()
    };
    if (notes) {
      updates.notes = notes;
    }
    try {
      await updateDoc(doc(db, 'devices', id), updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `devices/${id}`);
    }
  };

  // Incident Actions
  const handleAddIncident = async (
    report: Omit<IncidentReport, 'id' | 'reportedAt' | 'status'>
  ): Promise<string | void> => {
    const dev = devices.find(d => d.id === report.deviceId || (report.deviceSn && report.deviceSn !== 'N/A' && d.serialNumber === report.deviceSn));
    const nowIso = new Date().toISOString();

    const initialHistory: RepairHistoryEvent[] =
      Array.isArray(report.repairHistory) && report.repairHistory.length > 0
        ? report.repairHistory
        : [
            {
              id: `evt-${Date.now()}-created`,
              timestamp: nowIso,
              action: 'created',
              actor: report.reporterName || currentUser?.name || 'Cán Bộ Khoa / Giảng Đường',
              details: `Tạo phiếu báo sự cố cho ${report.deviceName} tại ${report.room}: ${report.description}`,
              status: 'open'
            }
          ];

    const newReport: Omit<IncidentReport, 'id'> = {
      reportedAt: nowIso,
      status: 'open',
      ...report,
      lectureHall: report.lectureHall || dev?.location.lectureHall || '',
      telegramBot: `@${TELEGRAM_BOT_USERNAME}`,
      repairHistory: initialHistory
    };

    addToast(
      `Ghi Nhận Sự Cố [${(report.severity || 'medium').toUpperCase()}]`,
      `Đã tạo phiếu sự cố tại ${report.room}${newReport.lectureHall ? ` - ${newReport.lectureHall}` : ''} cho ${report.deviceName}.`,
      'error',
      report.deviceSn
    );

    try {
      const docRef = await addDoc(collection(db, 'incidents'), sanitizeForFirestore(newReport));
      if (dev && dev.status !== 'damaged') {
        await updateDoc(doc(db, 'devices', dev.id), { status: 'damaged', updatedAt: nowIso });
      }

      if (Array.isArray(report.matchedKbIds) && report.matchedKbIds.length > 0) {
        Promise.all(
          report.matchedKbIds.map((kbId) =>
            updateDoc(doc(db, 'ai_knowledge_base', kbId), {
              usageCount: increment(1),
              updatedAt: nowIso
            }).catch(() => undefined)
          )
        );
      }

      // Send formatted interactive Telegram alert to @phongcsvc_bot with real Firestore ID
      await sendTelegramAlert({ ...newReport, id: docRef.id }, 'new');
      return docRef.id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'incidents');
    }
  };

  const sendTelegramAlert = async (
    incident: Partial<IncidentReport>,
    eventType: 'new' | 'accepted' | 'resolved',
    resolutionNotes?: string
  ) => {
    const chatId = telegramChatId || localStorage.getItem('DUE_TELEGRAM_CHAT_ID') || '';
    const techLabel = currentUser?.name
      ? `${currentUser.name} (Kỹ thuật DUE)`
      : 'Kỹ thuật viên (Kỹ thuật DUE)';

    try {
      const res = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: chatId || undefined,
          incident,
          eventType,
          resolutionNotes,
          updatedBy: techLabel
        })
      });

      const resData = await parseJsonSafe(res);
      if (!res.ok) {
        const errMsg = resData.error || '';
        if (resData.noChatId || !chatId || errMsg.includes('chat not found') || errMsg.includes('TELEGRAM_BOT_TOKEN')) {
          addToast(
            'Lưu Sự Cố Thành Công',
            `Sự cố đã lưu vào hệ thống. Nhấn vào đây để cấu hình nhận thông báo qua bot ${TELEGRAM_BOT_DISPLAY_NAME}.`,
            'info',
            incident?.deviceSn,
            () => setIsTelegramModalOpen(true)
          );
        } else {
          addToast(
            'Đã Lưu Phiếu Sự Cố',
            `Phiếu đã lưu thành công. (Telegram: ${errMsg})`,
            'warning',
            incident?.deviceSn,
            () => setIsTelegramModalOpen(true)
          );
        }
        return false;
      }

      const actionLabel =
        eventType === 'new'
          ? 'Đã gửi báo cáo sự cố mới'
          : eventType === 'accepted'
          ? 'Đã cập nhật tiếp nhận xử lý'
          : 'Đã cập nhật hoàn tất khắc phục';

      addToast(
        `🚀 ${actionLabel} tới Telegram`,
        `Thông báo đã đồng bộ tới bot ${TELEGRAM_BOT_DISPLAY_NAME} (Chat ID: ${resData.sentToChatId || chatId}).`,
        'success',
        incident?.deviceSn
      );
      return true;
    } catch (err: any) {
      console.error('Error sending Telegram alert from frontend:', err);
      return false;
    }
  };

  const handleResolveIncident = async (incidentId: string, resolutionNotes: string) => {
    const inc = incidents.find(i => i.id === incidentId);
    const nowIso = new Date().toISOString();
    const resolverName = currentUser?.name
      ? `${currentUser.name} (Kỹ thuật DUE)`
      : 'Kỹ thuật viên (Kỹ thuật DUE)';
    const finalNotes = (resolutionNotes || '').trim() || 'Đã kiểm tra và khắc phục sự cố, thiết bị hoạt động bình thường';

    const resolvedEvent: RepairHistoryEvent = {
      id: `evt-${Date.now()}-resolved`,
      timestamp: nowIso,
      action: 'resolved',
      actor: resolverName,
      details: finalNotes,
      status: 'resolved'
    };

    try {
      await updateDoc(doc(db, 'incidents', incidentId), {
        status: 'resolved',
        resolvedAt: nowIso,
        resolutionNotes: finalNotes,
        responderName: resolverName,
        repairHistory: arrayUnion(resolvedEvent)
      });

      if (inc) {
        addToast(
          'Đã Khắc Phục Sự Cố',
          `Sự cố của ${inc.deviceName} (${inc.deviceSn}) đã được ghi nhận xử lý xong.`,
          'success',
          inc.deviceSn
        );

        const dev = devices.find(
          d => d.id === inc.deviceId || (inc.deviceSn && inc.deviceSn !== 'N/A' && d.serialNumber === inc.deviceSn)
        );
        if (dev && dev.status === 'damaged') {
          try {
            await updateDoc(doc(db, 'devices', dev.id), { status: 'active', updatedAt: nowIso });
          } catch (err) {
            console.error('Error updating device status upon incident resolution:', err);
          }
        }

        await sendTelegramAlert(
          {
            ...inc,
            lectureHall: inc.lectureHall || dev?.location.lectureHall || '',
            resolvedAt: nowIso,
            responderName: resolverName,
            resolutionNotes: finalNotes
          },
          'resolved',
          finalNotes
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `incidents/${incidentId}`);
    }
  };

  const handleAcceptIncident = async (incidentId: string, acceptanceNotes?: string) => {
    const inc = incidents.find(i => i.id === incidentId);
    const nowIso = new Date().toISOString();
    const acceptedBy = currentUser?.name
      ? `${currentUser.name} (Kỹ thuật DUE)`
      : 'Kỹ thuật viên (Kỹ thuật DUE)';
    const noteText = acceptanceNotes || 'Đã tiếp nhận yêu cầu và đang kiểm tra sửa chữa.';

    const acceptedEvent: RepairHistoryEvent = {
      id: `evt-${Date.now()}-accepted`,
      timestamp: nowIso,
      action: 'accepted',
      actor: acceptedBy,
      details: noteText,
      status: 'in_progress'
    };

    try {
      await updateDoc(doc(db, 'incidents', incidentId), {
        status: 'in_progress',
        acceptedBy,
        acceptedAt: nowIso,
        acceptanceNotes: noteText,
        repairHistory: arrayUnion(acceptedEvent)
      });

      if (inc) {
        addToast(
          'Đã Tiếp Nhận Sự Cố',
          `Sự cố của ${inc.deviceName} (${inc.deviceSn}) đã được tiếp nhận xử lý.`,
          'info',
          inc.deviceSn
        );

        const dev = devices.find(
          d => d.id === inc.deviceId || (inc.deviceSn && inc.deviceSn !== 'N/A' && d.serialNumber === inc.deviceSn)
        );

        await sendTelegramAlert(
          {
            ...inc,
            lectureHall: inc.lectureHall || dev?.location.lectureHall || '',
            acceptedBy,
            acceptedAt: nowIso
          },
          'accepted',
          acceptanceNotes
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `incidents/${incidentId}`);
    }
  };

  const handleAssignIncident = async (
    incidentId: string,
    technicianName: string,
    technicianUsername?: string,
    technicianTelegramUserId?: string,
    teamOptions?: {
      assignmentMode: 'individual' | 'team';
      teamSize?: number;
      teamMembers?: string[];
    }
  ) => {
    const inc = incidents.find(i => i.id === incidentId);
    const dev = inc
      ? devices.find(
          d => d.id === inc.deviceId || (inc.deviceSn && inc.deviceSn !== 'N/A' && d.serialNumber === inc.deviceSn)
        )
      : undefined;
    const nowIso = new Date().toISOString();
    const cleanUser = (technicianUsername || '').trim().replace(/^@+/, '');
    const baseName = technicianName.trim() || (cleanUser ? `@${cleanUser}` : 'Kỹ thuật viên');
    const acceptedBy = baseName.includes('(Kỹ thuật DUE)') ? baseName : `${baseName} (Kỹ thuật DUE)`;

    const isTeamMode = teamOptions?.assignmentMode === 'team';
    const cleanTeamMembers = isTeamMode && Array.isArray(teamOptions?.teamMembers)
      ? Array.from(
          new Set(
            teamOptions.teamMembers
              .map(m => m.trim())
              .filter(m => m && m.toLowerCase() !== baseName.toLowerCase())
          )
        ).slice(0, 20)
      : [];
    const effectiveTeamSize = isTeamMode
      ? Math.min(20, Math.max(2, Number(teamOptions?.teamSize) || Math.max(2, cleanTeamMembers.length + 1)))
      : 1;

    const acceptanceNotes = isTeamMode
      ? `Đã giao nhóm ${effectiveTeamSize} người — Trưởng nhóm: ${baseName}${cleanUser ? ` (@${cleanUser})` : ''}${
          cleanTeamMembers.length > 0 ? ` · Thành viên: ${cleanTeamMembers.join(', ')}` : ''
        }`
      : `Đã phân công cho ${acceptedBy}${cleanUser ? ` (@${cleanUser})` : ''} tiếp nhận xử lý`;

    const assignedEvent: RepairHistoryEvent = {
      id: `evt-${Date.now()}-assigned`,
      timestamp: nowIso,
      action: 'assigned',
      actor: currentUser?.name || 'Quản trị viên DUE',
      details: acceptanceNotes,
      status: 'in_progress'
    };

    const firestorePayload: Record<string, any> = {
      status: 'in_progress',
      acceptedBy,
      acceptedAt: nowIso,
      acceptanceNotes,
      assignmentMode: isTeamMode ? 'team' : 'individual',
      teamSize: effectiveTeamSize,
      teamMembers: isTeamMode ? cleanTeamMembers : [],
      leaderConfirmed: !isTeamMode,
      repairHistory: arrayUnion(assignedEvent)
    };

    if (isTeamMode) {
      firestorePayload.teamLeadName = baseName;
      if (cleanUser) firestorePayload.teamLeadUsername = cleanUser;
      if (technicianTelegramUserId) firestorePayload.teamLeadTelegramUserId = technicianTelegramUserId;
    }

    try {
      await updateDoc(doc(db, 'incidents', incidentId), firestorePayload);

      addToast(
        isTeamMode ? `👥 Đã Giao Nhóm ${effectiveTeamSize} Người` : '👤 Đã Phân Công Tiếp Nhận',
        isTeamMode
          ? `Đã giao cho Trưởng nhóm ${baseName} (nhóm ${effectiveTeamSize} người) — Chờ Trưởng nhóm xác nhận trên Telegram.`
          : inc
          ? `Đã giao sự cố ${inc.deviceName} (${inc.room}) cho ${acceptedBy}.`
          : `Đã phân công sự cố cho ${acceptedBy}.`,
        'info',
        inc?.deviceSn
      );

      const chatId = telegramChatId || localStorage.getItem('DUE_TELEGRAM_CHAT_ID') || '';
      const assignedByLabel = currentUser?.name
        ? `${currentUser.name} (Web DUE)`
        : 'Quản trị viên (Web DUE)';

      const res = await fetch('/api/telegram/assign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: chatId || undefined,
          incidentId,
          incident: inc
            ? {
                ...inc,
                lectureHall: inc.lectureHall || dev?.location.lectureHall || '',
                acceptedBy,
                acceptedAt: nowIso,
                assignmentMode: isTeamMode ? 'team' : 'individual',
                teamSize: effectiveTeamSize,
                teamLeadName: isTeamMode ? baseName : undefined,
                teamLeadUsername: isTeamMode ? cleanUser || undefined : undefined,
                teamMembers: isTeamMode ? cleanTeamMembers : [],
                leaderConfirmed: !isTeamMode
              }
            : undefined,
          technicianName: baseName,
          technicianUsername: cleanUser || undefined,
          technicianTelegramUserId: technicianTelegramUserId || undefined,
          assignedBy: assignedByLabel,
          assignmentMode: isTeamMode ? 'team' : 'individual',
          teamSize: effectiveTeamSize,
          teamMembers: isTeamMode ? cleanTeamMembers : [],
          leaderConfirmed: !isTeamMode
        })
      });

      const resData = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = resData.error || '';
        if (resData.noChatId || !chatId || errMsg.includes('chat not found') || errMsg.includes('TELEGRAM_BOT_TOKEN')) {
          addToast(
            'Đã Phân Công Trên Hệ Thống',
            `Phiếu đã cập nhật phân công. Nhấn vào đây để cấu hình gửi thông báo tới ${TELEGRAM_BOT_DISPLAY_NAME}.`,
            'info',
            inc?.deviceSn,
            () => setIsTelegramModalOpen(true)
          );
        } else {
          addToast(
            'Đã Phân Công Trên Web',
            `Đã cập nhật phân công. (Telegram: ${errMsg})`,
            'warning',
            inc?.deviceSn,
            () => setIsTelegramModalOpen(true)
          );
        }
        return;
      }

      addToast(
        '📣 Đã Đồng Bộ Phân Công Sang Telegram',
        `Bot ${TELEGRAM_BOT_DISPLAY_NAME} đã cập nhật trạng thái & gửi tin nhắn báo tới ${cleanUser ? `@${cleanUser}` : baseName}.`,
        'success',
        inc?.deviceSn
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `incidents/${incidentId}`);
    }
  };

  const handleDeleteIncident = async (incidentId: string) => {
    const inc = incidents.find(i => i.id === incidentId);
    try {
      await deleteDoc(doc(db, 'incidents', incidentId));
      addToast(
        'Đã Xoá Lịch Sử Sửa Chữa',
        inc
          ? `Đã xoá hồ sơ sửa chữa ${inc.deviceName} (${inc.room}).`
          : 'Đã xoá hồ sơ sửa chữa khỏi hệ thống.',
        'info',
        inc?.deviceSn
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `incidents/${incidentId}`);
    }
  };

  const handleDeleteMultipleIncidents = async (incidentIds: string[]) => {
    const uniqueIds = Array.from(new Set(incidentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;
    try {
      await Promise.all(uniqueIds.map(id => deleteDoc(doc(db, 'incidents', id))));
      addToast(
        'Đã Xoá Lịch Sử Sửa Chữa',
        `Đã xoá ${uniqueIds.length} hồ sơ lịch sử sửa chữa khỏi cơ sở dữ liệu.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'incidents');
    }
  };

  const handleDeleteInspection = async (inspectionId: string) => {
    try {
      await deleteDoc(doc(db, 'inspections', inspectionId));
      addToast('Đã Xoá Nhật Ký Kiểm Tra', 'Đã xoá bản ghi kiểm tra định kỳ khỏi lịch sử.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `inspections/${inspectionId}`);
    }
  };

  const handleDeleteReplacement = async (replacementId: string) => {
    try {
      await deleteDoc(doc(db, 'replacements', replacementId));
      addToast('Đã Xoá Nhật Ký Thay Vật Tư', 'Đã xoá bản ghi thay thế linh kiện khỏi lịch sử.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `replacements/${replacementId}`);
    }
  };

  const handleClearMaintenanceHistory = async (inspectionIds: string[], replacementIds: string[]) => {
    const uniqueInsp = Array.from(new Set(inspectionIds.filter(Boolean)));
    const uniqueRep = Array.from(new Set(replacementIds.filter(Boolean)));
    const total = uniqueInsp.length + uniqueRep.length;
    if (total === 0) return;
    try {
      await Promise.all([
        ...uniqueInsp.map(id => deleteDoc(doc(db, 'inspections', id))),
        ...uniqueRep.map(id => deleteDoc(doc(db, 'replacements', id)))
      ]);
      addToast(
        'Đã Xoá Nhật Ký Bảo Trì',
        `Đã xoá ${total} bản ghi lịch sử kiểm tra & thay thế vật tư.`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'maintenance_history');
    }
  };

  const handleUpdateIncidentAi = async (incidentId: string, analysis: AiIncidentAnalysisResult) => {
    const nowIso = new Date().toISOString();
    const aiEvent: RepairHistoryEvent = {
      id: `evt-${Date.now()}-ai`,
      timestamp: nowIso,
      action: 'ai_analyzed',
      actor: 'Hệ thống AI DUE',
      details: `Phân loại: ${analysis.category} (${analysis.confidence}%) · Mức độ: ${analysis.severity}${
        analysis.recommendedTechnician ? ` · Đề xuất KTV: ${analysis.recommendedTechnician.name}` : ''
      }`
    };

    try {
      await updateDoc(
        doc(db, 'incidents', incidentId),
        sanitizeForFirestore({
          aiCategory: analysis.category,
          aiDetectedRoom: analysis.detectedRoom,
          aiDetectedDevice: analysis.detectedDeviceName,
          aiSeverityReason: analysis.severityReason,
          aiConfidence: analysis.confidence,
          aiSuggestedSolution: analysis.suggestedSolution,
          matchedKbIds: analysis.matchedKbIds,
          recommendedTechnician: analysis.recommendedTechnician?.name,
          recommendedTechnicianUsername: analysis.recommendedTechnician?.username,
          recommendationReason: analysis.recommendedTechnician?.reason,
          repairHistory: arrayUnion(aiEvent)
        })
      );

      if (analysis.matchedKbIds.length > 0) {
        Promise.all(
          analysis.matchedKbIds.map((kbId) =>
            updateDoc(doc(db, 'ai_knowledge_base', kbId), {
              usageCount: increment(1),
              updatedAt: nowIso
            }).catch(() => undefined)
          )
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `incidents/${incidentId}`);
    }
  };

  // Knowledge Base CRUD & Training Actions (#6)
  const buildValidKbPayload = (
    entry: Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>,
    opts?: { usageCount?: number; createdAt?: string; updatedAt?: string; createdBy?: string }
  ) => {
    const nowIso = new Date().toISOString();
    const title = (entry.title || 'Quy tắc tri thức AI').trim().slice(0, 200);
    const safeTitle = title.length >= 2 ? title : `${title} DUE`.trim();
    const faultCategory = (entry.faultCategory || 'Khác').trim().slice(0, 120) || 'Khác';
    const deviceCategory = (entry.deviceCategory || 'Thiết bị phòng học').trim().slice(0, 120) || 'Thiết bị phòng học';
    const symptoms = (entry.symptoms || '').trim().slice(0, 1500);
    const keywords = (Array.isArray(entry.keywords) ? entry.keywords : [])
      .map((k) => String(k || '').trim())
      .filter(Boolean)
      .slice(0, 30);
    const validSev = ['low', 'medium', 'high', 'urgent'];
    const severityHint = validSev.includes(entry.severityHint) ? entry.severityHint : 'medium';
    const preferredTechnician = (entry.preferredTechnician || '').trim().slice(0, 120) || undefined;
    const solutionSteps =
      (entry.solutionSteps || '').trim().slice(0, 3000) ||
      'Kiểm tra nguồn điện, dây kết nối và thiết bị tại hiện trường.';
    const sampleReport = (entry.sampleReport || '').trim().slice(0, 600) || undefined;

    return sanitizeForFirestore({
      title: safeTitle,
      faultCategory,
      deviceCategory,
      symptoms,
      keywords,
      severityHint,
      preferredTechnician,
      solutionSteps,
      sampleReport,
      isActive: entry.isActive !== false,
      usageCount: Math.max(0, Math.floor(Number(opts?.usageCount ?? 0) || 0)),
      createdBy: (opts?.createdBy || entry.createdBy || currentUser?.name || 'Quản trị viên DUE').slice(0, 120),
      createdAt: (opts?.createdAt || nowIso).slice(0, 64),
      updatedAt: (opts?.updatedAt || nowIso).slice(0, 64)
    });
  };

  const handleAddKbEntry = async (
    entry: Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>
  ) => {
    const payload = buildValidKbPayload(entry);
    try {
      await addDoc(collection(db, 'ai_knowledge_base'), payload);
      addToast('Đã lưu tri thức AI', `Đã thêm quy tắc "${payload.title}" vào Kho Tri Thức.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ai_knowledge_base');
    }
  };

  const handleUpdateKbEntry = async (id: string, updates: Partial<KnowledgeBaseEntry>) => {
    const nowIso = new Date().toISOString();
    const existing = knowledgeBase.find((k) => k.id === id);
    if (!existing) return;

    const merged = buildValidKbPayload(
      {
        title: updates.title ?? existing.title,
        faultCategory: updates.faultCategory ?? existing.faultCategory,
        deviceCategory: updates.deviceCategory ?? existing.deviceCategory,
        symptoms: updates.symptoms ?? existing.symptoms,
        keywords: updates.keywords ?? existing.keywords,
        severityHint: updates.severityHint ?? existing.severityHint,
        preferredTechnician:
          updates.preferredTechnician !== undefined
            ? updates.preferredTechnician
            : existing.preferredTechnician,
        solutionSteps: updates.solutionSteps ?? existing.solutionSteps,
        sampleReport:
          updates.sampleReport !== undefined ? updates.sampleReport : existing.sampleReport,
        isActive: updates.isActive ?? existing.isActive,
        createdBy: existing.createdBy
      },
      {
        usageCount: updates.usageCount ?? existing.usageCount ?? 0,
        createdBy: existing.createdBy || 'Quản trị viên DUE',
        createdAt: existing.createdAt || nowIso,
        updatedAt: nowIso
      }
    );

    try {
      await setDoc(doc(db, 'ai_knowledge_base', id), merged);
      addToast('Đã cập nhật tri thức AI', `Đã cập nhật quy tắc "${merged.title}".`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ai_knowledge_base/${id}`);
    }
  };

  const handleDeleteKbEntry = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'ai_knowledge_base', id));
      addToast('Đã xóa tri thức', 'Đã xóa mục khỏi Kho Tri Thức AI.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `ai_knowledge_base/${id}`);
    }
  };

  const handleSeedDefaultKb = async (): Promise<number> => {
    const existingTitles = new Set(knowledgeBase.map((k) => k.title.trim().toLowerCase()));
    const toInsert = DEFAULT_KNOWLEDGE_BASE_ENTRIES.filter(
      (item) => !existingTitles.has(item.title.trim().toLowerCase())
    );
    if (toInsert.length === 0) {
      addToast(
        'Kho tri thức đã đầy đủ',
        `Tất cả ${DEFAULT_KNOWLEDGE_BASE_ENTRIES.length} bộ tri thức mẫu DUE đã có sẵn.`,
        'info'
      );
      return 0;
    }

    try {
      await Promise.all(
        toInsert.map((item) =>
          addDoc(collection(db, 'ai_knowledge_base'), buildValidKbPayload(item))
        )
      );
      addToast(
        'Đã nạp Kho Tri Thức mẫu',
        `Đã thêm ${toInsert.length} quy tắc huấn luyện AI vào Firebase.`,
        'success'
      );
      return toInsert.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ai_knowledge_base');
      return 0;
    }
  };

  const handleImportKbEntries = async (
    entries: Array<Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>>
  ): Promise<number> => {
    const existingTitles = new Set(knowledgeBase.map((k) => k.title.trim().toLowerCase()));
    const toInsert = entries.filter(
      (item) => item.title && item.title.trim().length >= 2 && !existingTitles.has(item.title.trim().toLowerCase())
    );
    if (toInsert.length === 0) {
      addToast('Không có quy tắc mới', 'Các quy tắc trong tệp nhập đều đã tồn tại hoặc thiếu tiêu đề.', 'info');
      return 0;
    }

    try {
      await Promise.all(
        toInsert.map((item) =>
          addDoc(collection(db, 'ai_knowledge_base'), buildValidKbPayload(item))
        )
      );
      addToast(
        'Nhập Kho Tri Thức thành công',
        `Đã đồng bộ ${toInsert.length} quy tắc tri thức mới lên Firebase.`,
        'success'
      );
      return toInsert.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'ai_knowledge_base');
      return 0;
    }
  };

  // Functional Units CRUD Handlers (persisted in Firestore settings/functional_units)
  const persistUnitsCatalog = async (nextUnits: FunctionalUnit[], operation: OperationType) => {
    try {
      const cleaned = nextUnits.map(u => sanitizeForFirestore(u));
      await setDoc(doc(db, 'settings', 'functional_units'), {
        items: cleaned,
        updatedAt: new Date().toISOString()
      });
      setUnits(cleaned);
    } catch (err) {
      handleFirestoreError(err, operation, 'settings/functional_units');
      throw err;
    }
  };

  const handleAddUnit = async (draft: FunctionalUnitDraft) => {
    const now = new Date().toISOString();
    const baseId = slugifyUnitId(draft.name);
    const existingIds = new Set(units.map(u => u.id));
    let finalId = baseId;
    let counter = 2;
    while (existingIds.has(finalId)) {
      finalId = `${baseId}-${counter}`;
      counter++;
    }

    const newUnit: FunctionalUnit = {
      id: finalId,
      code: draft.code,
      name: draft.name,
      type: draft.type,
      location: draft.location || '',
      phone: draft.phone || '',
      notes: draft.notes || '',
      isActive: draft.isActive,
      createdAt: now,
      updatedAt: now
    };

    await persistUnitsCatalog([...units, newUnit], OperationType.CREATE);
    addToast(
      'Đã thêm đơn vị mới',
      `Đơn vị "${newUnit.name}" (${newUnit.code}) đã được thêm vào danh mục.`,
      'success'
    );
  };

  const handleUpdateUnit = async (
    id: string,
    draft: FunctionalUnitDraft,
    options?: { syncDevicesFromOldName?: string }
  ) => {
    const now = new Date().toISOString();
    const nextUnits = units.map(unit =>
      unit.id === id
        ? {
            ...unit,
            code: draft.code,
            name: draft.name,
            type: draft.type,
            location: draft.location || '',
            phone: draft.phone || '',
            notes: draft.notes || '',
            isActive: draft.isActive,
            updatedAt: now
          }
        : unit
    );

    await persistUnitsCatalog(nextUnits, OperationType.UPDATE);

    let syncedDeviceCount = 0;
    if (options?.syncDevicesFromOldName) {
      const oldKey = normalizeUnitCompareKey(options.syncDevicesFromOldName);
      const affectedDevices = devices.filter(
        d => normalizeUnitCompareKey(d.location?.faculty || '') === oldKey
      );
      for (const dev of affectedDevices) {
        try {
          await updateDoc(doc(db, 'devices', dev.id), {
            location: {
              ...dev.location,
              faculty: draft.name
            },
            updatedAt: now
          });
          syncedDeviceCount++;
        } catch (err) {
          console.warn(`Failed syncing device ${dev.id} faculty:`, err);
        }
      }
    }

    addToast(
      'Đã cập nhật đơn vị',
      syncedDeviceCount > 0
        ? `Đã cập nhật "${draft.name}" và đồng bộ ${syncedDeviceCount} thiết bị liên quan.`
        : `Thông tin đơn vị "${draft.name}" đã được lưu thành công.`,
      'success'
    );
  };

  const handleDeleteUnit = async (id: string) => {
    const target = units.find(u => u.id === id);
    const nextUnits = units.filter(u => u.id !== id);
    await persistUnitsCatalog(nextUnits, OperationType.DELETE);
    addToast(
      'Đã xóa đơn vị',
      target ? `Đã xóa "${target.name}" khỏi bảng danh mục đơn vị.` : 'Đã xóa đơn vị khỏi danh mục.',
      'info'
    );
  };

  const handleRestoreDefaultUnits = async (): Promise<number> => {
    const existingKeys = new Set(units.map(u => normalizeUnitCompareKey(u.name)));
    const existingIds = new Set(units.map(u => u.id));
    const defaults = buildDefaultFunctionalUnits(FACULTIES);
    const toAdd = defaults.filter(
      d => !existingKeys.has(normalizeUnitCompareKey(d.name)) && !existingIds.has(d.id)
    );
    if (toAdd.length === 0) return 0;

    await persistUnitsCatalog([...units, ...toAdd], OperationType.UPDATE);
    addToast(
      'Đã bổ sung đơn vị mặc định',
      `Đã thêm lại ${toAdd.length} đơn vị chuẩn của Trường ĐH Kinh tế - ĐHĐN.`,
      'success'
    );
    return toAdd.length;
  };

  // Campus Areas CRUD Handlers (persisted in Firestore settings/campus_areas)
  const persistAreasCatalog = async (nextAreas: CampusArea[], operation: OperationType) => {
    try {
      const cleaned = nextAreas.map(a => sanitizeForFirestore(a));
      await setDoc(doc(db, 'settings', 'campus_areas'), {
        items: cleaned,
        updatedAt: new Date().toISOString()
      });
      setAreas(cleaned);
    } catch (err) {
      handleFirestoreError(err, operation, 'settings/campus_areas');
      throw err;
    }
  };

  const handleAddArea = async (draft: CampusAreaDraft) => {
    const now = new Date().toISOString();
    const baseId = slugifyAreaId(draft.name);
    const existingIds = new Set(areas.map(a => a.id));
    let finalId = baseId;
    let counter = 2;
    while (existingIds.has(finalId)) {
      finalId = `${baseId}-${counter}`;
      counter++;
    }

    const newArea: CampusArea = {
      id: finalId,
      code: draft.code,
      name: draft.name,
      type: draft.type,
      floors: draft.floors || '',
      description: draft.description || '',
      isActive: draft.isActive,
      createdAt: now,
      updatedAt: now
    };

    await persistAreasCatalog([...areas, newArea], OperationType.CREATE);
    addToast(
      'Đã thêm khu vực mới',
      `Khu vực "${newArea.name}" (${newArea.code}) đã được thêm vào danh mục.`,
      'success'
    );
  };

  const handleUpdateArea = async (
    id: string,
    draft: CampusAreaDraft,
    options?: { syncDevicesFromOldName?: string }
  ) => {
    const now = new Date().toISOString();
    const nextAreas = areas.map(area =>
      area.id === id
        ? {
            ...area,
            code: draft.code,
            name: draft.name,
            type: draft.type,
            floors: draft.floors || '',
            description: draft.description || '',
            isActive: draft.isActive,
            updatedAt: now
          }
        : area
    );

    await persistAreasCatalog(nextAreas, OperationType.UPDATE);

    let syncedDeviceCount = 0;
    if (options?.syncDevicesFromOldName) {
      const oldKey = normalizeAreaCompareKey(options.syncDevicesFromOldName);
      const affectedDevices = devices.filter(
        d => normalizeAreaCompareKey(d.location?.lectureHall || '') === oldKey
      );
      for (const dev of affectedDevices) {
        try {
          await updateDoc(doc(db, 'devices', dev.id), {
            location: {
              ...dev.location,
              lectureHall: draft.name
            },
            updatedAt: now
          });
          syncedDeviceCount++;
        } catch (err) {
          console.warn(`Failed syncing device ${dev.id} lectureHall:`, err);
        }
      }
    }

    addToast(
      'Đã cập nhật khu vực',
      syncedDeviceCount > 0
        ? `Đã cập nhật "${draft.name}" và đồng bộ ${syncedDeviceCount} thiết bị liên quan.`
        : `Thông tin khu vực "${draft.name}" đã được lưu thành công.`,
      'success'
    );
  };

  const handleDeleteArea = async (id: string) => {
    const target = areas.find(a => a.id === id);
    const nextAreas = areas.filter(a => a.id !== id);
    await persistAreasCatalog(nextAreas, OperationType.DELETE);
    addToast(
      'Đã xóa khu vực',
      target ? `Đã xóa "${target.name}" khỏi bảng danh mục khu vực.` : 'Đã xóa khu vực khỏi danh mục.',
      'info'
    );
  };

  const handleRestoreDefaultAreas = async (): Promise<number> => {
    const existingKeys = new Set(areas.map(a => normalizeAreaCompareKey(a.name)));
    const existingIds = new Set(areas.map(a => a.id));
    const defaults = buildDefaultCampusAreas(LECTURE_HALLS, DEFAULT_FUNCTIONAL_ZONES);
    const toAdd = defaults.filter(
      d => !existingKeys.has(normalizeAreaCompareKey(d.name)) && !existingIds.has(d.id)
    );
    if (toAdd.length === 0) return 0;

    await persistAreasCatalog([...areas, ...toAdd], OperationType.UPDATE);
    addToast(
      'Đã bổ sung khu vực mặc định',
      `Đã thêm lại ${toAdd.length} khu giảng đường và khu chức năng chuẩn.`,
      'success'
    );
    return toAdd.length;
  };



  // Camera QR Scanner Trigger
  const handleOpenScannerWithCallback = (callback: (sn: string) => void) => {
    setScannerCallback(() => callback);
    setIsScannerOpen(true);
  };

  // Open QR Generator Modal
  const handleOpenQRGenerator = (device: Device) => {
    setSelectedQRDevice(device);
    setIsQRGenOpen(true);
  };

  // Public zero-login Scan-and-Chat quick fault reporting view
  if (publicReportRoom) {
    return (
      <PublicRoomReportView
        room={publicReportRoom.room}
        lectureHall={publicReportRoom.lectureHall}
        faculty={publicReportRoom.faculty}
        roomType={publicReportRoom.roomType}
        initialCode={publicReportRoom.initialCode}
        units={units}
        areas={areas}
        onExitToApp={() => {
          setPublicReportRoom(null);
          if (typeof window !== 'undefined') {
            const cleanUrl = window.location.pathname;
            window.history.replaceState({}, '', cleanUrl);
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-100/70 font-sans text-slate-800 antialiased selection:bg-blue-600 selection:text-white">
      
      {/* Toast Floating Container */}
      <ToastContainer
        toasts={toasts}
        onDismiss={handleDismissToast}
        onClearAll={handleClearAllToasts}
      />

      {/* Top Header */}
      <Header
        currentUser={currentUser}
        onLogout={() => {
          fetch('/api/auth/logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'X-Requested-With': 'XMLHttpRequest',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
            }
          }).catch(() => {});
          setAuthToken(null);
          setCurrentUser(null);
          addToast('Đã đăng xuất', 'Bạn đã đăng xuất khỏi hệ thống.', 'info');
        }}
        isInstallable={isInstallable}
        onInstallApp={handleInstallApp}
        onOpenQuickScan={() => handleOpenScannerWithCallback((scannedValue) => {
          const parsed = parseScannedQrPayload(scannedValue);
          if (parsed.type === 'room') {
            setActiveTab('maintenance');
            addToast(
              'Quét mã phòng học thành công',
              `Đã nhận diện ${parsed.value}${parsed.lectureHall ? ` (${parsed.lectureHall})` : ''}. Vui lòng chọn thiết bị trong mục Báo cáo sự cố.`,
              'success'
            );
            return;
          }

          const sn = parsed.value;
          const dev = devices.find(d => d.serialNumber.toLowerCase() === sn.toLowerCase() || d.id === sn);
          if (dev) {
            setSelectedInventoryDevice(dev);
            setActiveTab('inventory');
            addToast(
              'Quét kiểm kê thành công', 
              `Đã truy xuất nguồn gốc & hành trình thiết bị: ${dev.name} (SN: ${dev.serialNumber})`, 
              'success', 
              dev.serialNumber
            );
          } else {
            const normRoom = normalizeRoomName(sn);
            const hasRoomDevices = devices.some(d => d.location.room && normalizeRoomName(d.location.room) === normRoom);

            if (hasRoomDevices) {
              setActiveTab('maintenance');
              addToast(
                'Quét mã phòng thành công', 
                `Đã phát hiện phòng học: "${sn}". Hãy mở tab Báo sự cố để chọn thiết bị trong phòng này.`, 
                'success'
              );
            } else {
              addToast('Mã SN chưa có', `Đã quét được SN ${sn}. Bạn có thể thêm thiết bị mới.`, 'info', sn);
              setActiveTab('devices');
            }
          }
        })}
        toastCount={toasts.length}
        onTriggerTestToast={handleTriggerTestToast}
        onOpenAdminProfile={() => setIsAdminProfileOpen(true)}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        onOpenChatbot={() => setIsChatbotOpen(true)}
        telegramChatId={telegramChatId}
        onOpenTelegramConfig={() => setIsTelegramModalOpen(true)}
      />

      {/* Main Container */}
      {isRestoringSession ? (
        <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-slate-50">
          <div className="flex flex-col items-center gap-3 text-slate-500">
            <div className="h-8 w-8 rounded-full border-2 border-slate-300 border-t-blue-600 animate-spin" />
            <p className="text-xs font-semibold">Đang kiểm tra phiên đăng nhập...</p>
          </div>
        </div>
      ) : !currentUser ? (
        <LoginForm
          faculties={facultyOptions}
          onLoginSuccess={(u, token) => {
            setAuthToken(token);
            setCurrentUser(u);
            addToast('Đăng nhập thành công', `Xin chào ${u.username || u.name}!`, 'success');
          }}
          onOpenQuickReport={() => {
            setPublicReportRoom({ room: '', lectureHall: '' });
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', `${window.location.pathname}?quickReport=1`);
            }
          }}
        />
      ) : (
        <div className="mx-auto w-full max-w-[1600px] px-3 sm:px-5 lg:px-6 py-4 sm:py-5 flex flex-col lg:flex-row items-start gap-4 xl:gap-6">
          
          {/* Vertical Sidebar Navigation */}
          <Sidebar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            currentUser={currentUser}
            isOpen={isSidebarOpen}
            setIsOpen={setIsSidebarOpen}
            onOpenAdminProfile={() => setIsAdminProfileOpen(true)}
            onOpenChatbot={() => setIsChatbotOpen(true)}
          />

          {/* Main Content Area */}
          <main className="flex-1 min-w-0 w-full">
            {activeTab === 'devices' && (
              <DeviceManagement
                devices={devices}
                faculties={facultyOptions}
                lectureHalls={areaOptions}
                currentUser={currentUser}
                onAddDevice={handleAddDevice}
                onUpdateDevice={handleUpdateDevice}
                onDeleteDevice={handleDeleteDevice}
                onOpenScanner={handleOpenScannerWithCallback}
                onOpenQRGenerator={handleOpenQRGenerator}
                onOpenBatchQRPrint={() => setIsBatchQRPrintOpen(true)}
                onOpenRoomQRPrint={() => setIsRoomQRPrintOpen(true)}
                onImportDevices={handleImportDevices}
                onDeleteMultipleDevices={handleDeleteMultipleDevices}
                onTransferDevice={(device) => {
                  setSelectedTransferDeviceId(device.id);
                  setActiveTab('transfers');
                }}
              />
            )}

            {activeTab === 'units' && currentUser?.role !== 'staff' && (
              <UnitManagement
                units={units}
                devices={devices}
                onAddUnit={handleAddUnit}
                onUpdateUnit={handleUpdateUnit}
                onDeleteUnit={handleDeleteUnit}
                onRestoreDefaultUnits={handleRestoreDefaultUnits}
              />
            )}

            {activeTab === 'areas' && currentUser?.role !== 'staff' && (
              <AreaManagement
                areas={areas}
                devices={devices}
                onAddArea={handleAddArea}
                onUpdateArea={handleUpdateArea}
                onDeleteArea={handleDeleteArea}
                onRestoreDefaultAreas={handleRestoreDefaultAreas}
              />
            )}

            {(activeTab === 'incidents' || activeTab === 'knowledge_base') && (
              <IncidentCenter
                devices={devices}
                incidents={incidents}
                inspections={inspections}
                replacements={replacements}
                knowledgeBase={knowledgeBase}
                telegramTeamMembers={telegramTeamMembers}
                currentUser={currentUser}
                forcedSubTab={activeTab === 'knowledge_base' ? 'knowledge_base' : undefined}
                onSubTabChange={(nextSubTab) => {
                  if (nextSubTab === 'knowledge_base' && activeTab !== 'knowledge_base') {
                    setActiveTab('knowledge_base');
                  } else if (nextSubTab !== 'knowledge_base' && activeTab === 'knowledge_base') {
                    setActiveTab('incidents');
                  }
                }}
                onAddIncident={handleAddIncident}
                onAcceptIncident={handleAcceptIncident}
                onAssignIncident={handleAssignIncident}
                onResolveIncident={handleResolveIncident}
                onDeleteIncident={handleDeleteIncident}
                onDeleteMultipleIncidents={handleDeleteMultipleIncidents}
                onUpdateIncidentAi={handleUpdateIncidentAi}
                onAddKbEntry={handleAddKbEntry}
                onUpdateKbEntry={handleUpdateKbEntry}
                onDeleteKbEntry={handleDeleteKbEntry}
                onSeedDefaultKb={handleSeedDefaultKb}
                onImportKbEntries={handleImportKbEntries}
              />
            )}

            {activeTab === 'maintenance' && (
              currentUser?.role === 'staff' ? (
                <StaffChatbotPortal
                  currentUser={currentUser}
                  devices={devices}
                  incidents={incidents}
                  onAddIncident={handleAddIncident}
                  onOpenTelegramModal={() => setIsTelegramModalOpen(true)}
                  telegramChatId={telegramChatId}
                  onAddToast={addToast}
                />
              ) : (
                <MaintenanceForm
                  devices={devices}
                  inspections={inspections}
                  replacements={replacements}
                  incidents={incidents}
                  currentUser={currentUser}
                  onAddInspection={handleAddInspection}
                  onAddReplacement={handleAddReplacement}
                  onAddIncident={handleAddIncident}
                  onResolveIncident={handleResolveIncident}
                  onAcceptIncident={handleAcceptIncident}
                  onAssignIncident={handleAssignIncident}
                  onDeleteInspection={handleDeleteInspection}
                  onDeleteReplacement={handleDeleteReplacement}
                  onClearMaintenanceHistory={handleClearMaintenanceHistory}
                  telegramTeamMembers={telegramTeamMembers}
                  onOpenScanner={handleOpenScannerWithCallback}
                  onOpenRoomQRPrint={() => setIsRoomQRPrintOpen(true)}
                  onOpenTelegramConfig={() => setIsTelegramModalOpen(true)}
                  onReturnToDevices={() => setActiveTab('devices')}
                />
              )
            )}

            {activeTab === 'transfers' && (
              <DeviceTransferManagement
                devices={devices}
                transfers={transfers}
                faculties={facultyOptions}
                lectureHalls={areaOptions}
                currentUser={currentUser}
                onAddTransfer={handleAddTransfer}
                onOpenScanner={handleOpenScannerWithCallback}
                initialSelectedDeviceId={selectedTransferDeviceId}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsDashboard
                devices={devices}
                inspections={inspections}
                replacements={replacements}
                incidents={incidents}
              />
            )}

            {activeTab === 'inventory' && (
              <DeviceInventory
                devices={devices}
                transfers={transfers}
                inventories={inventories}
                faculties={facultyOptions}
                currentUser={currentUser}
                onAddInventory={handleAddInventory}
                onUpdateDeviceStatus={handleUpdateDeviceStatus}
                onOpenScanner={handleOpenScannerWithCallback}
                onAddToast={addToast}
                selectedDeviceFromApp={selectedInventoryDevice}
                onSelectDeviceFromApp={setSelectedInventoryDevice}
              />
            )}

            {activeTab === 'users' && currentUser?.role === 'admin' && (
              <UserManagement
                currentUser={currentUser}
                authToken={authToken}
                faculties={facultyOptions}
                onAddToast={addToast}
              />
            )}
          </main>
        </div>
      )}

      {/* Camera QR Scanner Modal */}
      <QRScannerModal
        isOpen={isScannerOpen}
        onClose={() => {
          setIsScannerOpen(false);
          setScannerCallback(null);
        }}
        onScanSuccess={(scannedText) => {
          if (scannerCallback) {
            scannerCallback(scannedText);
          }
        }}
      />

      {/* QR Code Printable Tag Generator Modal */}
      <QRGeneratorModal
        isOpen={isQRGenOpen}
        onClose={() => {
          setIsQRGenOpen(false);
          setSelectedQRDevice(null);
        }}
        device={selectedQRDevice}
      />

      {/* Batch QR Code A4 Page Printer Modal */}
      <BatchQRPrintModal
        isOpen={isBatchQRPrintOpen}
        onClose={() => setIsBatchQRPrintOpen(false)}
        devices={devices}
        lectureHalls={areaOptions}
      />

      {/* Classroom & Department QR Code Batch Printer Modal */}
      <RoomQRPrintModal
        isOpen={isRoomQRPrintOpen}
        onClose={() => setIsRoomQRPrintOpen(false)}
        devices={devices}
        units={units}
        areas={areas}
        faculties={facultyOptions}
      />

      {/* Admin Profile Settings Modal */}
      {currentUser && (
        <AdminProfileModal
          isOpen={isAdminProfileOpen}
          onClose={() => setIsAdminProfileOpen(false)}
          currentUser={currentUser}
          authToken={authToken}
          onUpdateUser={(updated, nextToken) => {
            setCurrentUser(updated);
            if (nextToken) setAuthToken(nextToken);
          }}
          onAddToast={addToast}
        />
      )}

      {/* Quick AI Chatbot for User Accounts */}
      {currentUser && currentUser.role !== 'staff' && (
        <QuickChatbot
          currentUser={currentUser}
          devices={devices}
          onAddIncident={handleAddIncident}
          isOpenExternal={isChatbotOpen}
          onCloseExternal={() => setIsChatbotOpen(false)}
          onOpenTelegramConfig={() => setIsTelegramModalOpen(true)}
        />
      )}

      {/* Telegram Bot Setup Modal */}
      <TelegramConfigModal
        isOpen={isTelegramModalOpen}
        onClose={() => setIsTelegramModalOpen(false)}
        currentChatId={telegramChatId}
        teamMembers={telegramTeamMembers}
        onTeamMembersChanged={(members) => setTelegramTeamMembers(members)}
        onSaved={(newChatId) => {
          setTelegramChatId(newChatId);
          addToast(
            '✅ Đã Kết Nối Telegram',
            `Đã lưu Chat ID [${newChatId}] thành công. Mọi sự cố phòng học sẽ gửi tức thì tới ${TELEGRAM_BOT_DISPLAY_NAME}!`,
            'success'
          );
        }}
      />

    </div>
  );
}

