import type { Express, Request, Response } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { AI_FAULT_CATEGORIES } from '../data/knowledgeBaseDefaults.ts';
import { INITIAL_USERS } from '../data/mockData.ts';
import { normalizeRoomName, formatRoomDisplay, type TelegramTeamMember } from '../lib/telegramRoomQr.ts';
import type {
  AiIncidentAnalysisResult,
  AiTechnicianSuggestion,
  Device,
  IncidentReport,
  IncidentSeverity,
  KbEvaluationItemResult,
  KbEvaluationSummary,
  KnowledgeBaseDraft,
  KnowledgeBaseEntry
} from '../types.ts';

function sanitizeText(val: unknown, maxLen = 1000): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

function formatGeminiUpstreamError(err: any, fallbackAction: string): { status: number; message: string } {
  const raw = String(err?.message || err || '');
  const upper = raw.toUpperCase();
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 403,
      message:
        'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa có quyền truy cập. Vui lòng kiểm tra lại khóa trong mục Settings > Secrets.'
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429')) {
    return {
      status: 429,
      message:
        'Khóa GEMINI_API_KEY đã hết hạn mức sử dụng tạm thời. Vui lòng thử lại sau hoặc chọn khóa API có bật thanh toán trong Settings > Secrets.'
    };
  }
  return {
    status: 502,
    message: `Không thể ${fallbackAction} qua Gemini AI: ${raw || 'Lỗi dịch vụ AI'}`
  };
}

const MISSING_KEY_GUIDANCE =
  'Máy chủ chưa được gắn khóa GEMINI_API_KEY. Vui lòng vào Settings > Secrets trong AI Studio để chọn hoặc thêm biến GEMINI_API_KEY, sau đó tải lại ứng dụng.';

function normalizeVietnamese(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

interface TechnicianStats {
  name: string;
  username?: string;
  telegramUserId?: string;
  activeWorkload: number;
  resolvedTotal: number;
  resolvedByCategory: Record<string, number>;
}

function buildTechnicianPool(
  teamMembers: TelegramTeamMember[],
  incidents: IncidentReport[]
): TechnicianStats[] {
  const map = new Map<string, TechnicianStats>();

  const upsert = (name: string, username?: string, telegramUserId?: string) => {
    const cleanName = name.replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '').trim();
    if (!cleanName) return;
    const key = normalizeVietnamese(cleanName);
    const existing = map.get(key);
    if (existing) {
      if (!existing.username && username) existing.username = username;
      if (!existing.telegramUserId && telegramUserId) existing.telegramUserId = telegramUserId;
    } else {
      map.set(key, {
        name: cleanName,
        username,
        telegramUserId,
        activeWorkload: 0,
        resolvedTotal: 0,
        resolvedByCategory: {}
      });
    }
  };

  for (const m of teamMembers) {
    upsert(m.name || m.username || '', m.username, m.telegramUserId);
  }
  for (const u of INITIAL_USERS) {
    if (u.role === 'technician') {
      upsert(u.name);
    }
  }

  for (const inc of incidents) {
    const rawTech = inc.acceptedBy || inc.responderName || '';
    const cleanTech = rawTech.replace(/\s*\(Kỹ thuật DUE\)\s*/gi, '').trim();
    if (!cleanTech) continue;
    upsert(cleanTech);
    const stat = map.get(normalizeVietnamese(cleanTech));
    if (!stat) continue;

    if (inc.status === 'in_progress') {
      stat.activeWorkload += 1;
    } else if (inc.status === 'resolved') {
      stat.resolvedTotal += 1;
      const catKey = inc.aiCategory || inc.deviceName || 'Chung';
      stat.resolvedByCategory[catKey] = (stat.resolvedByCategory[catKey] || 0) + 1;
    }
  }

  return Array.from(map.values());
}

