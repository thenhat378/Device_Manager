import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid
} from 'recharts';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  FileJson,
  FlaskConical,
  History,
  LayoutDashboard,
  Loader2,
  Mic,
  MicOff,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wand2,
  Wrench,
  X
} from 'lucide-react';
import {
  AiIncidentAnalysisResult,
  Device,
  IncidentReport,
  IncidentSeverity,
  IncidentStatus,
  InspectionRecord,
  KbEvaluationSummary,
  KnowledgeBaseDraft,
  KnowledgeBaseEntry,
  PartReplacementRecord,
  RepairHistoryEvent,
  TelegramTeamMember,
  User
} from '../types';
import { AI_FAULT_CATEGORIES, DEFAULT_KNOWLEDGE_BASE_ENTRIES } from '../data/knowledgeBaseDefaults';
import { INITIAL_USERS, LECTURE_HALLS } from '../data/mockData';
import {
  formatDateTimeVN,
  formatDurationDetailed,
  formatDurationFromMs,
  getDurationMs,
  getIncidentAcceptanceInfo
} from '../lib/incidentTime';

interface IncidentCenterProps {
  devices: Device[];
  incidents: IncidentReport[];
  inspections: InspectionRecord[];
  replacements: PartReplacementRecord[];
  knowledgeBase: KnowledgeBaseEntry[];
  telegramTeamMembers: TelegramTeamMember[];
  currentUser: User | null;
  forcedSubTab?: CenterSubTab;
  onSubTabChange?: (next: CenterSubTab) => void;
  onAddIncident: (
    report: Omit<IncidentReport, 'id' | 'reportedAt' | 'status'>
  ) => Promise<string | void>;
  onAcceptIncident: (incidentId: string, acceptanceNotes?: string) => Promise<void> | void;
  onAssignIncident: (
    incidentId: string,
    technicianName: string,
    technicianUsername?: string,
    technicianTelegramUserId?: string,
    teamOptions?: {
      assignmentMode: 'individual' | 'team';
      teamSize?: number;
      teamMembers?: string[];
    }
  ) => Promise<void> | void;
  onResolveIncident: (incidentId: string, resolutionNotes: string) => Promise<void> | void;
  onDeleteIncident?: (incidentId: string) => Promise<void> | void;
  onDeleteMultipleIncidents?: (incidentIds: string[]) => Promise<void> | void;
  onUpdateIncidentAi: (incidentId: string, analysis: AiIncidentAnalysisResult) => Promise<void>;
  onAddKbEntry: (
    entry: Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>
  ) => Promise<void>;
  onUpdateKbEntry: (id: string, updates: Partial<KnowledgeBaseEntry>) => Promise<void>;
  onDeleteKbEntry: (id: string) => Promise<void>;
  onSeedDefaultKb: () => Promise<number>;
  onImportKbEntries: (
    entries: Array<Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>>
  ) => Promise<number>;
}

export type CenterSubTab = 'dashboard' | 'create_ai' | 'history' | 'knowledge_base';

const SEVERITY_META: Record<
  IncidentSeverity,
  { label: string; textClass: string; bgClass: string; dotColor: string }
> = {
  low: {
    label: 'Thấp',
    textClass: 'text-slate-700',
    bgClass: 'bg-slate-100',
    dotColor: '#64748b'
  },
  medium: {
    label: 'Trung bình',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
    dotColor: '#d97706'
  },
  high: {
    label: 'Cao',
    textClass: 'text-orange-700',
    bgClass: 'bg-orange-50',
    dotColor: '#ea580c'
  },
  urgent: {
    label: 'Khẩn cấp',
    textClass: 'text-rose-700',
    bgClass: 'bg-rose-50',
    dotColor: '#dc2626'
  }
};

const STATUS_META: Record<IncidentStatus, { label: string; textClass: string }> = {
  open: { label: 'Chờ tiếp nhận', textClass: 'text-rose-600' },
  in_progress: { label: 'Đang xử lý', textClass: 'text-amber-600' },
  resolved: { label: 'Đã khắc phục', textClass: 'text-emerald-600' }
};

const SAMPLE_FAULT_REPORTS = [
  {
    label: 'Máy chiếu A302',
    text: 'Phòng A302 máy chiếu bật không lên nguồn, đèn báo đỏ nhấp nháy liên tục, lớp sắp bắt đầu giảng.'
  },
  {
    label: 'Cáp HDMI D201',
    text: 'Tại phòng D201 giảng viên cắm dây HDMI vào laptop nhưng màn chiếu báo No Signal, cáp có dấu hiệu lỏng đầu cắm.'
  },
  {
    label: 'Micro H101',
    text: 'Micro không dây phòng H101 bị mất tiếng hoàn toàn và có tiếng hú rè lớn trên loa giảng đường.'
  },
  {
    label: 'Điện C105 (Khẩn)',
    text: 'Khẩn cấp: Ổ cắm bàn giáo viên phòng C105 có mùi khét và nhảy aptomat làm mất điện toàn phòng.'
  },
  {
    label: 'Điều hòa E204',
    text: 'Điều hòa phòng E204 chạy quạt nhưng không mát và rỉ nước xuống khu vực bục giảng.'
  }
];

