export type UserRole = 'admin' | 'technician' | 'staff';

export interface User {
  id: string;
  username?: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  avatar?: string;
}

export type FunctionalUnitType = 'phong' | 'khoa' | 'trung_tam' | 'vien' | 'khac';

export interface FunctionalUnit {
  id: string;
  code: string;
  name: string;
  type: FunctionalUnitType;
  location?: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CampusAreaType = 'lecture_hall' | 'functional_zone';

export interface CampusArea {
  id: string;
  code: string;
  name: string;
  type: CampusAreaType;
  floors?: string;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DeviceStatus = 'active' | 'maintenance_needed' | 'damaged' | 'decommissioned' | 'spare';

export type DeviceCategory = string;

export interface DeviceLocation {
  faculty: string;       // Khoa (e.g. Khoa CNTT, Khoa Điện)
  lectureHall: string;   // Giảng đường (e.g. Tòa A, Tòa B)
  room: string;          // Phòng (e.g. Phòng A101, Lab 02)
}

export interface HardwareComponentLink {
  cpu?: string;
  ram?: string;
  mainboard?: string;
  storage?: string;
  biosSerial?: string;
  hostname?: string;
  gpu?: string;
  os?: string;
  hardwareFingerprint?: string;
  linkedAssetCode?: string;
  collectionMethod?: 'probe_push' | 'clipboard_paste' | 'script_import' | 'browser_partial' | 'manual';
  lastSyncedAt?: string;
}

export interface Device {
  id: string;
  serialNumber: string;  // Mã SN / Mã tài sản thiết bị
  name: string;          // Tên thiết bị
  category: DeviceCategory;
  location: DeviceLocation;
  status: DeviceStatus;
  purchaseDate: string;  // YYYY-MM-DD
  warrantyUntil: string; // YYYY-MM-DD
  supplier: string;      // Nhà cung cấp
  nextMaintenanceDate?: string; // Hạn bảo trì định kỳ tiếp theo (YYYY-MM-DD)
  notes?: string;
  specs?: string;        // Thông số kỹ thuật thiết bị
  assignedUser?: string; // Người sử dụng thiết bị (Máy tính, Máy in, Máy scan...)
  hardwareProfile?: HardwareComponentLink; // Cấu hình phần cứng máy tính liên kết với mã tài sản
  createdAt: string;
  updatedAt: string;
}

export type InspectionResult = 'passed' | 'warning' | 'failed';

export interface InspectionRecord {
  id: string;
  deviceId: string;
  deviceSn: string;
  deviceName: string;
  inspectorName: string;
  inspectionDate: string; // YYYY-MM-DD
  result: InspectionResult;
  checkPower: boolean;
  checkDisplayAudio: boolean;
  checkConnections: boolean;
  checkCleaningFan: boolean;
  notes: string;
  actionRequired?: string;
}

export type PartCondition = 'new' | 'refurbished' | 'spare';

export interface PartReplacementRecord {
  id: string;
  deviceId: string;
  deviceSn: string;
  deviceName: string;
  partName: string;          // Tên vật tư / linh kiện thay thế
  partCondition: PartCondition; // Mới / Tái chế
  cost: number;              // Chi phí VNĐ
  quantity: number;
  replacedBy: string;        // Kỹ thuật viên thực hiện
  replacementDate: string;   // YYYY-MM-DD
  reason: string;            // Lý do thay thế
  warrantyMonths: number;    // Thời gian bảo hành linh kiện (tháng)
}

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'urgent';
export type IncidentStatus = 'open' | 'in_progress' | 'resolved';

export type RepairHistoryAction =
  | 'created'
  | 'ai_analyzed'
  | 'assigned'
  | 'accepted'
  | 'in_progress'
  | 'part_replaced'
  | 'resolved'
  | 'note';

export interface RepairHistoryEvent {
  id: string;
  timestamp: string;
  action: RepairHistoryAction;
  actor: string;
  details: string;
  status?: IncidentStatus;
}

export interface IncidentReport {
  id: string;
  deviceId: string;
  deviceSn: string;
  deviceName: string;
  reporterName: string;
  faculty: string;
  lectureHall?: string;
  room: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  faultCondition?: string;
  description: string;
  roomType?: 'classroom' | 'department';
  assignedUser?: string;
  reportedAt: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  acceptedBy?: string;
  acceptedAt?: string;
  acceptanceNotes?: string;
  responderName?: string;
  // Team / Group assignment (2, 4, 6+ members with 1 Team Leader)
  assignmentMode?: 'individual' | 'team';
  teamSize?: number;
  teamLeadName?: string;
  teamLeadUsername?: string;
  teamLeadTelegramUserId?: string;
  teamMembers?: string[];
  leaderConfirmed?: boolean;
  leaderConfirmedAt?: string;
  telegramBot?: string;
  telegramSent?: boolean;
  telegramMessageId?: number;
  telegramChatId?: string;
  // AI Triage, Technician Recommendation & Repair Lifecycle History
  aiCategory?: string;
  aiDetectedRoom?: string;
  aiDetectedDevice?: string;
  aiSeverityReason?: string;
  aiConfidence?: number;
  aiSuggestedSolution?: string;
  matchedKbIds?: string[];
  recommendedTechnician?: string;
  recommendedTechnicianUsername?: string;
  recommendationReason?: string;
  repairHistory?: RepairHistoryEvent[];
}

export interface KnowledgeBaseEntry {
  id: string;
  title: string;
  faultCategory: string;
  deviceCategory: string;
  symptoms: string;
  keywords: string[];
  severityHint: IncidentSeverity;
  preferredTechnician?: string;
  solutionSteps: string;
  sampleReport?: string;
  isActive: boolean;
  usageCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiTechnicianSuggestion {
  name: string;
  username?: string;
  telegramUserId?: string;
  reason: string;
  activeWorkload: number;
  resolvedSimilarCount: number;
  matchScore: number;
}

export interface AiIncidentAnalysisResult {
  category: string;
  detectedRoom: string;
  detectedLectureHall: string;
  detectedFaculty: string;
  detectedDeviceId: string;
  detectedDeviceName: string;
  detectedDeviceSn: string;
  severity: IncidentSeverity;
  severityReason: string;
  confidence: number;
  summary: string;
  suggestedSolution: string;
  matchedKbIds: string[];
  matchedKbTitles: string[];
  recommendedTechnician: AiTechnicianSuggestion | null;
  alternativeTechnicians: AiTechnicianSuggestion[];
}

export interface KnowledgeBaseDraft {
  title: string;
  faultCategory: string;
  deviceCategory: string;
  symptoms: string;
  keywords: string[];
  severityHint: IncidentSeverity;
  preferredTechnician?: string;
  solutionSteps: string;
  sampleReport?: string;
}

export interface KbEvaluationItemResult {
  kbId: string;
  kbTitle: string;
  sampleReport: string;
  expectedCategory: string;
  predictedCategory: string;
  expectedSeverity: IncidentSeverity;
  predictedSeverity: IncidentSeverity;
  categoryMatched: boolean;
  severityMatched: boolean;
  kbGrounded: boolean;
  confidence: number;
}

export interface KbEvaluationSummary {
  totalTested: number;
  categoryMatches: number;
  severityMatches: number;
  kbGroundMatches: number;
  categoryAccuracy: number;
  severityAccuracy: number;
  results: KbEvaluationItemResult[];
}

export type { TelegramTeamMember } from './lib/telegramRoomQr';



export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  type: ToastType;
  timestamp: string;
  deviceSn?: string;
  onClick?: () => void;
}

export type DeviceTransferType = 'transfer' | 'recall';

export interface DeviceTransferRecord {
  id: string;
  deviceId: string;
  deviceSn: string;
  deviceName: string;
  type: DeviceTransferType; // 'transfer': Điều chuyển | 'recall': Thu hồi
  fromLocation: DeviceLocation;
  toLocation: DeviceLocation;
  reason: string;
  transferDate: string; // YYYY-MM-DD
  performedBy: string; // Người thực hiện / Bàn giao
  receiverName?: string; // Người / Đơn vị tiếp nhận
  documentNumber?: string; // Số biên bản / Quyết định
  conditionAtTransfer?: string; // Tình trạng thiết bị
  notes?: string;
  createdAt: string;
}

export interface DeviceInventoryRecord {
  id: string;
  deviceId: string;
  deviceSn: string;
  deviceName: string;
  inventoryDate: string; // YYYY-MM-DD
  auditorName: string;   // Người thực hiện kiểm kê
  status: DeviceStatus;  // Tình trạng thực tế
  locationStatus: 'matched' | 'mismatched'; // Trạng thái vị trí thực tế so với hệ thống ('matched': Khớp, 'mismatched': Lệch)
  actualLocation?: DeviceLocation; // Vị trí thực tế nếu bị lệch
  notes: string;
  createdAt: string;
}