function rankKnowledgeBaseMatches(
  text: string,
  kbEntries: KnowledgeBaseEntry[]
): KnowledgeBaseEntry[] {
  const normText = normalizeVietnamese(text);
  const textTokens = normText.split(/\s+/).filter((t) => t.length >= 3);

  const scored = kbEntries
    .filter((entry) => entry.isActive !== false)
    .map((entry) => {
      let score = 0;
      const keywords = Array.isArray(entry.keywords) ? entry.keywords : [];
      for (const kw of keywords) {
        const normKw = normalizeVietnamese(kw);
        if (normKw && normText.includes(normKw)) {
          score += 4;
        }
      }
      if (entry.deviceCategory && normText.includes(normalizeVietnamese(entry.deviceCategory))) {
        score += 3;
      }
      if (entry.faultCategory && normText.includes(normalizeVietnamese(entry.faultCategory.split(' ')[0]))) {
        score += 2;
      }
      const normTitle = normalizeVietnamese(entry.title || '');
      const normSymptoms = normalizeVietnamese(entry.symptoms || '');
      const normSample = normalizeVietnamese(entry.sampleReport || '');
      for (const tok of textTokens) {
        if (normTitle.includes(tok)) score += 1.5;
        if (normSymptoms.includes(tok)) score += 1;
        if (normSample.includes(tok)) score += 1;
      }
      return { entry, score };
    })
    .sort((a, b) => b.score - a.score || (b.entry.usageCount || 0) - (a.entry.usageCount || 0));

  const matched = scored.filter((s) => s.score > 0).slice(0, 6).map((s) => s.entry);
  return matched.length > 0 ? matched : kbEntries.filter((e) => e.isActive !== false).slice(0, 6);
}