function buildEffectiveTimeline(inc: IncidentReport): RepairHistoryEvent[] {
  if (Array.isArray(inc.repairHistory) && inc.repairHistory.length > 0) {
    return [...inc.repairHistory].sort(
      (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
  }
  const events: RepairHistoryEvent[] = [
    {
      id: `${inc.id}-created`,
      timestamp: inc.reportedAt,
      action: 'created',
      actor: inc.reporterName || 'Người báo cáo',
      details: `Tạo phiếu báo sự cố cho ${inc.deviceName} tại ${inc.room}: ${inc.description}`,
      status: 'open'
    }
  ];
  if (inc.aiCategory) {
    events.push({
      id: `${inc.id}-ai`,
      timestamp: inc.reportedAt,
      action: 'ai_analyzed',
      actor: 'Hệ thống AI DUE',
      details: `Phân loại: ${inc.aiCategory}${inc.recommendedTechnician ? ` · Đề xuất KTV: ${inc.recommendedTechnician}` : ''}`
    });
  }
  if (inc.acceptedAt || inc.acceptedBy) {
    events.push({
      id: `${inc.id}-accepted`,
      timestamp: inc.acceptedAt || inc.reportedAt,
      action: 'accepted',
      actor: inc.acceptedBy || 'Kỹ thuật viên',
      details: inc.acceptanceNotes || 'Tiếp nhận xử lý sự cố tại hiện trường',
      status: 'in_progress'
    });
  }
  if (inc.status === 'resolved' && inc.resolvedAt) {
    events.push({
      id: `${inc.id}-resolved`,
      timestamp: inc.resolvedAt,
      action: 'resolved',
      actor: inc.responderName || inc.acceptedBy || 'Kỹ thuật viên',
      details: inc.resolutionNotes || 'Đã khắc phục xong sự cố',
      status: 'resolved'
    });
  }
  return events;
}

const ACTION_LABELS: Record<RepairHistoryEvent['action'], string> = {
  created: 'Tiếp nhận báo hỏng',
  ai_analyzed: 'AI phân loại & đề xuất',
  assigned: 'Phân công kỹ thuật viên',
  accepted: 'Kỹ thuật viên tiếp nhận',
  in_progress: 'Đang kiểm tra sửa chữa',
  part_replaced: 'Thay thế linh kiện',
  resolved: 'Hoàn tất khắc phục',
  note: 'Ghi chú xử lý'
};

export const IncidentCenter: React.FC<IncidentCenterProps> = ({
  devices,
  incidents,
  inspections,
  replacements,
  knowledgeBase,
  telegramTeamMembers,
  currentUser,
  forcedSubTab,
  onSubTabChange,
  onAddIncident,
  onAcceptIncident,
  onAssignIncident,
  onResolveIncident,
  onDeleteIncident,
  onDeleteMultipleIncidents,
  onUpdateIncidentAi,
  onAddKbEntry,
  onUpdateKbEntry,
  onDeleteKbEntry,
  onSeedDefaultKb,
  onImportKbEntries
}) => {
  const [subTab, setSubTab] = useState<CenterSubTab>(forcedSubTab || 'dashboard');

  useEffect(() => {
    if (forcedSubTab) {
      setSubTab(forcedSubTab);
    }
  }, [forcedSubTab]);

  const switchSubTab = (next: CenterSubTab) => {
    setSubTab(next);
    onSubTabChange?.(next);
  };

  // --- Dashboard Filters & Inline Modals State ---
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | IncidentSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [dashboardNotice, setDashboardNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Assign Technician / Team Modal
  const [assignModalIncident, setAssignModalIncident] = useState<IncidentReport | null>(null);
  const [customTechName, setCustomTechName] = useState('');
  const [customTechUsername, setCustomTechUsername] = useState('');
  const [assignLeaderTelegramId, setAssignLeaderTelegramId] = useState('');
  const [assignMode, setAssignMode] = useState<'individual' | 'team'>('individual');
  const [assignTeamSize, setAssignTeamSize] = useState<number>(4);
  const [assignSelectedMembers, setAssignSelectedMembers] = useState<string[]>([]);
  const [assignExtraMembersText, setAssignExtraMembersText] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);

  // Resolve Incident Modal (with optional Save to KB)
  const [resolveModalIncident, setResolveModalIncident] = useState<IncidentReport | null>(null);
  const [resolveNotes, setResolveNotes] = useState('');
  const [saveToKbOnResolve, setSaveToKbOnResolve] = useState(false);
  const [resolveBusy, setResolveBusy] = useState(false);

  // Timeline Drawer Modal
  const [timelineIncident, setTimelineIncident] = useState<IncidentReport | null>(null);

  // Delete Repair History Confirmation Modal
  const [deleteHistoryConfirm, setDeleteHistoryConfirm] = useState<{
    mode: 'single' | 'bulk';
    ids: string[];
    title: string;
    subtitle: string;
  } | null>(null);
  const [deletingHistory, setDeletingHistory] = useState(false);

  // Technician job table expand/collapse state & live ticker for in-progress durations
  const [collapsedTechs, setCollapsedTechs] = useState<Record<string, boolean>>({});
  const [nowIso, setNowIso] = useState<string>(() => new Date().toISOString());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowIso(new Date().toISOString());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // --- AI Ticket Creation State ---
  const [rawFaultText, setRawFaultText] = useState('');
  const [roomHint, setRoomHint] = useState('');
  const [deviceHint, setDeviceHint] = useState('');
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiIncidentAnalysisResult | null>(null);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  // Editable Ticket Draft Fields
  const [draftCategory, setDraftCategory] = useState<string>(AI_FAULT_CATEGORIES[0]);
  const [draftRoom, setDraftRoom] = useState('');
  const [draftHall, setDraftHall] = useState(LECTURE_HALLS[0] || 'Giảng đường A');
  const [draftFaculty, setDraftFaculty] = useState('Phòng Cơ sở vật chất');
  const [draftDeviceId, setDraftDeviceId] = useState('custom');
  const [draftDeviceName, setDraftDeviceName] = useState('');
  const [draftDeviceSn, setDraftDeviceSn] = useState('N/A');
  const [draftSeverity, setDraftSeverity] = useState<IncidentSeverity>('high');
  const [draftReporter, setDraftReporter] = useState('');
  const [draftSolution, setDraftSolution] = useState('');
  const [draftTechName, setDraftTechName] = useState('');
  const [draftTechUsername, setDraftTechUsername] = useState('');
  const [draftTechTelegramId, setDraftTechTelegramId] = useState('');
  const [autoAssignOnCreate, setAutoAssignOnCreate] = useState(true);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [createSuccessMsg, setCreateSuccessMsg] = useState<string | null>(null);

  // --- Repair History State ---
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // --- Knowledge Base State ---
  const [kbSearch, setKbSearch] = useState('');
  const [kbCategoryFilter, setKbCategoryFilter] = useState<string>('all');
  const [kbTestInput, setKbTestInput] = useState('');
  const [kbTesting, setKbTesting] = useState(false);
  const [kbTestResult, setKbTestResult] = useState<AiIncidentAnalysisResult | null>(null);
  const [kbTestError, setKbTestError] = useState<string | null>(null);
  const [kbSeeding, setKbSeeding] = useState(false);

  const [isKbModalOpen, setIsKbModalOpen] = useState(false);
  const [editingKb, setEditingKb] = useState<KnowledgeBaseEntry | null>(null);
  const [kbForm, setKbForm] = useState({
    title: '',
    faultCategory: AI_FAULT_CATEGORIES[0] as string,
    deviceCategory: 'Máy chiếu',
    symptoms: '',
    keywordsText: '',
    severityHint: 'medium' as IncidentSeverity,
    preferredTechnician: '',
    solutionSteps: '',
    sampleReport: '',
    isActive: true
  });
  const [kbSaving, setKbSaving] = useState(false);

  // Knowledge Base AI Synthesis, Evaluation & Import/Export State
  const [kbRawExtractText, setKbRawExtractText] = useState('');
  const [kbExtracting, setKbExtracting] = useState(false);
  const [kbExtractingIncidentId, setKbExtractingIncidentId] = useState<string | null>(null);
  const [kbStudioNotice, setKbStudioNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [kbEvaluating, setKbEvaluating] = useState(false);
  const [kbEvalError, setKbEvalError] = useState<string | null>(null);
  const [kbEvalSummary, setKbEvalSummary] = useState<KbEvaluationSummary | null>(null);
  const kbImportInputRef = useRef<HTMLInputElement | null>(null);

  // --- Derived Metrics & Charts (#7) ---
  const sortedIncidents = useMemo(() => {
    return [...incidents].sort(
      (a, b) => new Date(b.reportedAt).getTime() - new Date(a.reportedAt).getTime()
    );
  }, [incidents]);

  const metrics = useMemo(() => {
    const total = incidents.length;
    const openCount = incidents.filter((i) => i.status === 'open').length;
    const inProgressCount = incidents.filter((i) => i.status === 'in_progress').length;
    const resolvedList = incidents.filter((i) => i.status === 'resolved');
    const resolvedCount = resolvedList.length;
    const resolveRate = total > 0 ? Math.round((resolvedCount / total) * 100) : 0;
    const aiClassifiedCount = incidents.filter((i) => Boolean(i.aiCategory)).length;

    const acceptResolveDurationsMs: number[] = [];
    const reportResolveDurationsMs: number[] = [];

    for (const inc of resolvedList) {
      if (inc.reportedAt && inc.resolvedAt) {
        const repMs = getDurationMs(inc.reportedAt, inc.resolvedAt);
        if (repMs !== null) reportResolveDurationsMs.push(repMs);
      }
      if (inc.resolvedAt) {
        const acc = getIncidentAcceptanceInfo(inc);
        if (acc.timestamp && acc.source !== 'reported') {
          const accMs = getDurationMs(acc.timestamp, inc.resolvedAt);
          if (accMs !== null) acceptResolveDurationsMs.push(accMs);
        }
      }
    }

    const avgReportResolveMs =
      reportResolveDurationsMs.length > 0
        ? Math.round(
            reportResolveDurationsMs.reduce((a, b) => a + b, 0) / reportResolveDurationsMs.length
          )
        : null;

    const avgAcceptResolveMs =
      acceptResolveDurationsMs.length > 0
        ? Math.round(
            acceptResolveDurationsMs.reduce((a, b) => a + b, 0) / acceptResolveDurationsMs.length
          )
        : avgReportResolveMs;

    return {
      total,
      openCount,
      inProgressCount,
      resolvedCount,
      resolveRate,
      aiClassifiedCount,
      avgAcceptResolveMs,
      avgReportResolveMs,
      acceptMeasuredCount: acceptResolveDurationsMs.length
    };
  }, [incidents]);

  const categoryChartData = useMemo(() => {
    const map = new Map<string, number>();
    for (const inc of incidents) {
      const cat = inc.aiCategory || 'Chưa phân loại AI';
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [incidents]);

  const hallChartData = useMemo(() => {
    const map = new Map<string, { hall: string; open: number; in_progress: number; resolved: number }>();
    for (const inc of incidents) {
      const hall = inc.lectureHall?.trim() || inc.faculty?.trim() || 'Chưa rõ khu';
      if (!map.has(hall)) {
        map.set(hall, { hall, open: 0, in_progress: 0, resolved: 0 });
      }
      const bucket = map.get(hall)!;
      if (inc.status === 'open') bucket.open += 1;
      else if (inc.status === 'in_progress') bucket.in_progress += 1;
      else if (inc.status === 'resolved') bucket.resolved += 1;
    }
    return Array.from(map.values());
  }, [incidents]);

  const technicianStats = useMemo(() => {
    interface TechnicianJobDetail {
      id: string;
      deviceName: string;
      deviceSn: string;
      room: string;
      lectureHall?: string;
      aiCategory?: string;
      status: IncidentStatus;
      severity: IncidentSeverity;
      reportedAt: string;
      acceptedAt?: string;
      acceptSource: 'accepted' | 'assigned' | 'reported';
      resolvedAt?: string;
      durationMs: number | null;
      durationText: string;
      resolutionNotes?: string;
    }

    const map = new Map<
      string,
      {
        name: string;
        username?: string;
        telegramUserId?: string;
        inProgress: number;
        resolved: number;
        topCategories: Record<string, number>;
        jobs: TechnicianJobDetail[];
        avgAcceptResolveMs: number | null;
        avgAcceptResolveText: string;
      }
    >();

    const ensureTech = (name: string, username?: string, telegramUserId?: string) => {
      const clean = name.replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '').trim();
      if (!clean) return null;
      const inferredUsername =
        username || (clean.startsWith('@') && clean.length > 1 ? clean.slice(1) : undefined);
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: clean,
          username: inferredUsername,
          telegramUserId,
          inProgress: 0,
          resolved: 0,
          topCategories: {},
          jobs: [],
          avgAcceptResolveMs: null,
          avgAcceptResolveText: '—'
        });
      } else {
        const entry = map.get(key)!;
        if (!entry.username && inferredUsername) entry.username = inferredUsername;
        if (!entry.telegramUserId && telegramUserId) entry.telegramUserId = telegramUserId;
      }
      return map.get(key)!;
    };

    for (const m of telegramTeamMembers) {
      ensureTech(m.name || m.username || '', m.username, m.telegramUserId);
    }

    for (const inc of incidents) {
      const rawTech = inc.acceptedBy || inc.responderName || '';
      const entry = ensureTech(rawTech);
      if (!entry) continue;

      const accInfo = getIncidentAcceptanceInfo(inc);
      const endIsoForCalc = inc.status === 'resolved' ? inc.resolvedAt : nowIso;
      const durationMs =
        accInfo.timestamp && endIsoForCalc ? getDurationMs(accInfo.timestamp, endIsoForCalc) : null;
      const durationText =
        inc.status === 'resolved'
          ? formatDurationFromMs(durationMs)
          : durationMs !== null
          ? `Đang xử lý: ${formatDurationFromMs(durationMs)}`
          : 'Đang xử lý';

      entry.jobs.push({
        id: inc.id,
        deviceName: inc.deviceName,
        deviceSn: inc.deviceSn,
        room: inc.room,
        lectureHall: inc.lectureHall,
        aiCategory: inc.aiCategory,
        status: inc.status,
        severity: inc.severity,
        reportedAt: inc.reportedAt,
        acceptedAt: accInfo.timestamp,
        acceptSource: accInfo.source,
        resolvedAt: inc.resolvedAt,
        durationMs,
        durationText,
        resolutionNotes: inc.resolutionNotes
      });

      if (inc.status === 'in_progress') {
        entry.inProgress += 1;
      } else if (inc.status === 'resolved') {
        entry.resolved += 1;
        const cat = inc.aiCategory || inc.deviceName || 'Thiết bị chung';
        entry.topCategories[cat] = (entry.topCategories[cat] || 0) + 1;
      }
    }

    for (const entry of map.values()) {
      entry.jobs.sort(
        (a, b) =>
          new Date(b.acceptedAt || b.reportedAt).getTime() -
          new Date(a.acceptedAt || a.reportedAt).getTime()
      );
      const completedDurations = entry.jobs
        .filter((j) => j.status === 'resolved' && j.durationMs !== null)
        .map((j) => Number(j.durationMs));
      if (completedDurations.length > 0) {
        const avgMs = Math.round(
          completedDurations.reduce((sum, v) => sum + v, 0) / completedDurations.length
        );
        entry.avgAcceptResolveMs = avgMs;
        entry.avgAcceptResolveText = formatDurationFromMs(avgMs);
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.resolved + b.inProgress - (a.resolved + a.inProgress)
    );
  }, [incidents, telegramTeamMembers, nowIso]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedIncidents.filter((inc) => {
      if (statusFilter !== 'all' && inc.status !== statusFilter) return false;
      if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
      if (categoryFilter !== 'all') {
        const cat = inc.aiCategory || 'Chưa phân loại AI';
        if (cat !== categoryFilter) return false;
      }
      if (q) {
        const hay = `${inc.deviceName} ${inc.deviceSn} ${inc.room} ${inc.lectureHall || ''} ${inc.description} ${inc.reporterName} ${inc.acceptedBy || ''} ${inc.aiCategory || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sortedIncidents, statusFilter, severityFilter, categoryFilter, searchQuery]);

  // --- Handlers: AI Analysis ---
  const parseApiJson = async (res: Response): Promise<any> => {
    const rawText = await res.text();
    if (!rawText || !rawText.trim()) {
      return null;
    }
    try {
      return JSON.parse(rawText);
    } catch {
      const looksLikeHtml = /^\s*</.test(rawText);
      if (looksLikeHtml) {
        throw new Error(
          `Máy chủ đang trả về trang web thay vì dữ liệu JSON (HTTP ${res.status}). Vui lòng tải lại trang (F5) và thử lại.`
        );
      }
      throw new Error(
        `Máy chủ trả về định dạng không hợp lệ (HTTP ${res.status}). Vui lòng tải lại trang hoặc thử lại.`
      );
    }
  };

  const callAnalyzeApi = async (
    description: string,
    rHint = '',
    dHint = ''
  ): Promise<AiIncidentAnalysisResult> => {
    const res = await fetch('/api/ai/analyze-incident', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description,
        roomHint: rHint,
        deviceHint: dHint
      })
    });
    const data = await parseApiJson(res);
    if (!res.ok) {
      throw new Error(data?.error || 'Không thể kết nối dịch vụ phân tích AI.');
    }
    if (!data || typeof data !== 'object' || typeof data.category !== 'string') {
      throw new Error(data?.error || 'Phản hồi từ dịch vụ phân tích AI không hợp lệ.');
    }
    const validSev: IncidentSeverity[] = ['low', 'medium', 'high', 'urgent'];
    const normalizedSeverity: IncidentSeverity = validSev.includes(data.severity)
      ? data.severity
      : 'medium';

    return {
      ...(data as AiIncidentAnalysisResult),
      severity: normalizedSeverity,
      matchedKbIds: Array.isArray(data.matchedKbIds) ? data.matchedKbIds : [],
      matchedKbTitles: Array.isArray(data.matchedKbTitles) ? data.matchedKbTitles : [],
      alternativeTechnicians: Array.isArray(data.alternativeTechnicians)
        ? data.alternativeTechnicians
        : []
    };
  };

  const handleRunAiOnCreateTab = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!rawFaultText.trim()) {
      setAiError('Vui lòng nhập nội dung báo hỏng trước khi phân tích AI.');
      return;
    }

    setAiAnalyzing(true);
    setAiError(null);
    setCreateSuccessMsg(null);
    try {
      const analysis = await callAnalyzeApi(rawFaultText, roomHint, deviceHint);
      setAiResult(analysis);
      setDraftCategory(analysis.category);
      setDraftRoom(analysis.detectedRoom);
      setDraftHall(analysis.detectedLectureHall || LECTURE_HALLS[0] || 'Giảng đường A');
      setDraftFaculty(analysis.detectedFaculty || 'Phòng Cơ sở vật chất');
      setDraftDeviceId(analysis.detectedDeviceId || 'custom');
      setDraftDeviceName(analysis.detectedDeviceName);
      setDraftDeviceSn(analysis.detectedDeviceSn || 'N/A');
      setDraftSeverity(analysis.severity);
      setDraftSolution(analysis.suggestedSolution);

      if (analysis.recommendedTechnician) {
        setDraftTechName(analysis.recommendedTechnician.name);
        setDraftTechUsername(analysis.recommendedTechnician.username || '');
        setDraftTechTelegramId(analysis.recommendedTechnician.telegramUserId || '');
      }
    } catch (err: any) {
      setAiError(err?.message || 'Lỗi khi gọi AI phân tích.');
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleAnalyzeExistingIncident = async (inc: IncidentReport) => {
    setAnalyzingId(inc.id);
    setDashboardNotice(null);
    try {
      const analysis = await callAnalyzeApi(inc.description, inc.room, inc.deviceName);
      await onUpdateIncidentAi(inc.id, analysis);
      setDashboardNotice({
        type: 'success',
        text: `Đã phân loại AI cho phiếu ${inc.room} (${analysis.category}) và đề xuất KTV: ${analysis.recommendedTechnician?.name || 'Chưa có'}.`
      });
    } catch (err: any) {
      setDashboardNotice({
        type: 'error',
        text: err?.message || 'Không thể phân tích AI cho phiếu sự cố này.'
      });
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleCreateAiIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawFaultText.trim() && !draftDeviceName.trim()) {
      setAiError('Vui lòng nhập nội dung mô tả sự cố.');
      return;
    }

    setCreatingTicket(true);
    setAiError(null);
    setCreateSuccessMsg(null);

    try {
      const finalRoom = draftRoom.trim() || roomHint.trim() || 'Phòng học';
      const finalDevice = draftDeviceName.trim() || deviceHint.trim() || 'Thiết bị phòng học';
      const finalDesc = rawFaultText.trim() || `Sự cố ${finalDevice} tại ${finalRoom}`;
      const nowIso = new Date().toISOString();

      const historyEvents: RepairHistoryEvent[] = [
        {
          id: `evt-${Date.now()}-1`,
          timestamp: nowIso,
          action: 'created',
          actor: draftReporter.trim() || currentUser?.name || 'Quản trị viên DUE',
          details: `Khởi tạo phiếu sự cố cho ${finalDevice} tại ${finalRoom}`,
          status: 'open'
        }
      ];

      if (aiResult) {
        historyEvents.push({
          id: `evt-${Date.now()}-2`,
          timestamp: nowIso,
          action: 'ai_analyzed',
          actor: 'Hệ thống AI DUE',
          details: `Phân loại: ${draftCategory} (${aiResult.confidence}%) · Mức độ: ${SEVERITY_META[draftSeverity]?.label || draftSeverity}${draftTechName ? ` · Đề xuất KTV: ${draftTechName}` : ''}`
        });
      }

      const createdId = await onAddIncident({
        deviceId: draftDeviceId || 'custom',
        deviceSn: draftDeviceSn || 'N/A',
        deviceName: finalDevice,
        reporterName: draftReporter.trim() || currentUser?.name || 'Cán Bộ Khoa / Giảng Đường',
        faculty: draftFaculty.trim() || draftHall || 'Phòng Cơ sở vật chất',
        lectureHall: draftHall,
        room: finalRoom,
        severity: draftSeverity,
        description: finalDesc,
        aiCategory: draftCategory,
        aiDetectedRoom: aiResult?.detectedRoom || finalRoom,
        aiDetectedDevice: aiResult?.detectedDeviceName || finalDevice,
        aiSeverityReason: aiResult?.severityReason,
        aiConfidence: aiResult?.confidence,
        aiSuggestedSolution: draftSolution.trim() || aiResult?.suggestedSolution,
        matchedKbIds: aiResult?.matchedKbIds,
        recommendedTechnician: draftTechName || aiResult?.recommendedTechnician?.name,
        recommendedTechnicianUsername: draftTechUsername || aiResult?.recommendedTechnician?.username,
        recommendationReason: aiResult?.recommendedTechnician?.reason,
        repairHistory: historyEvents
      });

      if (autoAssignOnCreate && draftTechName.trim() && typeof createdId === 'string' && createdId) {
        await onAssignIncident(
          createdId,
          draftTechName.trim(),
          draftTechUsername.trim() || undefined,
          draftTechTelegramId.trim() || undefined
        );
      }

      setCreateSuccessMsg(
        `Đã tạo phiếu sự cố và lưu vào Firebase thành công${autoAssignOnCreate && draftTechName ? ` (đã phân công cho ${draftTechName})` : ''}!`
      );
      setRawFaultText('');
      setRoomHint('');
      setDeviceHint('');
      setDraftReporter('');
      setAiResult(null);
    } catch (err: any) {
      setAiError(err?.message || 'Lỗi khi tạo phiếu sự cố lên Firebase.');
    } finally {
      setCreatingTicket(false);
    }
  };

  const handleVoiceInput = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setAiError('Trình duyệt hiện tại chưa hỗ trợ nhập liệu bằng giọng nói.');
      return;
    }
    if (isListeningVoice) {
      setIsListeningVoice(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'vi-VN';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onstart = () => setIsListeningVoice(true);
      recognition.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setRawFaultText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
        setIsListeningVoice(false);
      };
      recognition.onerror = () => setIsListeningVoice(false);
      recognition.onend = () => setIsListeningVoice(false);
      recognition.start();
    } catch {
      setIsListeningVoice(false);
    }
  };

  // --- Handlers: Knowledge Base (#6) ---
  const openCreateKbModal = (prefill?: Partial<typeof kbForm>) => {
    setEditingKb(null);
    setKbForm({
      title: prefill?.title || '',
      faultCategory: prefill?.faultCategory || AI_FAULT_CATEGORIES[0],
      deviceCategory: prefill?.deviceCategory || 'Máy chiếu',
      symptoms: prefill?.symptoms || '',
      keywordsText: prefill?.keywordsText || '',
      severityHint: prefill?.severityHint || 'medium',
      preferredTechnician: prefill?.preferredTechnician || '',
      solutionSteps: prefill?.solutionSteps || '',
      sampleReport: prefill?.sampleReport || '',
      isActive: true
    });
    setIsKbModalOpen(true);
  };

  const openEditKbModal = (entry: KnowledgeBaseEntry) => {
    setEditingKb(entry);
    setKbForm({
      title: entry.title,
      faultCategory: entry.faultCategory,
      deviceCategory: entry.deviceCategory,
      symptoms: entry.symptoms,
      keywordsText: (entry.keywords || []).join(', '),
      severityHint: entry.severityHint,
      preferredTechnician: entry.preferredTechnician || '',
      solutionSteps: entry.solutionSteps,
      sampleReport: entry.sampleReport || '',
      isActive: entry.isActive
    });
    setIsKbModalOpen(true);
  };

  const handleSaveKbForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbForm.title.trim() || !kbForm.solutionSteps.trim()) return;
    setKbSaving(true);
    try {
      const keywords = kbForm.keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 30);

      if (editingKb) {
        await onUpdateKbEntry(editingKb.id, {
          title: kbForm.title.trim(),
          faultCategory: kbForm.faultCategory,
          deviceCategory: kbForm.deviceCategory.trim() || 'Chung',
          symptoms: kbForm.symptoms.trim(),
          keywords,
          severityHint: kbForm.severityHint,
          preferredTechnician: kbForm.preferredTechnician.trim() || undefined,
          solutionSteps: kbForm.solutionSteps.trim(),
          sampleReport: kbForm.sampleReport.trim() || undefined,
          isActive: kbForm.isActive
        });
      } else {
        await onAddKbEntry({
          title: kbForm.title.trim(),
          faultCategory: kbForm.faultCategory,
          deviceCategory: kbForm.deviceCategory.trim() || 'Chung',
          symptoms: kbForm.symptoms.trim(),
          keywords,
          severityHint: kbForm.severityHint,
          preferredTechnician: kbForm.preferredTechnician.trim() || undefined,
          solutionSteps: kbForm.solutionSteps.trim(),
          sampleReport: kbForm.sampleReport.trim() || undefined,
          isActive: kbForm.isActive,
          createdBy: currentUser?.name || 'Quản trị viên DUE'
        });
      }
      setIsKbModalOpen(false);
    } finally {
      setKbSaving(false);
    }
  };

  const handleTestKbClassification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kbTestInput.trim()) return;
    setKbTesting(true);
    setKbTestError(null);
    try {
      const res = await callAnalyzeApi(kbTestInput.trim());
      setKbTestResult(res);
    } catch (err: any) {
      setKbTestError(err?.message || 'Lỗi kiểm thử AI.');
    } finally {
      setKbTesting(false);
    }
  };

  const handleRunSampleCheck = async (sampleText: string) => {
    setKbTestInput(sampleText);
    setKbTesting(true);
    setKbTestError(null);
    try {
      const res = await callAnalyzeApi(sampleText);
      setKbTestResult(res);
    } catch (err: any) {
      setKbTestError(err?.message || 'Lỗi kiểm thử AI.');
    } finally {
      setKbTesting(false);
    }
  };

  const handleAiSynthesizeKb = async (
    payload: {
      rawText?: string;
      deviceName?: string;
      room?: string;
      description?: string;
      resolutionNotes?: string;
      acceptedBy?: string;
    },
    sourceIncidentId?: string
  ) => {
    setKbStudioNotice(null);
    if (sourceIncidentId) {
      setKbExtractingIncidentId(sourceIncidentId);
    } else {
      setKbExtracting(true);
    }
    try {
      const res = await fetch('/api/ai/generate-kb-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        throw new Error(data?.error || 'Không thể tổng hợp tri thức qua Gemini AI.');
      }
      if (!data || typeof data !== 'object' || typeof data.title !== 'string') {
        throw new Error(data?.error || 'Dữ liệu quy tắc tri thức trả về từ AI không hợp lệ.');
      }
      const draft = data as KnowledgeBaseDraft;
      const validSev: IncidentSeverity[] = ['low', 'medium', 'high', 'urgent'];
      openCreateKbModal({
        title: draft.title,
        faultCategory: draft.faultCategory || AI_FAULT_CATEGORIES[0],
        deviceCategory: draft.deviceCategory || 'Thiết bị phòng học',
        symptoms: draft.symptoms || '',
        keywordsText: Array.isArray(draft.keywords) ? draft.keywords.join(', ') : '',
        severityHint: validSev.includes(draft.severityHint) ? draft.severityHint : 'medium',
        preferredTechnician: draft.preferredTechnician || '',
        solutionSteps: draft.solutionSteps || '',
        sampleReport: draft.sampleReport || payload.description || ''
      });
      setKbStudioNotice({
        type: 'success',
        text: 'Gemini AI đã cấu trúc xong quy tắc tri thức. Hãy rà soát và bấm "Lưu tri thức AI" để đưa vào Firebase.'
      });
    } catch (err: any) {
      setKbStudioNotice({
        type: 'error',
        text: err?.message || 'Lỗi khi sinh tri thức tự động bằng AI.'
      });
    } finally {
      setKbExtracting(false);
      setKbExtractingIncidentId(null);
    }
  };

  const handleEvaluateKnowledgeBase = async () => {
    setKbEvaluating(true);
    setKbEvalError(null);
    try {
      const res = await fetch('/api/ai/evaluate-kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 10 })
      });
      const data = await parseApiJson(res);
      if (!res.ok) {
        throw new Error(data?.error || 'Không thể chạy đánh giá Kho Tri Thức.');
      }
      if (!data || typeof data !== 'object' || !Array.isArray(data.results)) {
        throw new Error(data?.error || 'Kết quả đánh giá Kho Tri Thức từ máy chủ không hợp lệ.');
      }
      setKbEvalSummary({
        totalTested: Number(data.totalTested) || data.results.length,
        categoryMatches: Number(data.categoryMatches) || 0,
        severityMatches: Number(data.severityMatches) || 0,
        kbGroundMatches: Number(data.kbGroundMatches) || 0,
        categoryAccuracy: Number(data.categoryAccuracy) || 0,
        severityAccuracy: Number(data.severityAccuracy) || 0,
        results: data.results
      });
    } catch (err: any) {
      setKbEvalError(err?.message || 'Lỗi khi chạy kiểm thử độ chính xác AI.');
    } finally {
      setKbEvaluating(false);
    }
  };

  const handleExportKbJson = () => {
    const exportPayload = knowledgeBase.map((k) => ({
      title: k.title,
      faultCategory: k.faultCategory,
      deviceCategory: k.deviceCategory,
      symptoms: k.symptoms,
      keywords: k.keywords,
      severityHint: k.severityHint,
      preferredTechnician: k.preferredTechnician || '',
      solutionSteps: k.solutionSteps,
      sampleReport: k.sampleReport || '',
      isActive: k.isActive
    }));
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Kho_Tri_Thuc_AI_DUE_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportKbFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setKbStudioNotice(null);
    try {
      const text = await file.text();
      const parsedEntries: Array<
        Omit<KnowledgeBaseEntry, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>
      > = [];

      if (file.name.toLowerCase().endsWith('.json')) {
        const json = JSON.parse(text);
        const arr = Array.isArray(json) ? json : Array.isArray(json?.entries) ? json.entries : [];
        for (const row of arr) {
          if (!row?.title || !row?.solutionSteps) continue;
          const sev = ['low', 'medium', 'high', 'urgent'].includes(row.severityHint)
            ? (row.severityHint as IncidentSeverity)
            : 'medium';
          parsedEntries.push({
            title: String(row.title),
            faultCategory: String(row.faultCategory || AI_FAULT_CATEGORIES[0]),
            deviceCategory: String(row.deviceCategory || 'Thiết bị phòng học'),
            symptoms: String(row.symptoms || ''),
            keywords: Array.isArray(row.keywords)
              ? row.keywords.map((k: unknown) => String(k).trim()).filter(Boolean)
              : String(row.keywords || '')
                  .split(',')
                  .map((k) => k.trim())
                  .filter(Boolean),
            severityHint: sev,
            preferredTechnician: row.preferredTechnician ? String(row.preferredTechnician) : undefined,
            solutionSteps: String(row.solutionSteps),
            sampleReport: row.sampleReport ? String(row.sampleReport) : undefined,
            isActive: row.isActive !== false,
            createdBy: currentUser?.name || 'Nhập từ JSON'
          });
        }
      } else {
        // Basic CSV parser (columns: title,faultCategory,deviceCategory,symptoms,keywords,severityHint,preferredTechnician,solutionSteps,sampleReport)
        const lines = text
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0);
        if (lines.length > 1) {
          const splitCsvRow = (line: string): string[] => {
            const out: string[] = [];
            let cur = '';
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
              const ch = line[i];
              if (ch === '"') {
                if (inQuotes && line[i + 1] === '"') {
                  cur += '"';
                  i++;
                } else {
                  inQuotes = !inQuotes;
                }
              } else if (ch === ',' && !inQuotes) {
                out.push(cur.trim());
                cur = '';
              } else {
                cur += ch;
              }
            }
            out.push(cur.trim());
            return out;
          };
          for (const line of lines.slice(1)) {
            const cols = splitCsvRow(line);
            const [title, faultCategory, deviceCategory, symptoms, kwStr, sevRaw, tech, steps, sample] = cols;
            if (!title || !steps) continue;
            const sev = ['low', 'medium', 'high', 'urgent'].includes(sevRaw)
              ? (sevRaw as IncidentSeverity)
              : 'medium';
            parsedEntries.push({
              title,
              faultCategory: faultCategory || AI_FAULT_CATEGORIES[0],
              deviceCategory: deviceCategory || 'Thiết bị phòng học',
              symptoms: symptoms || '',
              keywords: (kwStr || '')
                .split(/[;|,]/)
                .map((k) => k.trim())
                .filter(Boolean),
              severityHint: sev,
              preferredTechnician: tech || undefined,
              solutionSteps: steps,
              sampleReport: sample || undefined,
              isActive: true,
              createdBy: currentUser?.name || 'Nhập từ CSV'
            });
          }
        }
      }

      if (parsedEntries.length === 0) {
        setKbStudioNotice({
          type: 'error',
          text: 'Không đọc được quy tắc hợp lệ nào từ tệp. Cần có tối thiểu cột/trường title và solutionSteps.'
        });
        return;
      }

      const addedCount = await onImportKbEntries(parsedEntries);
      setKbStudioNotice({
        type: 'success',
        text: `Đã nhập ${addedCount} quy tắc tri thức mới vào Firebase.`
      });
    } catch (err: any) {
      setKbStudioNotice({
        type: 'error',
        text: `Lỗi đọc tệp nhập kho tri thức: ${err?.message || 'Định dạng không hợp lệ'}`
      });
    }
  };

  // --- Handlers: Export CSV ---
  const exportIncidentsCsv = () => {
    const headers = [
      'Mã phiếu',
      'Thời gian báo',
      'Thời điểm tiếp nhận',
      'Thời điểm hoàn thành',
      'Phòng',
      'Giảng đường',
      'Thiết bị',
      'Mã SN',
      'Phân loại AI',
      'Mức độ',
      'Trạng thái',
      'Người báo',
      'KTV Đề xuất AI',
      'KTV Phụ trách',
      'TG xử lý (Tiếp nhận → Hoàn thành)',
      'Tổng TG (Báo hỏng → Hoàn thành)',
      'Mô tả sự cố',
      'Kết quả khắc phục'
    ];

    const rows = sortedIncidents.map((inc) => {
      const acc = getIncidentAcceptanceInfo(inc);
      return [
        inc.id,
        formatDateTimeVN(inc.reportedAt, true),
        acc.source !== 'reported' ? formatDateTimeVN(acc.timestamp, true) : '—',
        formatDateTimeVN(inc.resolvedAt, true),
        `"${(inc.room || '').replace(/"/g, '""')}"`,
        `"${(inc.lectureHall || inc.faculty || '').replace(/"/g, '""')}"`,
        `"${(inc.deviceName || '').replace(/"/g, '""')}"`,
        `"${(inc.deviceSn || 'N/A').replace(/"/g, '""')}"`,
        `"${(inc.aiCategory || 'Chưa phân loại').replace(/"/g, '""')}"`,
        SEVERITY_META[inc.severity]?.label || inc.severity,
        STATUS_META[inc.status]?.label || inc.status,
        `"${(inc.reporterName || '').replace(/"/g, '""')}"`,
        `"${(inc.recommendedTechnician || '').replace(/"/g, '""')}"`,
        `"${(inc.acceptedBy || inc.responderName || '').replace(/"/g, '""')}"`,
        `"${formatDurationDetailed(acc.timestamp, inc.resolvedAt)}"`,
        `"${formatDurationDetailed(inc.reportedAt, inc.resolvedAt)}"`,
        `"${(inc.description || '').replace(/"/g, '""')}"`,
        `"${(inc.resolutionNotes || '').replace(/"/g, '""')}"`
      ];
    });

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', `Su_Co_CSVC_DUE_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- Filtered History List (#5) ---
  const filteredHistoryIncidents = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sortedIncidents.filter((inc) => {
      if (historyStatusFilter !== 'all' && inc.status !== historyStatusFilter) return false;
      if (!q) return true;
      const timelineText = buildEffectiveTimeline(inc)
        .map((e) => `${e.actor} ${e.details}`)
        .join(' ');
      const hay = `${inc.deviceName} ${inc.deviceSn} ${inc.room} ${inc.acceptedBy || ''} ${inc.responderName || ''} ${inc.aiCategory || ''} ${timelineText}`.toLowerCase();
      return hay.includes(q);
    });
  }, [sortedIncidents, historySearch, historyStatusFilter]);

  // --- Filtered Knowledge Base List (#6) ---
  const filteredKb = useMemo(() => {
    const q = kbSearch.trim().toLowerCase();
    return [...knowledgeBase]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .filter((entry) => {
        if (kbCategoryFilter !== 'all' && entry.faultCategory !== kbCategoryFilter) return false;
        if (!q) return true;
        const hay = `${entry.title} ${entry.faultCategory} ${entry.deviceCategory} ${entry.symptoms} ${(entry.keywords || []).join(' ')} ${entry.preferredTechnician || ''}`.toLowerCase();
        return hay.includes(q);
      });
  }, [knowledgeBase, kbSearch, kbCategoryFilter]);

  // --- Derived Knowledge Base Training Studio Data (#6) ---
  const kbMetrics = useMemo(() => {
    const activeEntries = knowledgeBase.filter((k) => k.isActive);
    const coveredCategories = new Set(activeEntries.map((k) => k.faultCategory)).size;
    const withSampleCount = activeEntries.filter(
      (k) => Boolean(k.sampleReport && k.sampleReport.trim().length >= 5)
    ).length;
    const totalUsage = knowledgeBase.reduce((sum, k) => sum + (k.usageCount || 0), 0);
    return {
      total: knowledgeBase.length,
      active: activeEntries.length,
      paused: knowledgeBase.length - activeEntries.length,
      coveredCategories,
      totalCategories: AI_FAULT_CATEGORIES.length,
      withSampleCount,
      totalUsage
    };
  }, [knowledgeBase]);

  const resolvedIncidentsForKb = useMemo(() => {
    const existingText = knowledgeBase
      .map((k) => `${k.sampleReport || ''} ${k.symptoms || ''}`.toLowerCase())
      .join(' ');
    return sortedIncidents
      .filter((inc) => inc.status === 'resolved' && inc.description && inc.description.trim().length >= 6)
      .filter((inc) => !existingText.includes(inc.description.trim().toLowerCase().slice(0, 32)))
      .slice(0, 6);
  }, [sortedIncidents, knowledgeBase]);

  const technicianChoices = useMemo(() => {
    const names = new Set<string>();
    for (const t of technicianStats) names.add(t.name);
    for (const m of telegramTeamMembers) {
      if (m.name) names.add(m.name);
    }
    for (const u of INITIAL_USERS) {
      if (u.role === 'technician') names.add(u.name);
    }
    return Array.from(names);
  }, [technicianStats, telegramTeamMembers]);

  return (
    <div className="space-y-5">
      {/* Top Header & Segmented Navigation */}
      <div className="rounded-xl bg-white border border-slate-200 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              {subTab === 'knowledge_base'
                ? 'Kho Tri Thức Huấn Luyện AI (CSVC · DUE)'
                : 'Trung Tâm Điều Phối Sự Cố & Trợ Lý AI'}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {subTab === 'knowledge_base'
                ? 'Xây dựng quy tắc phân loại, trích xuất từ lịch sử sửa chữa, huấn luyện few-shot và đánh giá độ chính xác AI'
                : 'Phân loại lỗi tự động · Nhận diện phòng & thiết bị · Đề xuất kỹ thuật viên · Lịch sử sửa chữa & Kho tri thức AI'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={exportIncidentsCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Xuất CSV sự cố
            </button>
            <button
              type="button"
              onClick={() => switchSubTab('create_ai')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Tạo phiếu AI
            </button>
          </div>
        </div>

        {/* Functional Sub-Tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-fit">
          <button
            type="button"
            onClick={() => switchSubTab('dashboard')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition whitespace-nowrap shrink-0 ${
              subTab === 'dashboard'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            Thống kê &amp; Quản lý ({metrics.total})
          </button>
          <button
            type="button"
            onClick={() => switchSubTab('create_ai')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition whitespace-nowrap shrink-0 ${
              subTab === 'create_ai'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            Tạo phiếu sự cố AI
          </button>
          <button
            type="button"
            onClick={() => switchSubTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition whitespace-nowrap shrink-0 ${
              subTab === 'history'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Lịch sử sửa chữa
          </button>
          <button
            type="button"
            onClick={() => switchSubTab('knowledge_base')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition whitespace-nowrap shrink-0 ${
              subTab === 'knowledge_base'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            Kho tri thức AI ({knowledgeBase.length})
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: DASHBOARD THỐNG KÊ & QUẢN LÝ SỰ CỐ (#7)                    */}
      {/* ===================================================================== */}
      {subTab === 'dashboard' && (
        <div className="space-y-5">
          {dashboardNotice && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                dashboardNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{dashboardNotice.text}</span>
              <button
                type="button"
                onClick={() => setDashboardNotice(null)}
                className="p-1 hover:bg-black/5 rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* 4 KPI Cards (Tabular Numerals, Single Elevation) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Tổng phiếu sự cố</span>
                <AlertTriangle className="h-4 w-4 text-slate-400" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {metrics.total}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.openCount} chờ tiếp nhận · {metrics.inProgressCount} đang xử lý
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Tỷ lệ khắc phục</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-emerald-600 mt-2 tabular-nums">
                {metrics.resolveRate}%
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.resolvedCount} / {metrics.total} sự cố đã hoàn tất
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>TG tiếp nhận → hoàn tất TB</span>
                <Clock className="h-4 w-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {formatDurationFromMs(metrics.avgAcceptResolveMs)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.avgReportResolveMs !== null
                  ? `Từ lúc báo hỏng: ${formatDurationFromMs(metrics.avgReportResolveMs)}`
                  : 'Tính từ lúc tiếp nhận đến hoàn tất'}
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Phân loại bằng AI</span>
                <Sparkles className="h-4 w-4 text-blue-600" />
              </div>
              <p className="text-2xl font-bold text-blue-600 mt-2 tabular-nums">
                {metrics.aiClassifiedCount}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {knowledgeBase.filter((k) => k.isActive).length} quy tắc tri thức đang bật
              </p>
            </div>
          </div>

          {/* Analytics Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">
                Phân bổ sự cố theo nhóm lỗi AI
              </h2>
              {categoryChartData.length === 0 ? (
                <div className="h-[240px] flex items-center justify-center text-xs text-slate-400">
                  Chưa có dữ liệu sự cố để thống kê.
                </div>
              ) : (
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={categoryChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={150}
                        tick={{ fontSize: 11 }}
                      />
                      <Tooltip />
                      <Bar dataKey="count" name="Số phiếu" fill="#2563eb" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-3">
                Tình trạng xử lý theo giảng đường / khu vực
              </h2>
              {hallChartData.length === 0 ? (
                <div className="h-[240px] flex items-center justify-center text-xs text-slate-400">
                  Chưa có dữ liệu sự cố theo giảng đường.
                </div>
              ) : (
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={hallChartData}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="hall" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="open" name="Chờ tiếp nhận" fill="#dc2626" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="in_progress" name="Đang xử lý" fill="#d97706" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="resolved" name="Đã khắc phục" fill="#16a34a" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Technician Workload & Expertise Table */}
          {technicianStats.length > 0 && (
            <div className="rounded-xl bg-white border border-slate-200 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Tải công việc &amp; kinh nghiệm đội ngũ kỹ thuật
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Hiển thị chi tiết thời gian từ lúc kỹ thuật viên được phân công / tiếp nhận đến khi báo cáo hoàn thành từng công việc
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {technicianStats.length} kỹ thuật viên
                  </span>
                  {technicianStats.some((t) => t.jobs.length > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        const hasAnyCollapsed = technicianStats.some(
                          (t) => t.jobs.length > 0 && collapsedTechs[t.name]
                        );
                        if (hasAnyCollapsed) {
                          setCollapsedTechs({});
                        } else {
                          const next: Record<string, boolean> = {};
                          for (const t of technicianStats) {
                            if (t.jobs.length > 0) next[t.name] = true;
                          }
                          setCollapsedTechs(next);
                        }
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition whitespace-nowrap"
                    >
                      {technicianStats.some((t) => t.jobs.length > 0 && collapsedTechs[t.name])
                        ? 'Mở chi tiết tất cả'
                        : 'Thu gọn chi tiết'}
                    </button>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold bg-slate-50">
                      <th className="py-2.5 px-3">Kỹ thuật viên</th>
                      <th className="py-2.5 px-3">Telegram</th>
                      <th className="py-2.5 px-3 text-right">Đang xử lý</th>
                      <th className="py-2.5 px-3 text-right">Đã hoàn tất</th>
                      <th className="py-2.5 px-3">TG xử lý TB (tiếp nhận → xong)</th>
                      <th className="py-2.5 px-3">Nhóm lỗi xử lý nhiều</th>
                      <th className="py-2.5 px-3 text-right">Công việc phụ trách</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {technicianStats.map((t) => {
                      const topCat = Object.entries(t.topCategories).sort(
                        (a, b) => Number(b[1]) - Number(a[1])
                      )[0];
                      const isExpanded = t.jobs.length > 0 && !collapsedTechs[t.name];

                      return (
                        <React.Fragment key={t.name}>
                          <tr className="hover:bg-slate-50/80">
                            <td className="py-2.5 px-3 font-semibold text-slate-900">{t.name}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">
                              {t.username ? `@${t.username}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-amber-600">
                              {t.inProgress}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-600">
                              {t.resolved}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-semibold text-blue-700 whitespace-nowrap">
                              {t.avgAcceptResolveText}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {topCat ? `${topCat[0]} (${topCat[1]} ca)` : 'Sẵn sàng tiếp nhận'}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {t.jobs.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedTechs((prev) => ({
                                      ...prev,
                                      [t.name]: !prev[t.name]
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition whitespace-nowrap"
                                >
                                  <span className="tabular-nums">{t.jobs.length} việc</span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                  )}
                                </button>
                              ) : (
                                <span className="text-slate-400">0 việc</span>
                              )}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/70">
                              <td colSpan={7} className="px-3 py-2.5">
                                <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
                                  <table className="w-full text-left text-[11px] border-collapse">
                                    <thead>
                                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                                        <th className="py-2 px-3">Thiết bị &amp; Phòng</th>
                                        <th className="py-2 px-3">Trạng thái</th>
                                        <th className="py-2 px-3 whitespace-nowrap">Thời điểm tiếp nhận</th>
                                        <th className="py-2 px-3 whitespace-nowrap">Báo cáo hoàn thành</th>
                                        <th className="py-2 px-3 whitespace-nowrap">Thời gian xử lý</th>
                                        <th className="py-2 px-3">Kết quả xử lý</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {t.jobs.map((job) => {
                                        const stat = STATUS_META[job.status] || STATUS_META.open;
                                        return (
                                          <tr key={job.id} className="hover:bg-slate-50/70">
                                            <td className="py-2 px-3">
                                              <div className="font-semibold text-slate-900">
                                                {job.deviceName}{' '}
                                                <span className="font-normal text-slate-600">
                                                  · {job.room}
                                                  {job.lectureHall ? ` (${job.lectureHall})` : ''}
                                                </span>
                                              </div>
                                              <div className="text-[10px] text-slate-500">
                                                {job.deviceSn && job.deviceSn !== 'N/A'
                                                  ? `SN: ${job.deviceSn}`
                                                  : 'Chưa gắn SN'}
                                                {job.aiCategory ? ` · ${job.aiCategory}` : ''}
                                              </div>
                                            </td>
                                            <td className={`py-2 px-3 font-semibold whitespace-nowrap ${stat.textClass}`}>
                                              {stat.label}
                                            </td>
                                            <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                              <div>{formatDateTimeVN(job.acceptedAt, true)}</div>
                                              {job.acceptSource === 'reported' && (
                                                <div className="text-[10px] font-sans text-slate-400">
                                                  (từ lúc báo hỏng)
                                                </div>
                                              )}
                                              {job.acceptSource === 'assigned' && (
                                                <div className="text-[10px] font-sans text-blue-600">
                                                  (phân công)
                                                </div>
                                              )}
                                            </td>
                                            <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                              {job.resolvedAt ? (
                                                formatDateTimeVN(job.resolvedAt, true)
                                              ) : (
                                                <span className="font-sans text-amber-600 font-medium">
                                                  Chưa hoàn thành
                                                </span>
                                              )}
                                            </td>
                                            <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                                              <span
                                                className={`inline-flex items-center gap-1 font-semibold ${
                                                  job.status === 'resolved'
                                                    ? 'text-emerald-700'
                                                    : 'text-amber-700'
                                                }`}
                                              >
                                                <Clock className="h-3 w-3 shrink-0" />
                                                {job.durationText}
                                              </span>
                                            </td>
                                            <td className="py-2 px-3 text-slate-600 max-w-xs">
                                              {job.resolutionNotes || '—'}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Incident Queue Management */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">
                Danh sách &amp; điều phối phiếu sự cố ({filteredIncidents.length})
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm phòng, thiết bị, SN, KTV..."
                    className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 w-52"
                  />
                </div>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="open">Chờ tiếp nhận</option>
                  <option value="in_progress">Đang xử lý</option>
                  <option value="resolved">Đã khắc phục</option>
                </select>

                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as any)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
                >
                  <option value="all">Tất cả mức độ</option>
                  <option value="urgent">Khẩn cấp</option>
                  <option value="high">Cao</option>
                  <option value="medium">Trung bình</option>
                  <option value="low">Thấp</option>
                </select>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
                >
                  <option value="all">Tất cả nhóm lỗi</option>
                  {AI_FAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value="Chưa phân loại AI">Chưa phân loại AI</option>
                </select>
              </div>
            </div>

            {filteredIncidents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  Không có phiếu sự cố nào khớp bộ lọc hiện tại
                </p>
                <p className="text-xs text-slate-500">
                  Thử bỏ bớt điều kiện tìm kiếm hoặc tạo phiếu sự cố mới bằng AI.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('create_ai')}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tạo phiếu sự cố mới
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {filteredIncidents.map((inc) => {
                  const sev = SEVERITY_META[inc.severity] || SEVERITY_META.medium;
                  const stat = STATUS_META[inc.status] || STATUS_META.open;
                  const isAnalyzingThis = analyzingId === inc.id;

                  return (
                    <div
                      key={inc.id}
                      className="p-4 bg-white hover:bg-slate-50/70 transition space-y-2.5"
                    >
                      {/* Title & Clean Unboxed Metadata */}
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                            <span className={`font-semibold ${stat.textClass}`}>
                              {stat.label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${sev.textClass}`}>
                              Mức độ: {sev.label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateTimeVN(inc.reportedAt)}
                            </span>
                            {inc.aiCategory && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-blue-700">
                                  AI: {inc.aiCategory}
                                  {inc.aiConfidence ? ` (${inc.aiConfidence}%)` : ''}
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="text-sm font-bold text-slate-900">
                            {inc.deviceName}{' '}
                            <span className="font-mono text-xs font-normal text-slate-500">
                              {inc.deviceSn && inc.deviceSn !== 'N/A' ? `(${inc.deviceSn})` : ''}
                            </span>
                            <span className="text-slate-400 font-normal mx-1.5">—</span>
                            <span className="text-slate-700 font-semibold">
                              {inc.room}
                              {inc.lectureHall ? ` · ${inc.lectureHall}` : ''}
                            </span>
                          </h3>

                          <p className="text-xs text-slate-700 leading-relaxed">
                            {inc.description}
                          </p>

                          {(() => {
                            const acc = getIncidentAcceptanceInfo(inc);
                            const hasRealAccept = acc.source !== 'reported';
                            const acceptToResolveText =
                              inc.status === 'resolved' && inc.resolvedAt
                                ? formatDurationDetailed(acc.timestamp, inc.resolvedAt)
                                : inc.status === 'in_progress'
                                ? formatDurationDetailed(acc.timestamp, nowIso)
                                : null;

                            return (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-0.5">
                                <span>Người báo: {inc.reporterName}</span>
                                {inc.acceptedBy && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-slate-700 font-medium">
                                      Đang phụ trách: {inc.acceptedBy}
                                    </span>
                                  </>
                                )}
                                {hasRealAccept && acc.timestamp && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-slate-600">
                                      Tiếp nhận: {formatDateTimeVN(acc.timestamp, true)}
                                    </span>
                                  </>
                                )}
                                {inc.status === 'resolved' && inc.resolvedAt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-emerald-700">
                                      Hoàn thành: {formatDateTimeVN(inc.resolvedAt, true)}
                                    </span>
                                  </>
                                )}
                                {acceptToResolveText && acceptToResolveText !== '—' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className={`font-semibold tabular-nums ${
                                        inc.status === 'resolved' ? 'text-blue-700' : 'text-amber-700'
                                      }`}
                                    >
                                      {inc.status === 'resolved'
                                        ? `${hasRealAccept ? 'TG tiếp nhận → xong' : 'TG xử lý'}: ${acceptToResolveText}`
                                        : `Đang xử lý: ${acceptToResolveText}`}
                                    </span>
                                  </>
                                )}
                                {inc.assignmentMode === 'team' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 font-semibold text-indigo-700">
                                      <Users className="h-3 w-3" />
                                      Nhóm {inc.teamSize || 2} người — Trưởng nhóm: {inc.teamLeadName || inc.acceptedBy || 'Chưa chọn'}
                                      {inc.status !== 'resolved' && (
                                        <span className={inc.leaderConfirmed ? 'text-emerald-700' : 'text-amber-700'}>
                                          ({inc.leaderConfirmed ? 'Trưởng nhóm đã nhận' : 'Chờ Trưởng nhóm nhận trên Bot'})
                                        </span>
                                      )}
                                    </span>
                                    {inc.teamMembers && inc.teamMembers.length > 0 && (
                                      <span className="text-slate-600">
                                        [Thành viên: {inc.teamMembers.join(', ')}]
                                      </span>
                                    )}
                                  </>
                                )}
                                {inc.recommendedTechnician && !inc.acceptedBy && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-blue-700 font-medium">
                                      Đề xuất AI: {inc.recommendedTechnician}
                                      {inc.recommendationReason ? ` (${inc.recommendationReason})` : ''}
                                    </span>
                                  </>
                                )}
                                {inc.status === 'resolved' && inc.resolutionNotes && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-700">
                                      Kết quả: {inc.resolutionNotes}
                                    </span>
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Action Buttons (Single-line controls) */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleAnalyzeExistingIncident(inc)}
                            disabled={isAnalyzingThis}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 transition whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            {isAnalyzingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
                            )}
                            {inc.aiCategory ? 'Phân tích lại' : 'Phân tích AI'}
                          </button>

                          {inc.status !== 'resolved' && inc.recommendedTechnician && !inc.acceptedBy && (
                            <button
                              type="button"
                              onClick={() =>
                                onAssignIncident(
                                  inc.id,
                                  inc.recommendedTechnician!,
                                  inc.recommendedTechnicianUsername
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              Giao {inc.recommendedTechnician}
                            </button>
                          )}

                          {inc.status === 'open' && (
                            <button
                              type="button"
                              onClick={() => onAcceptIncident(inc.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition whitespace-nowrap shrink-0"
                            >
                              <Wrench className="h-3.5 w-3.5" />
                              Tiếp nhận
                            </button>
                          )}

                          {inc.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => {
                                setAssignModalIncident(inc);
                                setAssignMode(inc.assignmentMode === 'team' ? 'team' : 'individual');
                                setAssignTeamSize(inc.teamSize && inc.teamSize >= 2 ? inc.teamSize : 4);
                                setAssignSelectedMembers(inc.teamMembers || []);
                                setAssignExtraMembersText('');
                                setCustomTechName(inc.teamLeadName || inc.recommendedTechnician || '');
                                setCustomTechUsername(inc.teamLeadUsername || inc.recommendedTechnicianUsername || '');
                                setAssignLeaderTelegramId(inc.teamLeadTelegramUserId || '');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              Phân công / Giao nhóm
                            </button>
                          )}

                          {inc.status !== 'resolved' && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolveModalIncident(inc);
                                setResolveNotes(inc.aiSuggestedSolution || '');
                                setSaveToKbOnResolve(false);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Hoàn tất
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setTimelineIncident(inc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition whitespace-nowrap shrink-0"
                          >
                            <History className="h-3.5 w-3.5" />
                            Lịch sử
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: TẠO PHIẾU SỰ CỐ THÔNG MINH BẰNG AI (#1, #2, #3, #4)       */}
      {/* ===================================================================== */}
      {subTab === 'create_ai' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Raw Input & Voice Intake */}
          <div className="lg:col-span-5 rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  1. Nhập nội dung phản ánh sự cố
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dán tin nhắn từ giảng viên/sinh viên hoặc mô tả nhanh. AI sẽ tự động phân loại lỗi, nhận diện phòng, thiết bị, mức độ và đề xuất kỹ thuật viên.
                </p>
              </div>

              {/* Quick Test Samples */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 block">
                  Mẫu câu thử nhanh:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_FAULT_REPORTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setRawFaultText(sample.text);
                        setAiError(null);
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-blue-700 transition"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">
                    Nội dung báo hỏng *
                  </label>
                  <button
                    type="button"
                    onClick={handleVoiceInput}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border transition ${
                      isListeningVoice
                        ? 'bg-rose-50 border-rose-300 text-rose-700'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {isListeningVoice ? (
                      <>
                        <MicOff className="h-3.5 w-3.5" />
                        Đang nghe...
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5" />
                        Nhập giọng nói
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={rawFaultText}
                  onChange={(e) => setRawFaultText(e.target.value)}
                  placeholder="Ví dụ: Thầy đang dạy ở phòng A302 mà máy chiếu không lên nguồn, đèn báo đỏ nhấp nháy..."
                  className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Gợi ý phòng (nếu có)
                  </label>
                  <input
                    type="text"
                    value={roomHint}
                    onChange={(e) => setRoomHint(e.target.value)}
                    placeholder="VD: A302, H101..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Gợi ý thiết bị (nếu có)
                  </label>
                  <input
                    type="text"
                    value={deviceHint}
                    onChange={(e) => setDeviceHint(e.target.value)}
                    placeholder="VD: Máy chiếu, Micro..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              {aiError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  {aiError}
                </div>
              )}

              {createSuccessMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                  {createSuccessMsg}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleRunAiOnCreateTab}
              disabled={aiAnalyzing || !rawFaultText.trim()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 py-3 px-4 text-xs font-bold text-white transition"
            >
              {aiAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Đang phân tích nội dung bằng Gemini AI...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Phân tích &amp; Nhận diện bằng AI
                </>
              )}
            </button>
          </div>

          {/* Right: Structured AI Result & Save to Firebase Form */}
          <form
            onSubmit={handleCreateAiIncident}
            className="lg:col-span-7 rounded-xl bg-white border border-slate-200 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  2. Kết quả nhận diện &amp; Tạo phiếu lưu Firebase
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {aiResult
                    ? `AI đã phân tích (${aiResult.confidence || 0}% độ tin cậy) · Tham chiếu ${Array.isArray(aiResult.matchedKbTitles) ? aiResult.matchedKbTitles.length : 0} quy tắc Kho Tri Thức`
                    : 'Kiểm tra hoặc chỉnh sửa thông tin trước khi lưu phiếu lên Firebase Firestore'}
                </p>
              </div>
              {aiResult?.summary && (
                <span className="text-xs font-medium text-blue-700">
                  {aiResult.summary}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Phân loại sự cố (AI)
                </label>
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  {AI_FAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Mức độ nghiêm trọng
                </label>
                <select
                  value={draftSeverity}
                  onChange={(e) => setDraftSeverity(e.target.value as IncidentSeverity)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900 focus:outline-none focus:border-blue-600"
                >
                  <option value="low">Thấp (Tạm sử dụng được)</option>
                  <option value="medium">Trung bình (Cần xử lý sớm)</option>
                  <option value="high">Cao (Ảnh hưởng giảng dạy)</option>
                  <option value="urgent">Khẩn cấp (Ngừng lớp / An toàn điện)</option>
                </select>
                {aiResult?.severityReason && (
                  <p className="text-[11px] text-slate-500 mt-1">{aiResult.severityReason}</p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Phòng học nhận diện *
                </label>
                <input
                  type="text"
                  required
                  value={draftRoom}
                  onChange={(e) => setDraftRoom(e.target.value)}
                  placeholder="VD: Phòng A302"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Giảng đường / Khu nhà
                </label>
                <input
                  type="text"
                  value={draftHall}
                  onChange={(e) => setDraftHall(e.target.value)}
                  placeholder="VD: Giảng đường A"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Thiết bị gặp sự cố *
                </label>
                <input
                  type="text"
                  required
                  value={draftDeviceName}
                  onChange={(e) => setDraftDeviceName(e.target.value)}
                  placeholder="VD: Máy chiếu Viewsonic PA503XE"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Mã SN thiết bị (tự khớp kho)
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftDeviceSn}
                    onChange={(e) => setDraftDeviceSn(e.target.value)}
                    placeholder="N/A"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  {devices.length > 0 && (
                    <select
                      value={draftDeviceId}
                      onChange={(e) => {
                        const dev = devices.find((d) => d.id === e.target.value);
                        if (dev) {
                          setDraftDeviceId(dev.id);
                          setDraftDeviceName(dev.name);
                          setDraftDeviceSn(dev.serialNumber);
                          if (!draftRoom.trim()) setDraftRoom(dev.location.room);
                          if (!draftHall.trim()) setDraftHall(dev.location.lectureHall);
                          setDraftFaculty(dev.location.faculty);
                        } else {
                          setDraftDeviceId('custom');
                        }
                      }}
                      className="max-w-[140px] rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white text-slate-700"
                      title="Chọn nhanh thiết bị trong kho"
                    >
                      <option value="custom">Khớp từ kho...</option>
                      {devices.slice(0, 60).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.location.room} · {d.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Technician Recommendation Box (#4) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <UserCheck className="h-4 w-4 text-blue-600" />
                  Đề xuất nhân viên kỹ thuật xử lý
                </span>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoAssignOnCreate}
                    onChange={(e) => setAutoAssignOnCreate(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Tự động phân công khi tạo phiếu
                </label>
              </div>

              {aiResult?.recommendedTechnician && (
                <p className="text-xs text-slate-600">
                  Gợi ý hàng đầu: <strong className="text-slate-900">{aiResult.recommendedTechnician.name}</strong>
                  {aiResult.recommendedTechnician.username ? ` (@${aiResult.recommendedTechnician.username})` : ''}
                  {' · '}
                  {aiResult.recommendedTechnician.reason}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  value={draftTechName}
                  onChange={(e) => {
                    const selectedName = e.target.value;
                    setDraftTechName(selectedName);
                    const member = telegramTeamMembers.find(
                      (m) => (m.name || '').toLowerCase() === selectedName.toLowerCase()
                    );
                    setDraftTechUsername(member?.username || '');
                    setDraftTechTelegramId(member?.telegramUserId || '');
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900"
                >
                  <option value="">-- Chọn hoặc để AI đề xuất --</option>
                  {technicianStats.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name}
                      {t.username ? ` (@${t.username})` : ''} · Đang xử lý: {t.inProgress}
                    </option>
                  ))}
                  {draftTechName &&
                    !technicianStats.some(
                      (t) => t.name.toLowerCase() === draftTechName.toLowerCase()
                    ) && <option value={draftTechName}>{draftTechName}</option>}
                </select>

                <input
                  type="text"
                  value={draftReporter}
                  onChange={(e) => setDraftReporter(e.target.value)}
                  placeholder="Nhập tên người báo..."
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900"
                />
              </div>

              {aiResult && Array.isArray(aiResult.alternativeTechnicians) && aiResult.alternativeTechnicians.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-500">Phương án khác:</span>
                  {aiResult.alternativeTechnicians.map((alt) => (
                    <button
                      key={alt.name}
                      type="button"
                      onClick={() => {
                        setDraftTechName(alt.name);
                        setDraftTechUsername(alt.username || '');
                        setDraftTechTelegramId(alt.telegramUserId || '');
                      }}
                      className="rounded-md border border-slate-200 bg-white hover:bg-blue-50 px-2 py-0.5 text-xs text-slate-700 transition"
                    >
                      {alt.name} ({alt.activeWorkload} ca)
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Grounded Troubleshooting Guide */}
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Hướng dẫn kiểm tra &amp; xử lý gợi ý (từ Kho Tri Thức)
              </label>
              <textarea
                rows={3}
                value={draftSolution}
                onChange={(e) => setDraftSolution(e.target.value)}
                placeholder="Các bước kiểm tra sơ bộ cho kỹ thuật viên..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={creatingTicket}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 px-5 py-2.5 text-xs font-bold text-white transition"
              >
                {creatingTicket ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang lưu lên Firebase...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Tạo phiếu sự cố &amp; Lưu Firebase
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: THEO DÕI LỊCH SỬ SỬA CHỮA (#5)                             */}
      {/* ===================================================================== */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Nhật ký vòng đời sửa chữa thiết bị ({filteredHistoryIncidents.length} hồ sơ)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Theo dõi đầy đủ từng bước từ lúc phát sinh báo hỏng, phân loại AI, phân công kỹ thuật đến nghiệm thu &amp; thay linh kiện
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Tìm SN, phòng, KTV..."
                    className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 w-52"
                  />
                </div>

                <select
                  value={historyStatusFilter}
                  onChange={(e) => setHistoryStatusFilter(e.target.value as any)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
                >
                  <option value="all">Tất cả trạng thái</option>
                  <option value="open">Chờ tiếp nhận</option>
                  <option value="in_progress">Đang sửa chữa</option>
                  <option value="resolved">Đã hoàn tất</option>
                </select>

                {currentUser?.role !== 'staff' &&
                  onDeleteMultipleIncidents &&
                  filteredHistoryIncidents.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteHistoryConfirm({
                          mode: 'bulk',
                          ids: filteredHistoryIncidents.map((i) => i.id),
                          title: `Xoá ${filteredHistoryIncidents.length} hồ sơ lịch sử sửa chữa?`,
                          subtitle:
                            historySearch.trim() || historyStatusFilter !== 'all'
                              ? 'Thao tác này sẽ xoá vĩnh viễn toàn bộ các hồ sơ đang hiển thị theo bộ lọc hiện tại khỏi cơ sở dữ liệu.'
                              : 'Thao tác này sẽ xoá vĩnh viễn toàn bộ lịch sử sửa chữa hiện có khỏi cơ sở dữ liệu và không thể khôi phục.'
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-700 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Xoá lịch sử ({filteredHistoryIncidents.length})
                    </button>
                  )}
              </div>
            </div>

            {filteredHistoryIncidents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
                Chưa có lịch sử sửa chữa nào phù hợp bộ lọc.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHistoryIncidents.map((inc) => {
                  const timeline = buildEffectiveTimeline(inc);
                  const relatedParts = replacements.filter(
                    (r) =>
                      (inc.deviceId && inc.deviceId !== 'custom' && r.deviceId === inc.deviceId) ||
                      (inc.deviceSn && inc.deviceSn !== 'N/A' && r.deviceSn === inc.deviceSn)
                  );
                  const isExpanded = expandedHistoryIds[inc.id] ?? true;
                  const stat = STATUS_META[inc.status] || STATUS_META.open;

                  return (
                    <div
                      key={inc.id}
                      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                    >
                      <div className="w-full px-4 py-3 bg-slate-50/70 hover:bg-slate-100/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHistoryIds((prev) => ({
                              ...prev,
                              [inc.id]: !isExpanded
                            }))
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className={`font-semibold ${stat.textClass}`}>{stat.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              Báo hỏng: {formatDateTimeVN(inc.reportedAt, true)}
                            </span>
                            {(() => {
                              const acc = getIncidentAcceptanceInfo(inc);
                              if (inc.status === 'resolved' && inc.resolvedAt) {
                                return (
                                  <>
                                    {acc.source !== 'reported' && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono tabular-nums text-slate-600">
                                          Tiếp nhận: {formatDateTimeVN(acc.timestamp, true)}
                                        </span>
                                      </>
                                    )}
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums font-semibold text-blue-700">
                                      {acc.source !== 'reported' ? 'Tiếp nhận → xong: ' : 'Thời gian xử lý: '}
                                      {formatDurationDetailed(acc.timestamp, inc.resolvedAt)}
                                    </span>
                                  </>
                                );
                              }
                              if (inc.status === 'in_progress' && acc.timestamp) {
                                return (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums font-semibold text-amber-700">
                                      Đang xử lý: {formatDurationDetailed(acc.timestamp, nowIso)}
                                    </span>
                                  </>
                                );
                              }
                              return null;
                            })()}
                          </div>
                          <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                            {inc.deviceName} · {inc.room}
                            {inc.deviceSn && inc.deviceSn !== 'N/A' ? ` (SN: ${inc.deviceSn})` : ''}
                          </p>
                        </button>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryIds((prev) => ({
                                ...prev,
                                [inc.id]: !isExpanded
                              }))
                            }
                            className="text-xs font-semibold text-blue-600 hover:text-blue-700 tabular-nums"
                          >
                            {timeline.length} mốc sự kiện {isExpanded ? '▴' : '▾'}
                          </button>
                          {currentUser?.role !== 'staff' && onDeleteIncident && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteHistoryConfirm({
                                  mode: 'single',
                                  ids: [inc.id],
                                  title: 'Xoá hồ sơ lịch sử sửa chữa này?',
                                  subtitle: `${inc.deviceName} · ${inc.room} (${formatDateTimeVN(inc.reportedAt, true)}). Hồ sơ sẽ bị xoá vĩnh viễn khỏi cơ sở dữ liệu.`
                                })
                              }
                              title="Xoá hồ sơ lịch sử này"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-600 transition"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Xoá
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="p-4 space-y-3 border-t border-slate-100">
                          <div className="space-y-2.5">
                            {timeline.map((evt) => (
                              <div
                                key={evt.id}
                                className="flex flex-col sm:flex-row sm:items-start justify-between gap-1 text-xs pb-2 border-b border-slate-100 last:border-b-0 last:pb-0"
                              >
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-bold text-slate-800">
                                      {ACTION_LABELS[evt.action] || evt.action}
                                    </span>
                                    <span aria-hidden="true" className="text-slate-300">·</span>
                                    <span className="font-medium text-slate-600">{evt.actor}</span>
                                  </div>
                                  <p className="text-slate-600">{evt.details}</p>
                                </div>
                                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                                  {formatDateTimeVN(evt.timestamp)}
                                </span>
                              </div>
                            ))}
                          </div>

                          {relatedParts.length > 0 && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1">
                              <p className="text-xs font-bold text-slate-800">
                                Vật tư / linh kiện từng thay thế cho thiết bị này:
                              </p>
                              {relatedParts.map((part) => (
                                <div
                                  key={part.id}
                                  className="flex items-center justify-between text-xs text-slate-600"
                                >
                                  <span>
                                    {part.partName} (SL: {part.quantity}) · KTV: {part.replacedBy}
                                  </span>
                                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                                    {part.cost.toLocaleString('vi-VN')} đ ({part.replacementDate})
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {deleteHistoryConfirm && (
            <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <Trash2 className="h-4 w-4" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900">
                      {deleteHistoryConfirm.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {deleteHistoryConfirm.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={deletingHistory}
                    onClick={() => setDeleteHistoryConfirm(null)}
                    className="rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="button"
                    disabled={deletingHistory}
                    onClick={async () => {
                      setDeletingHistory(true);
                      try {
                        if (deleteHistoryConfirm.mode === 'single' && onDeleteIncident) {
                          await onDeleteIncident(deleteHistoryConfirm.ids[0]);
                        } else if (deleteHistoryConfirm.mode === 'bulk' && onDeleteMultipleIncidents) {
                          await onDeleteMultipleIncidents(deleteHistoryConfirm.ids);
                        }
                        setDeleteHistoryConfirm(null);
                      } finally {
                        setDeletingHistory(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 px-3.5 py-2 text-xs font-bold text-white transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingHistory ? 'Đang xoá...' : 'Xác nhận xoá'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 4: KHO TRI THỨC HUẤN LUYỆN AI (#6)                            */}
      {/* ===================================================================== */}
      {subTab === 'knowledge_base' && (
        <div className="space-y-5">
          {kbStudioNotice && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                kbStudioNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{kbStudioNotice.text}</span>
              <button
                type="button"
                onClick={() => setKbStudioNotice(null)}
                className="p-1 hover:bg-black/5 rounded"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* KB Training Coverage KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Tổng quy tắc tri thức</span>
                <BookOpen className="h-4 w-4 text-blue-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {kbMetrics.total}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {kbMetrics.active} đang kích hoạt · {kbMetrics.paused} tạm tắt
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Độ phủ nhóm lỗi DUE</span>
                <Sparkles className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="text-2xl font-bold text-indigo-600 mt-2 tabular-nums">
                {kbMetrics.coveredCategories}/{kbMetrics.totalCategories}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Nhóm sự cố đã có quy tắc chuẩn
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Mẫu huấn luyện Few-Shot</span>
                <FlaskConical className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-emerald-600 mt-2 tabular-nums">
                {kbMetrics.withSampleCount}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Quy tắc có câu báo hỏng mẫu để kiểm thử
              </p>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>Lượt AI đã tham chiếu</span>
                <Bot className="h-4 w-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">
                {kbMetrics.totalUsage}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Áp dụng vào phân tích sự cố thực tế
              </p>
            </div>
          </div>

          {/* 2-Column Training Workbench: AI Knowledge Extraction + Evaluation Sandbox */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: AI Synthesis & Resolved Incident Mining */}
            <div className="lg:col-span-6 rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      1. Sinh quy tắc tri thức tự động bằng AI
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Dán ghi chú sửa chữa thô hoặc quy trình SOP — Gemini AI sẽ chuẩn hóa thành quy tắc kèm từ khóa và câu mẫu huấn luyện.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={kbRawExtractText}
                    onChange={(e) => setKbRawExtractText(e.target.value)}
                    placeholder="VD: Máy chiếu phòng A305 báo đèn đỏ nhấp nháy do bám bụi lưới lọc và quá nhiệt. Tháo lưới lọc thổi bụi, reset bộ đếm giờ đèn là chạy lại bình thường..."
                    className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      AI tự sinh tiêu đề, nhóm lỗi, từ khóa &amp; câu mẫu kiểm thử
                    </span>
                    <button
                      type="button"
                      disabled={kbExtracting || kbRawExtractText.trim().length < 6}
                      onClick={() => handleAiSynthesizeKb({ rawText: kbRawExtractText.trim() })}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 px-3.5 py-2 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                    >
                      {kbExtracting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      AI cấu trúc quy tắc
                    </button>
                  </div>
                </div>

                {/* Mine from resolved Firebase incidents */}
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-800">
                      Rút trích từ sự cố đã khắc phục trên Firebase ({resolvedIncidentsForKb.length})
                    </h3>
                    <span className="text-[11px] text-slate-400">Học từ ca thực tế</span>
                  </div>

                  {resolvedIncidentsForKb.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
                      Các phiếu sự cố đã hoàn tất gần đây đều đã được đồng bộ vào Kho Tri Thức (hoặc chưa có phiếu hoàn tất mới).
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                      {resolvedIncidentsForKb.map((inc) => (
                        <div
                          key={inc.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {inc.deviceName} · {inc.room}
                            </p>
                            <p className="text-[11px] text-slate-600 line-clamp-1">
                              Lỗi: {inc.description}
                            </p>
                            {inc.resolutionNotes && (
                              <p className="text-[11px] text-emerald-700 line-clamp-1">
                                Khắc phục: {inc.resolutionNotes}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                openCreateKbModal({
                                  title: `${inc.deviceName}: ${inc.description.slice(0, 80)}`,
                                  faultCategory: inc.aiCategory || AI_FAULT_CATEGORIES[0],
                                  deviceCategory: inc.deviceName,
                                  symptoms: inc.description,
                                  keywordsText: [inc.deviceName, inc.aiCategory || '']
                                    .filter(Boolean)
                                    .join(', '),
                                  severityHint: inc.severity,
                                  preferredTechnician:
                                    (inc.acceptedBy || inc.responderName || '')
                                      .replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '')
                                      .trim(),
                                  solutionSteps:
                                    inc.resolutionNotes ||
                                    inc.aiSuggestedSolution ||
                                    'Kiểm tra và khắc phục tại hiện trường.',
                                  sampleReport: inc.description
                                })
                              }
                              className="rounded-lg border border-slate-200 bg-white hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
                            >
                              Điền nhanh
                            </button>
                            <button
                              type="button"
                              disabled={kbExtractingIncidentId === inc.id}
                              onClick={() =>
                                handleAiSynthesizeKb(
                                  {
                                    deviceName: inc.deviceName,
                                    room: inc.room,
                                    description: inc.description,
                                    resolutionNotes: inc.resolutionNotes || inc.aiSuggestedSolution,
                                    acceptedBy: (inc.acceptedBy || inc.responderName || '')
                                      .replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '')
                                      .trim()
                                  },
                                  inc.id
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 px-2.5 py-1.5 text-[11px] font-semibold text-white transition whitespace-nowrap shrink-0"
                            >
                              {kbExtractingIncidentId === inc.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              Sinh AI
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Interactive Sandbox + Batch Training Accuracy Evaluation */}
            <div className="lg:col-span-6 rounded-xl bg-white border border-slate-200 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      2. Kiểm thử &amp; đánh giá độ chính xác huấn luyện AI
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Kiểm tra từng câu báo hỏng hoặc chạy đánh giá hàng loạt trên tập câu mẫu để đo tỷ lệ phân loại đúng của Gemini AI.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={kbEvaluating || kbMetrics.withSampleCount === 0}
                    onClick={handleEvaluateKnowledgeBase}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-blue-700 transition whitespace-nowrap shrink-0"
                  >
                    {kbEvaluating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FlaskConical className="h-3.5 w-3.5" />
                    )}
                    Đánh giá tập mẫu ({Math.min(kbMetrics.withSampleCount, 10)})
                  </button>
                </div>

                <form onSubmit={handleTestKbClassification} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={kbTestInput}
                    onChange={(e) => setKbTestInput(e.target.value)}
                    placeholder="Nhập thử câu báo hỏng (VD: Phòng H101 micro không dây bị hú rít và mất tiếng)..."
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={kbTesting || !kbTestInput.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 px-4 py-2 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                  >
                    {kbTesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Kiểm thử 1 câu
                  </button>
                </form>

                {kbTestError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {kbTestError}
                  </p>
                )}

                {kbTestResult && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      <span className="text-blue-700">{kbTestResult.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{kbTestResult.detectedRoom}</span>
                      <span aria-hidden="true">·</span>
                      <span>{kbTestResult.detectedDeviceName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Mức độ: {SEVERITY_META[kbTestResult.severity]?.label || kbTestResult.severity || 'Trung bình'}
                      </span>
                      {kbTestResult.recommendedTechnician && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700">
                            Đề xuất KTV: {kbTestResult.recommendedTechnician.name}
                          </span>
                        </>
                      )}
                    </div>
                    {Array.isArray(kbTestResult.matchedKbTitles) && kbTestResult.matchedKbTitles.length > 0 && (
                      <p className="text-slate-600">
                        Tri thức khớp: {kbTestResult.matchedKbTitles.join(' · ')}
                      </p>
                    )}
                    <p className="text-slate-700 whitespace-pre-line">
                      {kbTestResult.suggestedSolution}
                    </p>
                  </div>
                )}

                {kbEvalError && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {kbEvalError}
                  </p>
                )}

                {kbEvalSummary && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900">
                        Kết quả kiểm chuẩn ({kbEvalSummary.totalTested} mẫu)
                      </span>
                      <div className="flex flex-wrap items-center gap-3 tabular-nums">
                        <span className="font-semibold text-emerald-700">
                          Nhóm lỗi đúng: {kbEvalSummary.categoryMatches}/{kbEvalSummary.totalTested} ({kbEvalSummary.categoryAccuracy}%)
                        </span>
                        <span className="font-semibold text-blue-700">
                          Mức độ đúng: {kbEvalSummary.severityMatches}/{kbEvalSummary.totalTested} ({kbEvalSummary.severityAccuracy}%)
                        </span>
                        <span className="font-semibold text-slate-700">
                          Khớp nguồn KB: {kbEvalSummary.kbGroundMatches}/{kbEvalSummary.totalTested}
                        </span>
                      </div>
                    </div>

                    <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg bg-white">
                      <table className="w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-1.5 px-2.5">Câu báo hỏng mẫu</th>
                            <th className="py-1.5 px-2.5">Kỳ vọng</th>
                            <th className="py-1.5 px-2.5">AI dự đoán</th>
                            <th className="py-1.5 px-2.5 text-right">Kết quả</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(Array.isArray(kbEvalSummary.results) ? kbEvalSummary.results : []).map((r) => (
                            <tr key={r.kbId}>
                              <td className="py-1.5 px-2.5 text-slate-700 max-w-[180px] truncate" title={r.sampleReport}>
                                {r.sampleReport}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-600">{r.expectedCategory}</td>
                              <td className="py-1.5 px-2.5 text-slate-900 font-medium">{r.predictedCategory}</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold tabular-nums">
                                <span className={r.categoryMatched ? 'text-emerald-600' : 'text-rose-600'}>
                                  {r.categoryMatched ? 'Khớp' : 'Lệch'} ({r.confidence}%)
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Knowledge Base Rules Repository List */}
          <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Kho quy tắc &amp; dữ liệu huấn luyện ({filteredKb.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Quản lý tri thức chuẩn hóa theo từng nhóm thiết bị DUE, hỗ trợ nhập/xuất JSON &amp; CSV.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={kbSearch}
                    onChange={(e) => setKbSearch(e.target.value)}
                    placeholder="Tìm từ khóa, triệu chứng..."
                    className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 w-48"
                  />
                </div>
                <select
                  value={kbCategoryFilter}
                  onChange={(e) => setKbCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white text-slate-700"
                >
                  <option value="all">Tất cả nhóm lỗi</option>
                  {AI_FAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <input
                  ref={kbImportInputRef}
                  type="file"
                  accept=".json,.csv"
                  onChange={handleImportKbFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => kbImportInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Nhập JSON/CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportKbJson}
                  disabled={knowledgeBase.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  Xuất JSON
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setKbSeeding(true);
                    try {
                      await onSeedDefaultKb();
                    } finally {
                      setKbSeeding(false);
                    }
                  }}
                  disabled={kbSeeding}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition whitespace-nowrap shrink-0"
                >
                  {kbSeeding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookOpen className="h-3.5 w-3.5" />}
                  Nạp {DEFAULT_KNOWLEDGE_BASE_ENTRIES.length} mẫu DUE
                </button>
                <button
                  type="button"
                  onClick={() => openCreateKbModal()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white transition whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm tri thức mới
                </button>
              </div>
            </div>

            {filteredKb.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-700">
                  Kho tri thức AI chưa có dữ liệu phù hợp
                </p>
                <p className="text-xs text-slate-500">
                  Bấm &quot;Nạp {DEFAULT_KNOWLEDGE_BASE_ENTRIES.length} mẫu DUE&quot; để tạo bộ quy tắc chuẩn, hoặc dán ghi chú để AI tự động cấu trúc quy tắc mới.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredKb.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl border p-4 space-y-2.5 transition ${
                      entry.isActive
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200 bg-slate-50/70 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-semibold text-blue-700">{entry.faultCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.deviceCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span>Mức độ: {SEVERITY_META[entry.severityHint]?.label || entry.severityHint}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">Dùng {entry.usageCount} lần</span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 mt-1">{entry.title}</h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {entry.sampleReport && (
                          <button
                            type="button"
                            onClick={() => handleRunSampleCheck(entry.sampleReport!)}
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition"
                            title="Chạy thử câu báo hỏng mẫu qua AI"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditKbModal(entry)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
                          title="Chỉnh sửa tri thức"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteKbEntry(entry.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                          title="Xóa tri thức"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {entry.symptoms && (
                      <p className="text-xs text-slate-600">{entry.symptoms}</p>
                    )}

                    <p className="text-xs text-slate-700 whitespace-pre-line bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                      {entry.solutionSteps}
                    </p>

                    {entry.sampleReport && (
                      <p className="text-[11px] text-slate-600 italic">
                        Mẫu huấn luyện: &ldquo;{entry.sampleReport}&rdquo;
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                      <span className="truncate">
                        Từ khóa: {(entry.keywords || []).join(', ') || '—'}
                        {entry.preferredTechnician ? ` · KTV: ${entry.preferredTechnician}` : ''}
                      </span>

                      <button
                        type="button"
                        onClick={() => onUpdateKbEntry(entry.id, { isActive: !entry.isActive })}
                        className={`font-semibold transition shrink-0 ${
                          entry.isActive ? 'text-emerald-600 hover:text-emerald-700' : 'text-slate-500 hover:text-slate-700'
                        }`}
                      >
                        {entry.isActive ? 'Đang kích hoạt' : 'Đang tạm tắt'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: PHÂN CÔNG KỸ THUẬT VIÊN (ĐỒNG BỘ TELEGRAM)                     */}
      {/* ===================================================================== */}
      {assignModalIncident && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Phân công tiếp nhận &amp; Giao việc theo nhóm
              </h3>
              <button
                type="button"
                onClick={() => setAssignModalIncident(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {assignModalIncident.deviceName} · {assignModalIncident.room}
              </p>
              <p className="text-slate-600">{assignModalIncident.description}</p>
              {assignModalIncident.recommendedTechnician && (
                <p className="text-blue-700 font-medium">
                  Đề xuất AI: {assignModalIncident.recommendedTechnician}
                </p>
              )}
            </div>

            {/* Mode Switcher: Individual vs Group (2/4/6 people) */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setAssignMode('individual')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  assignMode === 'individual'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Cá nhân (1 người)
              </button>
              <button
                type="button"
                onClick={() => setAssignMode('team')}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  assignMode === 'team'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Giao nhóm (2 / 4 / 6 người)
              </button>
            </div>

            {assignMode === 'team' && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-950">Quy mô nhóm thực hiện:</span>
                  <div className="flex items-center gap-1.5">
                    {[2, 4, 6, 8].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setAssignTeamSize(sz)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                          assignTeamSize === sz
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        {sz} người
                      </button>
                    ))}
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={assignTeamSize}
                      onChange={(e) => setAssignTeamSize(Math.max(2, Math.min(20, Number(e.target.value) || 2)))}
                      className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-center text-slate-900"
                      title="Số người tùy chỉnh"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-indigo-800 leading-relaxed">
                  Chỉ định <b>1 Trưởng nhóm</b> chịu trách nhiệm bấm <b>[👑 Trưởng nhóm Nhận Việc]</b> và gửi báo cáo hoàn thành (văn bản hoặc ảnh nghiệm thu) ngay trên Bot Telegram.
                </p>
              </div>
            )}

            {telegramTeamMembers.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  {assignMode === 'team'
                    ? '1. Chọn 1 Trưởng nhóm nhận việc:'
                    : 'Chọn nhanh thành viên đội kỹ thuật:'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {telegramTeamMembers.map((m) => {
                    const isLeaderSelected =
                      customTechName.trim() === m.name &&
                      (customTechUsername.trim().replace(/^@+/, '') === (m.username || '').replace(/^@+/, ''));
                    return (
                      <button
                        key={`${m.name}-${m.username || ''}`}
                        type="button"
                        disabled={assignBusy}
                        onClick={async () => {
                          if (assignMode === 'team') {
                            setCustomTechName(m.name);
                            setCustomTechUsername(m.username ? `@${m.username}` : '');
                            setAssignLeaderTelegramId(m.telegramUserId || '');
                            setAssignSelectedMembers((prev) => prev.filter((name) => name !== m.name));
                            return;
                          }
                          setAssignBusy(true);
                          try {
                            await onAssignIncident(
                              assignModalIncident.id,
                              m.name,
                              m.username,
                              m.telegramUserId,
                              { assignmentMode: 'individual', teamSize: 1, teamMembers: [] }
                            );
                            setAssignModalIncident(null);
                          } finally {
                            setAssignBusy(false);
                          }
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                          assignMode === 'team' && isLeaderSelected
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700'
                        }`}
                      >
                        {assignMode === 'team' ? '👑 ' : ''}{m.name} {m.username ? `(@${m.username})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {assignMode === 'team' && telegramTeamMembers.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  2. Chọn thành viên phối hợp (tùy chọn — {assignSelectedMembers.length}/{Math.max(1, assignTeamSize - 1)}):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {telegramTeamMembers
                    .filter((m) => m.name !== customTechName.trim())
                    .map((m) => {
                      const picked = assignSelectedMembers.includes(m.name);
                      return (
                        <button
                          key={`mem-${m.name}-${m.username || ''}`}
                          type="button"
                          onClick={() =>
                            setAssignSelectedMembers((prev) =>
                              prev.includes(m.name)
                                ? prev.filter((n) => n !== m.name)
                                : [...prev, m.name]
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                            picked
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          {picked ? '✓ ' : '+ '}{m.name}
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!customTechName.trim() && !customTechUsername.trim()) return;
                setAssignBusy(true);
                try {
                  const extraNames = assignExtraMembersText
                    .split(/[,;]+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  const mergedMembers = Array.from(new Set([...assignSelectedMembers, ...extraNames]));
                  await onAssignIncident(
                    assignModalIncident.id,
                    customTechName.trim() || customTechUsername.trim(),
                    customTechUsername.trim() || undefined,
                    assignLeaderTelegramId || undefined,
                    assignMode === 'team'
                      ? {
                          assignmentMode: 'team',
                          teamSize: Math.max(assignTeamSize, mergedMembers.length + 1),
                          teamMembers: mergedMembers
                        }
                      : { assignmentMode: 'individual', teamSize: 1, teamMembers: [] }
                  );
                  setAssignModalIncident(null);
                } finally {
                  setAssignBusy(false);
                }
              }}
              className="space-y-2.5 pt-2 border-t border-slate-100"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customTechName}
                  onChange={(e) => {
                    setCustomTechName(e.target.value);
                    setAssignLeaderTelegramId('');
                  }}
                  placeholder={assignMode === 'team' ? 'Tên Trưởng nhóm *' : 'Tên kỹ thuật viên...'}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
                <input
                  type="text"
                  value={customTechUsername}
                  onChange={(e) => {
                    setCustomTechUsername(e.target.value);
                    setAssignLeaderTelegramId('');
                  }}
                  placeholder={assignMode === 'team' ? '@username Trưởng nhóm' : '@username Telegram (tùy chọn)'}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              {assignMode === 'team' && (
                <input
                  type="text"
                  value={assignExtraMembersText}
                  onChange={(e) => setAssignExtraMembersText(e.target.value)}
                  placeholder="Nhập thêm tên thành viên khác (cách nhau bằng dấu phẩy, tùy chọn)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              )}

              <button
                type="submit"
                disabled={assignBusy || (!customTechName.trim() && !customTechUsername.trim())}
                className={`w-full rounded-lg disabled:bg-slate-300 py-2.5 text-xs font-bold text-white transition ${
                  assignMode === 'team'
                    ? 'bg-indigo-600 hover:bg-indigo-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {assignBusy
                  ? 'Đang đồng bộ...'
                  : assignMode === 'team'
                  ? `Giao nhóm ${assignTeamSize} người cho Trưởng nhóm & Gửi Telegram`
                  : 'Xác nhận phân công & Đồng bộ Telegram'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: HOÀN TẤT SỬA CHỮA (+ LƯU VÀO KHO TRI THỨC)                    */}
      {/* ===================================================================== */}
      {resolveModalIncident && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setResolveBusy(true);
              try {
                const finalNotes = resolveNotes.trim() || 'Đã kiểm tra và khắc phục hoàn tất';
                await onResolveIncident(resolveModalIncident.id, finalNotes);
                if (saveToKbOnResolve) {
                  await onAddKbEntry({
                    title: `${resolveModalIncident.deviceName}: ${resolveModalIncident.description.slice(0, 60)}`,
                    faultCategory: resolveModalIncident.aiCategory || AI_FAULT_CATEGORIES[0],
                    deviceCategory: resolveModalIncident.deviceName,
                    symptoms: resolveModalIncident.description,
                    keywords: [
                      resolveModalIncident.deviceName,
                      resolveModalIncident.room,
                      resolveModalIncident.aiCategory || ''
                    ].filter(Boolean),
                    severityHint: resolveModalIncident.severity,
                    preferredTechnician:
                      resolveModalIncident.acceptedBy?.replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '').trim() ||
                      currentUser?.name,
                    solutionSteps: finalNotes,
                    sampleReport: resolveModalIncident.description,
                    isActive: true,
                    createdBy: currentUser?.name || 'Kỹ thuật viên DUE'
                  });
                }
                setResolveModalIncident(null);
              } finally {
                setResolveBusy(false);
              }
            }}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Xác nhận hoàn tất sửa chữa
              </h3>
              <button
                type="button"
                onClick={() => setResolveModalIncident(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <p className="font-bold text-slate-900">
                {resolveModalIncident.deviceName} · {resolveModalIncident.room}
              </p>
              <p className="text-slate-600">{resolveModalIncident.description}</p>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Phương án &amp; kết quả khắc phục *
              </label>
              <textarea
                required
                rows={4}
                value={resolveNotes}
                onChange={(e) => setResolveNotes(e.target.value)}
                placeholder="Ghi rõ nguyên nhân và cách khắc phục để lưu lịch sử sửa chữa..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToKbOnResolve}
                onChange={(e) => setSaveToKbOnResolve(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              Lưu phương án này vào Kho Tri Thức để huấn luyện AI
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setResolveModalIncident(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={resolveBusy}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white"
              >
                {resolveBusy ? 'Đang lưu...' : 'Hoàn tất & Lưu Firebase'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: XEM CHI TIẾT LỊCH SỬ SỬA CHỮA PHIẾU                           */}
      {/* ===================================================================== */}
      {timelineIncident && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Lịch sử sửa chữa · {timelineIncident.deviceName}
                </h3>
                <p className="text-xs text-slate-500">
                  {timelineIncident.room}
                  {timelineIncident.deviceSn && timelineIncident.deviceSn !== 'N/A'
                    ? ` · SN: ${timelineIncident.deviceSn}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineIncident(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const acc = getIncidentAcceptanceInfo(timelineIncident);
              const durationText =
                timelineIncident.status === 'resolved' && timelineIncident.resolvedAt
                  ? formatDurationDetailed(acc.timestamp, timelineIncident.resolvedAt)
                  : timelineIncident.status === 'in_progress'
                  ? `Đang xử lý: ${formatDurationDetailed(acc.timestamp, nowIso)}`
                  : 'Chờ tiếp nhận';
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div>
                    <span className="text-[11px] text-slate-500 block">
                      {acc.source !== 'reported' ? 'Tiếp nhận xử lý' : 'Thời gian báo hỏng'}
                    </span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {formatDateTimeVN(acc.timestamp, true)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">Hoàn thành</span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {timelineIncident.resolvedAt
                        ? formatDateTimeVN(timelineIncident.resolvedAt, true)
                        : 'Chưa hoàn thành'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-500 block">
                      TG tiếp nhận → xong
                    </span>
                    <span className="font-bold text-blue-700 tabular-nums">{durationText}</span>
                  </div>
                </div>
              );
            })()}

            <div className="space-y-3">
              {buildEffectiveTimeline(timelineIncident).map((evt) => (
                <div key={evt.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {ACTION_LABELS[evt.action] || evt.action}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateTimeVN(evt.timestamp, true)}
                    </span>
                  </div>
                  <p className="text-slate-600">Người thực hiện: {evt.actor}</p>
                  <p className="text-slate-800">{evt.details}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: THÊM / SỬA TRI THỨC HUẤN LUYỆN AI (#6)                         */}
      {/* ===================================================================== */}
      {isKbModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveKbForm}
            className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-5 space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {editingKb ? 'Chỉnh sửa tri thức huấn luyện AI' : 'Thêm tri thức huấn luyện AI mới'}
              </h3>
              <button
                type="button"
                onClick={() => setIsKbModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Tiêu đề tình huống lỗi * <span className="font-normal text-slate-400">({kbForm.title.length}/200)</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={kbForm.title}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="VD: Máy chiếu Sony mất tín hiệu HDMI từ bàn giáo viên"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Nhóm phân loại lỗi
                </label>
                <select
                  value={kbForm.faultCategory}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, faultCategory: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900"
                >
                  {AI_FAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Loại thiết bị áp dụng
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={kbForm.deviceCategory}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, deviceCategory: e.target.value }))}
                  placeholder="VD: Máy chiếu, Micro không dây..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Mức độ đề xuất mặc định
                </label>
                <select
                  value={kbForm.severityHint}
                  onChange={(e) =>
                    setKbForm((prev) => ({
                      ...prev,
                      severityHint: e.target.value as IncidentSeverity
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white text-slate-900"
                >
                  <option value="low">Thấp</option>
                  <option value="medium">Trung bình</option>
                  <option value="high">Cao</option>
                  <option value="urgent">Khẩn cấp</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Kỹ thuật viên chuyên trách gợi ý
                </label>
                <input
                  type="text"
                  list="due-technicians-list"
                  maxLength={120}
                  value={kbForm.preferredTechnician}
                  onChange={(e) =>
                    setKbForm((prev) => ({ ...prev, preferredTechnician: e.target.value }))
                  }
                  placeholder="Tên KTV trong đội kỹ thuật"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
                <datalist id="due-technicians-list">
                  {technicianChoices.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Từ khóa nhận diện (cách nhau bởi dấu phẩy, tối đa 30 từ khóa)
                </label>
                <input
                  type="text"
                  value={kbForm.keywordsText}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, keywordsText: e.target.value }))}
                  placeholder="hdmi, no signal, không lên hình, mất tín hiệu"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Triệu chứng nhận dạng <span className="font-normal text-slate-400">({kbForm.symptoms.length}/1500)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={kbForm.symptoms}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, symptoms: e.target.value }))}
                  placeholder="Mô tả biểu hiện khi thiết bị gặp sự cố này..."
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Quy trình kiểm tra &amp; khắc phục chuẩn * <span className="font-normal text-slate-400">({kbForm.solutionSteps.length}/3000)</span>
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={3000}
                  value={kbForm.solutionSteps}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, solutionSteps: e.target.value }))}
                  placeholder="Bước 1: ...&#10;Bước 2: ..."
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Câu báo hỏng mẫu (huấn luyện Few-Shot &amp; kiểm chuẩn) <span className="font-normal text-slate-400">({kbForm.sampleReport.length}/600)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={kbForm.sampleReport}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, sampleReport: e.target.value }))}
                  placeholder="VD: Phòng A302 máy chiếu bật không lên nguồn, đèn báo đỏ nhấp nháy"
                  className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsKbModalOpen(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={kbSaving}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white"
              >
                {kbSaving ? 'Đang lưu...' : 'Lưu tri thức AI'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