function scoreTechnicianSuggestions(
  techPool: TechnicianStats[],
  category: string,
  matchedKb: KnowledgeBaseEntry[],
  aiPreferredName?: string,
  aiReason?: string
): { primary: AiTechnicianSuggestion | null; alternatives: AiTechnicianSuggestion[] } {
  if (techPool.length === 0) {
    return { primary: null, alternatives: [] };
  }

  const kbPreferredNames = new Set(
    matchedKb
      .map((k) => normalizeVietnamese(k.preferredTechnician || ''))
      .filter(Boolean)
  );
  const normAiName = normalizeVietnamese(aiPreferredName || '');

  const ranked: AiTechnicianSuggestion[] = techPool
    .map((t) => {
      const normName = normalizeVietnamese(t.name);
      const normUser = normalizeVietnamese(t.username || '');
      const resolvedSimilar = Object.entries(t.resolvedByCategory).reduce((sum, [cat, count]) => {
        if (
          normalizeVietnamese(cat).includes(normalizeVietnamese(category.split(' ')[0])) ||
          normalizeVietnamese(category).includes(normalizeVietnamese(cat))
        ) {
          return sum + count;
        }
        return sum;
      }, 0);

      let score = 60;
      if (kbPreferredNames.has(normName)) score += 20;
      if (normAiName && (normName.includes(normAiName) || normAiName.includes(normName) || (normUser && normAiName.includes(normUser)))) {
        score += 18;
      }
      score += Math.min(resolvedSimilar * 5, 15);
      score += Math.min(t.resolvedTotal * 2, 10);
      score -= t.activeWorkload * 8;
      score = Math.max(25, Math.min(99, score));

      const reasonParts: string[] = [];
      if (normAiName && (normName.includes(normAiName) || normAiName.includes(normName)) && aiReason) {
        reasonParts.push(aiReason);
      }
      if (kbPreferredNames.has(normName)) {
        reasonParts.push(`Chuyên trách nhóm "${category}" theo Kho Tri Thức`);
      }
      if (resolvedSimilar > 0) {
        reasonParts.push(`Đã xử lý ${resolvedSimilar} ca tương tự`);
      }
      reasonParts.push(
        t.activeWorkload === 0
          ? 'Đang rảnh (0 ca đang xử lý)'
          : `Đang phụ trách ${t.activeWorkload} ca`
      );

      return {
        name: t.name,
        username: t.username,
        telegramUserId: t.telegramUserId,
        reason: reasonParts.join(' · '),
        activeWorkload: t.activeWorkload,
        resolvedSimilarCount: resolvedSimilar,
        matchScore: score
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore || a.activeWorkload - b.activeWorkload);

  return {
    primary: ranked[0] || null,
    alternatives: ranked.slice(1, 4)
  };
}

export function registerAiTriageRoutes(
  app: Express,
  getFirestoreDb: () => any
) {
  async function loadServerContext() {
    const db = getFirestoreDb();
    let devicesList: Device[] = [];
    let incidentsList: IncidentReport[] = [];
    let kbList: KnowledgeBaseEntry[] = [];
    let teamMembers: TelegramTeamMember[] = [];

    if (db) {
      const [devSnap, incSnap, kbSnap, cfgSnap] = await Promise.all([
        getDocs(collection(db, 'devices')).catch(() => null),
        getDocs(collection(db, 'incidents')).catch(() => null),
        getDocs(collection(db, 'ai_knowledge_base')).catch(() => null),
        getDoc(doc(db, 'settings', 'app_config')).catch(() => null)
      ]);

      if (devSnap) {
        devicesList = devSnap.docs
          .filter((d) => d.id !== '_settings')
          .map((d) => ({ id: d.id, ...(d.data() as any) } as Device));
      }
      if (incSnap) {
        incidentsList = incSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as IncidentReport));
      }
      if (kbSnap) {
        kbList = kbSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as KnowledgeBaseEntry));
      }
      if (cfgSnap && cfgSnap.exists()) {
        const cfg = cfgSnap.data() as any;
        if (Array.isArray(cfg?.telegramTeamMembers)) {
          teamMembers = cfg.telegramTeamMembers;
        }
      }
    }

    return { devicesList, incidentsList, kbList, teamMembers };
  }

  async function analyzeIncidentCore(
    ai: GoogleGenAI,
    context: {
      devicesList: Device[];
      incidentsList: IncidentReport[];
      kbList: KnowledgeBaseEntry[];
      teamMembers: TelegramTeamMember[];
    },
    input: {
      description: string;
      roomHint?: string;
      deviceHint?: string;
    }
  ): Promise<AiIncidentAnalysisResult> {
    const { devicesList, incidentsList, kbList, teamMembers } = context;
    const description = sanitizeText(input.description, 2000);
    const roomHint = sanitizeText(input.roomHint, 100);
    const deviceHint = sanitizeText(input.deviceHint, 160);

    const matchedKb = rankKnowledgeBaseMatches(
      `${description} ${roomHint} ${deviceHint}`,
      kbList
    );
    const techPool = buildTechnicianPool(teamMembers, incidentsList);

    const roomDeviceMap = new Map<
      string,
      {
        room: string;
        lectureHall: string;
        faculty: string;
        devices: Array<{ id: string; sn: string; name: string; category: string }>;
      }
    >();
    for (const dev of devicesList) {
      const rm = dev.location?.room?.trim();
      if (!rm) continue;
      const key = normalizeRoomName(rm);
      if (!roomDeviceMap.has(key)) {
        roomDeviceMap.set(key, {
          room: rm,
          lectureHall: dev.location?.lectureHall || '',
          faculty: dev.location?.faculty || '',
          devices: []
        });
      }
      roomDeviceMap.get(key)!.devices.push({
        id: dev.id,
        sn: dev.serialNumber,
        name: dev.name,
        category: dev.category
      });
    }

    const normCombined = normalizeVietnamese(`${description} ${roomHint}`);
    const allRooms = Array.from(roomDeviceMap.values());
    const mentionedRooms = allRooms.filter(
      (r) =>
        normCombined.includes(normalizeRoomName(r.room)) ||
        normCombined.includes(normalizeVietnamese(r.room))
    );
    const catalogSlice = (mentionedRooms.length > 0 ? mentionedRooms : allRooms.slice(0, 25))
      .slice(0, 15)
      .map((r) => ({
        room: r.room,
        lectureHall: r.lectureHall,
        faculty: r.faculty,
        devices: r.devices.slice(0, 8)
      }));

    const kbContext = matchedKb.map((k) => ({
      id: k.id,
      title: k.title,
      faultCategory: k.faultCategory,
      deviceCategory: k.deviceCategory,
      symptoms: k.symptoms,
      keywords: k.keywords,
      severityHint: k.severityHint,
      preferredTechnician: k.preferredTechnician || '',
      sampleReport: k.sampleReport || '',
      solutionSteps: k.solutionSteps
    }));

    const techContext = techPool.map((t) => ({
      name: t.name,
      username: t.username ? `@${t.username}` : '',
      activeWorkload: t.activeWorkload,
      resolvedTotal: t.resolvedTotal,
      resolvedByCategory: t.resolvedByCategory
    }));

    const prompt = `Bạn là Hệ thống AI Điều phối Sự cố Cơ sở Vật chất tại Trường Đại học Kinh tế - Đại học Đà Nẵng (DUE).
Hãy phân tích nội dung báo hỏng dưới đây và trả về JSON chính xác theo schema.

NỘI DUNG BÁO HỎNG:
"${description}"
${roomHint ? `Gợi ý phòng từ người dùng: "${roomHint}"` : ''}
${deviceHint ? `Gợi ý thiết bị từ người dùng: "${deviceHint}"` : ''}

DANH MỤC PHÂN LOẠI CHUẨN (bắt buộc chọn đúng 1 giá trị trong danh sách sau):
${JSON.stringify(AI_FAULT_CATEGORIES)}

DANH MỤC PHÒNG HỌC & THIẾT BỊ HIỆN CÓ TRONG HỆ THỐNG:
${JSON.stringify(catalogSlice)}

KHO TRI THỨC HUẤN LUYỆN AI & CÁC MẪU FEW-SHOT CHUẨN (BẮT BUỘC HỌC THEO CÁC MẪU sampleReport -> faultCategory / severityHint / solutionSteps NẾU TƯƠNG ĐỒNG):
${JSON.stringify(kbContext)}

ĐỘI NGŨ KỸ THUẬT VIÊN & TẢI CÔNG VIỆC HIỆN TẠI:
${JSON.stringify(techContext)}

YÊU CẦU XỬ LÝ:
1. "category": Chọn đúng 1 nhóm lỗi phù hợp nhất trong danh mục phân loại chuẩn (ưu tiên nhất quán với Kho Tri Thức nếu trùng triệu chứng/mẫu).
2. "detectedRoom": Tên phòng học nhận diện được (ví dụ "Phòng A302", nếu không thấy trong văn bản hoặc gợi ý thì để "Chưa xác định").
3. "detectedLectureHall": Khu giảng đường tương ứng (ví dụ "Giảng đường A", ưu tiên lấy từ danh mục phòng học; nếu suy luận từ mã phòng như A302 -> "Giảng đường A", H101 -> "Khu H", D105 -> "Giảng đường D").
4. "detectedFaculty": Đơn vị/Khoa quản lý phòng (nếu có trong danh mục, mặc định "Phòng Cơ sở vật chất").
5. "detectedDeviceName": Tên thiết bị cụ thể (ưu tiên khớp tên thiết bị trong danh mục phòng nếu có, ví dụ "Máy chiếu Viewsonic PA503XE" hoặc "Dây cáp HDMI").
6. "detectedDeviceSn": Mã SN thiết bị nếu khớp được trong danh mục, nếu không có để "N/A".
7. "severity": Đánh giá mức độ nghiêm trọng: "low", "medium", "high", hoặc "urgent" ("urgent" khi chập điện/cháy nổ/mất điện/ngừng hoàn toàn lớp học, "high" khi thiết bị giảng dạy chính như máy chiếu/micro hỏng không dạy được, "medium" khi điều hòa/quạt/mạng chập chờn vẫn dạy tạm, "low" khi bàn ghế lẻ/lỗi nhẹ). Tham khảo severityHint từ Kho Tri Thức nếu khớp.
8. "severityReason": Giải thích ngắn gọn lý do chọn mức độ (tiếng Việt).
9. "confidence": Độ tự tin phân tích từ 1 đến 100.
10. "summary": Tóm tắt ngắn gọn 1 câu tình trạng sự cố.
11. "suggestedSolution": Hướng dẫn các bước kiểm tra & khắc phục thực tế (ưu tiên tổng hợp từ Kho Tri Thức nếu khớp).
12. "matchedKbIds": Mảng ID các mục trong Kho Tri Thức đã tham chiếu (chỉ dùng ID có trong danh sách Kho Tri Thức ở trên).
13. "recommendedTechnicianName": Tên 1 kỹ thuật viên phù hợp nhất từ danh sách đội ngũ kỹ thuật (cân bằng giữa chuyên môn trong Kho Tri Thức, kinh nghiệm xử lý ca tương tự và tải công việc thấp). Nếu danh sách đội ngũ rỗng để "".
14. "recommendationReason": Lý do ngắn gọn đề xuất kỹ thuật viên này.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            category: { type: Type.STRING },
            detectedRoom: { type: Type.STRING },
            detectedLectureHall: { type: Type.STRING },
            detectedFaculty: { type: Type.STRING },
            detectedDeviceName: { type: Type.STRING },
            detectedDeviceSn: { type: Type.STRING },
            severity: { type: Type.STRING },
            severityReason: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            summary: { type: Type.STRING },
            suggestedSolution: { type: Type.STRING },
            matchedKbIds: {
              type: Type.ARRAY,
              items: { type: Type.STRING }
            },
            recommendedTechnicianName: { type: Type.STRING },
            recommendationReason: { type: Type.STRING }
          },
          required: [
            'category',
            'detectedRoom',
            'detectedDeviceName',
            'severity',
            'severityReason',
            'confidence',
            'summary',
            'suggestedSolution'
          ]
        }
      }
    });

    const rawJson = response.text || '{}';
    const parsed = JSON.parse(rawJson);

    const category = AI_FAULT_CATEGORIES.includes(parsed.category)
      ? parsed.category
      : AI_FAULT_CATEGORIES[0];

    const validSeverities: IncidentSeverity[] = ['low', 'medium', 'high', 'urgent'];
    const severity: IncidentSeverity = validSeverities.includes(parsed.severity)
      ? parsed.severity
      : 'medium';

    const rawRoom = sanitizeText(parsed.detectedRoom || roomHint, 100);
    const formattedRoom = rawRoom && rawRoom !== 'Chưa xác định' ? formatRoomDisplay(rawRoom) : '';
    const normParsedRoom = normalizeRoomName(formattedRoom);
    const normParsedDevice = normalizeVietnamese(parsed.detectedDeviceName || deviceHint || '');

    let matchedDevice: Device | undefined;
    if (parsed.detectedDeviceSn && parsed.detectedDeviceSn !== 'N/A') {
      matchedDevice = devicesList.find(
        (d) => d.serialNumber.toLowerCase() === String(parsed.detectedDeviceSn).toLowerCase()
      );
    }
    if (!matchedDevice && normParsedRoom) {
      const roomDevs = devicesList.filter(
        (d) => d.location?.room && normalizeRoomName(d.location.room) === normParsedRoom
      );
      matchedDevice =
        roomDevs.find(
          (d) =>
            normParsedDevice &&
            (normalizeVietnamese(d.name).includes(normParsedDevice) ||
              normParsedDevice.includes(normalizeVietnamese(d.category)))
        ) || roomDevs[0];
    }

    const validMatchedKbIds = Array.isArray(parsed.matchedKbIds)
      ? parsed.matchedKbIds.filter((id: string) => matchedKb.some((k) => k.id === id))
      : [];
    const effectiveMatchedKb =
      validMatchedKbIds.length > 0
        ? matchedKb.filter((k) => validMatchedKbIds.includes(k.id))
        : matchedKb.slice(0, 2);

    const techRanking = scoreTechnicianSuggestions(
      techPool,
      category,
      effectiveMatchedKb,
      parsed.recommendedTechnicianName,
      parsed.recommendationReason
    );

    return {
      category,
      detectedRoom: formattedRoom || matchedDevice?.location?.room || 'Chưa xác định',
      detectedLectureHall:
        sanitizeText(parsed.detectedLectureHall, 100) ||
        matchedDevice?.location?.lectureHall ||
        'Giảng đường A',
      detectedFaculty:
        sanitizeText(parsed.detectedFaculty, 120) ||
        matchedDevice?.location?.faculty ||
        'Phòng Cơ sở vật chất',
      detectedDeviceId: matchedDevice?.id || 'custom',
      detectedDeviceName:
        matchedDevice?.name ||
        sanitizeText(parsed.detectedDeviceName, 160) ||
        'Thiết bị phòng học',
      detectedDeviceSn:
        matchedDevice?.serialNumber ||
        sanitizeText(parsed.detectedDeviceSn, 80) ||
        'N/A',
      severity,
      severityReason:
        sanitizeText(parsed.severityReason, 300) || 'Đánh giá dựa trên mức độ ảnh hưởng giảng dạy.',
      confidence: Math.max(1, Math.min(100, Math.round(Number(parsed.confidence) || 85))),
      summary: sanitizeText(parsed.summary, 300) || description,
      suggestedSolution:
        sanitizeText(parsed.suggestedSolution, 2000) ||
        effectiveMatchedKb[0]?.solutionSteps ||
        'Kiểm tra nguồn điện, dây kết nối và thiết bị tại hiện trường.',
      matchedKbIds: effectiveMatchedKb.map((k) => k.id),
      matchedKbTitles: effectiveMatchedKb.map((k) => k.title),
      recommendedTechnician: techRanking.primary,
      alternativeTechnicians: techRanking.alternatives
    };
  }

  // 1 & 2 & 4 & 6: Analyze fault text -> classify fault, detect room/device/severity, ground with KB, recommend technician
  app.post('/api/ai/analyze-incident', async (req: Request, res: Response) => {
    const description = sanitizeText(req.body?.description, 2000);
    const roomHint = sanitizeText(req.body?.roomHint, 100);
    const deviceHint = sanitizeText(req.body?.deviceHint, 160);

    if (!description || description.length < 3) {
      return res.status(400).json({
        error: 'Vui lòng nhập nội dung mô tả sự cố (tối thiểu 3 ký tự) để AI phân tích.'
      });
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      return res.status(503).json({
        error: MISSING_KEY_GUIDANCE
      });
    }

    try {
      const context = await loadServerContext();
      const result = await analyzeIncidentCore(ai, context, {
        description,
        roomHint,
        deviceHint
      });
      res.json(result);
    } catch (err: any) {
      console.error('[AI Analyze Incident] Error:', err);
      const formatted = formatGeminiUpstreamError(err, 'phân tích sự cố');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6A: Synthesize a structured KnowledgeBaseDraft from raw repair notes, SOPs, or resolved incident records
  app.post('/api/ai/generate-kb-entry', async (req: Request, res: Response) => {
    const rawText = sanitizeText(req.body?.rawText, 3000);
    const deviceName = sanitizeText(req.body?.deviceName, 160);
    const room = sanitizeText(req.body?.room, 100);
    const description = sanitizeText(req.body?.description, 1500);
    const resolutionNotes = sanitizeText(req.body?.resolutionNotes, 2000);
    const acceptedBy = sanitizeText(req.body?.acceptedBy, 120);

    const combinedInput =
      rawText ||
      [
        deviceName ? `Thiết bị: ${deviceName}` : '',
        room ? `Phòng: ${room}` : '',
        description ? `Mô tả lỗi: ${description}` : '',
        resolutionNotes ? `Cách khắc phục thực tế: ${resolutionNotes}` : '',
        acceptedBy ? `KTV xử lý: ${acceptedBy}` : ''
      ]
        .filter(Boolean)
        .join('\n');

    if (!combinedInput || combinedInput.length < 6) {
      return res.status(400).json({
        error: 'Vui lòng nhập nội dung ghi chú hoặc chọn phiếu sự cố đã xử lý (tối thiểu 6 ký tự).'
      });
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      return res.status(503).json({
        error: MISSING_KEY_GUIDANCE
      });
    }

    try {
      const { teamMembers, incidentsList } = await loadServerContext();
      const techPool = buildTechnicianPool(teamMembers, incidentsList);

      const prompt = `Bạn là Kỹ sư Tri thức AI của Phòng Cơ sở Vật chất Trường Đại học Kinh tế - ĐH Đà Nẵng (DUE).
Hãy chuyển hóa ghi chú sửa chữa / quy trình kỹ thuật thô dưới đây thành 1 quy tắc chuẩn trong Kho Tri Thức để huấn luyện AI phân loại sự cố.

DỮ LIỆU ĐẦU VÀO:
"""
${combinedInput}
"""

DANH MỤC PHÂN LOẠI CHUẨN (chọn đúng 1 giá trị):
${JSON.stringify(AI_FAULT_CATEGORIES)}

DANH SÁCH KỸ THUẬT VIÊN HIỆN CÓ:
${JSON.stringify(techPool.map((t) => t.name))}

YÊU CẦU ĐẦU RA (tuân thủ độ dài và tiếng Việt chuẩn):
- title: Tiêu đề tình huống lỗi ngắn gọn, khái quát (từ 10 đến 140 ký tự, không gắn cứng mã phòng cụ thể vào tiêu đề).
- faultCategory: Chọn đúng 1 giá trị trong danh mục phân loại chuẩn.
- deviceCategory: Tên nhóm thiết bị áp dụng (VD: "Máy chiếu", "Micro không dây", "Điều hòa nhiệt độ", "Thiết bị Mạng").
- symptoms: Mô tả các dấu hiệu/biểu hiện nhận dạng lỗi (tối đa 500 ký tự).
- keywords: Mảng gồm 5 đến 10 từ khóa/cụm từ khóa phổ biến giảng viên hay gõ khi báo hỏng lỗi này (chữ thường).
- severityHint: Mức độ nghiêm trọng mặc định ("low", "medium", "high", hoặc "urgent").
- preferredTechnician: Tên kỹ thuật viên phù hợp nhất từ danh sách trên (hoặc từ KTV xử lý nếu khớp), nếu không xác định để "".
- solutionSteps: Quy trình kiểm tra & khắc phục từng bước đánh số 1., 2., 3. rõ ràng, thực tế (tối đa 1500 ký tự).
- sampleReport: 1 câu báo hỏng mẫu tự nhiên giống cách giảng viên/sinh viên hay nhắn khi gặp lỗi này (kèm tên phòng ví dụ như Phòng A302 hoặc H101 nếu chưa có) để làm dữ liệu huấn luyện few-shot & kiểm thử.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              faultCategory: { type: Type.STRING },
              deviceCategory: { type: Type.STRING },
              symptoms: { type: Type.STRING },
              keywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              },
              severityHint: { type: Type.STRING },
              preferredTechnician: { type: Type.STRING },
              solutionSteps: { type: Type.STRING },
              sampleReport: { type: Type.STRING }
            },
            required: [
              'title',
              'faultCategory',
              'deviceCategory',
              'symptoms',
              'keywords',
              'severityHint',
              'solutionSteps',
              'sampleReport'
            ]
          }
        }
      });

      const parsed = JSON.parse(response.text || '{}');
      const validSev: IncidentSeverity[] = ['low', 'medium', 'high', 'urgent'];

      const draft: KnowledgeBaseDraft = {
        title: sanitizeText(parsed.title, 180) || 'Quy trình xử lý sự cố thiết bị giảng đường',
        faultCategory: AI_FAULT_CATEGORIES.includes(parsed.faultCategory)
          ? parsed.faultCategory
          : AI_FAULT_CATEGORIES[0],
        deviceCategory: sanitizeText(parsed.deviceCategory, 100) || deviceName || 'Thiết bị giảng đường',
        symptoms: sanitizeText(parsed.symptoms, 1400) || description || combinedInput.slice(0, 300),
        keywords: Array.isArray(parsed.keywords)
          ? parsed.keywords
              .map((k: unknown) => sanitizeText(k, 60))
              .filter(Boolean)
              .slice(0, 20)
          : [],
        severityHint: validSev.includes(parsed.severityHint) ? parsed.severityHint : 'medium',
        preferredTechnician: sanitizeText(parsed.preferredTechnician, 100) || undefined,
        solutionSteps:
          sanitizeText(parsed.solutionSteps, 2800) ||
          resolutionNotes ||
          '1. Kiểm tra nguồn cấp và kết nối.\n2. Xử lý hoặc thay thế linh kiện hỏng.',
        sampleReport: sanitizeText(parsed.sampleReport, 550) || description || undefined
      };

      res.json(draft);
    } catch (err: any) {
      console.error('[AI Generate KB Entry] Error:', err);
      const formatted = formatGeminiUpstreamError(err, 'tổng hợp quy tắc tri thức');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6B: Batch evaluate active Knowledge Base rules using their sampleReport cases
  app.post('/api/ai/evaluate-kb', async (req: Request, res: Response) => {
    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      return res.status(503).json({
        error: MISSING_KEY_GUIDANCE
      });
    }

    try {
      const context = await loadServerContext();
      const requestedIds = Array.isArray(req.body?.entryIds) ? req.body.entryIds : null;
      const limit = Math.max(1, Math.min(12, Number(req.body?.limit) || 8));

      const candidates = context.kbList
        .filter((k) => k.isActive !== false && k.sampleReport && k.sampleReport.trim().length >= 5)
        .filter((k) => !requestedIds || requestedIds.includes(k.id))
        .slice(0, limit);

      if (candidates.length === 0) {
        return res.status(400).json({
          error: 'Chưa có quy tắc nào đang kích hoạt có "Câu báo hỏng mẫu" để chạy đánh giá.'
        });
      }

      // Run in small batches of 3 to avoid burst rate limits while keeping latency low
      const results: KbEvaluationItemResult[] = [];
      for (let i = 0; i < candidates.length; i += 3) {
        const batch = candidates.slice(i, i + 3);
        const batchResults = await Promise.all(
          batch.map(async (kb) => {
            const analysis = await analyzeIncidentCore(ai, context, {
              description: kb.sampleReport!.trim()
            });
            return {
              kbId: kb.id,
              kbTitle: kb.title,
              sampleReport: kb.sampleReport!.trim(),
              expectedCategory: kb.faultCategory,
              predictedCategory: analysis.category,
              expectedSeverity: kb.severityHint,
              predictedSeverity: analysis.severity,
              categoryMatched: analysis.category === kb.faultCategory,
              severityMatched: analysis.severity === kb.severityHint,
              kbGrounded: analysis.matchedKbIds.includes(kb.id),
              confidence: analysis.confidence
            };
          })
        );
        results.push(...batchResults);
      }

      const totalTested = results.length;
      const categoryMatches = results.filter((r) => r.categoryMatched).length;
      const severityMatches = results.filter((r) => r.severityMatched).length;
      const kbGroundMatches = results.filter((r) => r.kbGrounded).length;

      const summary: KbEvaluationSummary = {
        totalTested,
        categoryMatches,
        severityMatches,
        kbGroundMatches,
        categoryAccuracy: Math.round((categoryMatches / totalTested) * 100),
        severityAccuracy: Math.round((severityMatches / totalTested) * 100),
        results
      };

      res.json(summary);
    } catch (err: any) {
      console.error('[AI Evaluate KB] Error:', err);
      const formatted = formatGeminiUpstreamError(err, 'đánh giá Kho Tri Thức');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Grounded Quick Chatbot endpoint powered by gemini-4-hydrogen + Knowledge Base
  app.post('/api/chat/assistant', async (req: Request, res: Response) => {
    const message = sanitizeText(req.body?.message, 1500);
    if (!message) {
      return res.status(400).json({ error: 'Thiếu nội dung tin nhắn.' });
    }

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      return res.status(503).json({
        error: MISSING_KEY_GUIDANCE
      });
    }

    try {
      const { kbList } = await loadServerContext();
      const matchedKb = rankKnowledgeBaseMatches(message, kbList);
      const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];
      const knownRooms = Array.isArray(req.body?.knownRooms) ? req.body.knownRooms.slice(0, 40) : [];

      const prompt = `Bạn là Trợ lý AI CSVC DUE (Trường Đại học Kinh tế - ĐH Đà Nẵng).
Hãy trả lời câu hỏi hoặc hỗ trợ báo hỏng thiết bị ngắn gọn, chính xác bằng tiếng Việt (Markdown).

KHO TRI THỨC SỬA CHỮA DUE:
${JSON.stringify(matchedKb.map((k) => ({ title: k.title, faultCategory: k.faultCategory, symptoms: k.symptoms, solutionSteps: k.solutionSteps })))}

DANH SÁCH PHÒNG HỌC ĐÃ BIẾT (mẫu): ${JSON.stringify(knownRooms)}
LỊCH SỬ HỘI THOẠI GẦN ĐÂY: ${JSON.stringify(history)}
TIN NHẮN MỚI CỦA NGƯỜI DÙNG: "${message}"

Nếu người dùng đang báo hỏng thiết bị cụ thể (có dấu hiệu hư hỏng/lỗi/không hoạt động ở phòng học), hãy điền hasIncidentDraft=true và trích xuất room, deviceName, severity ("low"|"medium"|"high"|"urgent"). Nếu chỉ hỏi hướng dẫn chung, đặt hasIncidentDraft=false.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              hasIncidentDraft: { type: Type.BOOLEAN },
              room: { type: Type.STRING },
              deviceName: { type: Type.STRING },
              severity: { type: Type.STRING }
            },
            required: ['reply', 'hasIncidentDraft']
          }
        }
      });

      const parsed = JSON.parse(response.text || '{}');
      const validSev = ['low', 'medium', 'high', 'urgent'];

      res.json({
        reply: parsed.reply || 'Tôi đã tiếp nhận thông tin của bạn.',
        incidentDraft: parsed.hasIncidentDraft
          ? {
              room: parsed.room || 'Phòng học',
              deviceName: parsed.deviceName || 'Thiết bị giảng đường',
              description: message,
              severity: validSev.includes(parsed.severity) ? parsed.severity : 'high'
            }
          : undefined
      });
    } catch (err: any) {
      console.error('[AI Chat Assistant] Error:', err);
      const formatted = formatGeminiUpstreamError(err, 'kết nối Trợ lý AI');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });
}
