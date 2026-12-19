import React, { useState, useEffect } from 'react';
import { parseJsonSafe } from '../utils/http';
import {
  Send,
  Bot,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  ExternalLink,
  MessageSquare,
  Check,
  Radio,
  Globe,
  Zap,
  Eye,
  ShieldCheck,
  Users,
  UserPlus,
  Trash2,
  AtSign
} from 'lucide-react';
import {
  TELEGRAM_BOT_DISPLAY_NAME,
  TELEGRAM_BOT_LINK,
  TelegramTeamMember,
  normalizeTelegramUsername
} from '../lib/telegramRoomQr';

interface TelegramConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentChatId: string;
  onSaved: (chatId: string) => void;
  teamMembers?: TelegramTeamMember[];
  onTeamMembersChanged?: (members: TelegramTeamMember[]) => void;
}

interface TelegramServerStatus {
  botUsername: string;
  tokenConfigured: boolean;
  tokenValid?: boolean;
  tokenError?: string;
  tokenSource: 'env' | 'config' | 'none';
  chatId: string;
  mode: 'webhook' | 'polling' | 'idle';
  webhookInfo?: { url?: string } | null;
  recentChats?: Array<{ id: string; name: string; type: string; username?: string }>;
  teamMembers?: TelegramTeamMember[];
}

export const TelegramConfigModal: React.FC<TelegramConfigModalProps> = ({
  isOpen,
  onClose,
  currentChatId,
  onSaved,
  teamMembers: propTeamMembers,
  onTeamMembersChanged
}) => {
  const [activeTab, setActiveTab] = useState<'config' | 'team' | 'templates'>('config');
  const [chatId, setChatId] = useState(currentChatId || '');
  const [newBotToken, setNewBotToken] = useState('');
  const [serverStatus, setServerStatus] = useState<TelegramServerStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [resettingWebhook, setResettingWebhook] = useState(false);
  const [teamMembers, setTeamMembers] = useState<TelegramTeamMember[]>(propTeamMembers || []);
  const [memberName, setMemberName] = useState('');
  const [memberUsername, setMemberUsername] = useState('');
  const [savingMembers, setSavingMembers] = useState(false);
  const [detectedChats, setDetectedChats] = useState<
    Array<{ id: string; name: string; type: string; username?: string }>
  >([]);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const botDisplayName = TELEGRAM_BOT_DISPLAY_NAME;

  const fetchServerStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/telegram/status');
      const data = await parseJsonSafe(res);
      if (res.ok && data.success) {
        setServerStatus(data);
        if (data.chatId && !chatId) {
          setChatId(data.chatId);
        }
        if (Array.isArray(data.recentChats) && data.recentChats.length > 0) {
          setDetectedChats(data.recentChats);
        }
        if (Array.isArray(data.teamMembers)) {
          setTeamMembers(data.teamMembers);
          onTeamMembersChanged?.(data.teamMembers);
        }
      }
    } catch {
      // Ignore transient load error
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    if (Array.isArray(propTeamMembers)) {
      setTeamMembers(propTeamMembers);
    }
  }, [propTeamMembers]);

  useEffect(() => {
    if (isOpen) {
      setChatId(currentChatId || localStorage.getItem('DUE_TELEGRAM_CHAT_ID') || '');
      setNewBotToken('');
      setStatusMessage(null);
      void fetchServerStatus();
    }
  }, [isOpen, currentChatId]);

  if (!isOpen) return null;

  const persistTeamMembers = async (nextMembers: TelegramTeamMember[], successText: string) => {
    setSavingMembers(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamMembers: nextMembers })
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Không thể lưu danh sách kỹ thuật viên.'
        });
        return;
      }
      const savedList: TelegramTeamMember[] = Array.isArray(data.teamMembers)
        ? data.teamMembers
        : nextMembers;
      setTeamMembers(savedList);
      onTeamMembersChanged?.(savedList);
      setStatusMessage({ type: 'success', text: successText });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Lỗi kết nối máy chủ: ${err.message}` });
    } finally {
      setSavingMembers(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = memberName.trim();
    const cleanUser = normalizeTelegramUsername(memberUsername);
    if (!cleanName && !cleanUser) {
      setStatusMessage({
        type: 'error',
        text: 'Vui lòng nhập Tên kỹ thuật viên (và @username Telegram nếu có).'
      });
      return;
    }

    const displayName = cleanName || `@${cleanUser}`;
    const existingIdx = teamMembers.findIndex(
      m =>
        (cleanUser && normalizeTelegramUsername(m.username).toLowerCase() === cleanUser.toLowerCase()) ||
        m.name.trim().toLowerCase() === displayName.toLowerCase()
    );

    const newItem: TelegramTeamMember = {
      id:
        existingIdx >= 0
          ? teamMembers[existingIdx].id
          : `tm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: displayName,
      ...(cleanUser ? { username: cleanUser } : {}),
      ...(existingIdx >= 0 && teamMembers[existingIdx].telegramUserId
        ? { telegramUserId: teamMembers[existingIdx].telegramUserId }
        : {}),
      addedAt: new Date().toISOString()
    };

    const nextList = [...teamMembers];
    if (existingIdx >= 0) {
      nextList[existingIdx] = newItem;
    } else {
      nextList.push(newItem);
    }

    setMemberName('');
    setMemberUsername('');
    await persistTeamMembers(
      nextList,
      `Đã lưu kỹ thuật viên "${displayName}"${cleanUser ? ` (@${cleanUser})` : ''} vào nút Phân công tiếp nhận!`
    );
  };

  const handleRemoveMember = async (id: string) => {
    const target = teamMembers.find(m => m.id === id);
    const nextList = teamMembers.filter(m => m.id !== id);
    await persistTeamMembers(
      nextList,
      `Đã xóa "${target?.name || 'thành viên'}" khỏi danh sách phân công nhanh.`
    );
  };

  const handleSaveConfig = async (overrideChatId?: string) => {
    const targetChatId = (overrideChatId ?? chatId).trim();
    const targetToken = newBotToken.trim();

    if (!targetChatId && !targetToken) {
      setStatusMessage({ type: 'error', text: 'Vui lòng nhập Chat ID hoặc Bot Token để lưu.' });
      return;
    }

    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: targetChatId || undefined,
          botToken: targetToken || undefined
        })
      });
      const data = await parseJsonSafe(res);

      if (!res.ok) {
        setStatusMessage({ type: 'error', text: data.error || 'Không thể lưu cấu hình Telegram.' });
        return;
      }

      if (targetChatId) {
        localStorage.setItem('DUE_TELEGRAM_CHAT_ID', targetChatId);
        setChatId(targetChatId);
        onSaved(targetChatId);
      }

      setNewBotToken('');
      await fetchServerStatus();
      setStatusMessage({
        type: 'success',
        text: `Đã lưu & đồng bộ cấu hình bot ${botDisplayName} thành công! Chế độ tương tác 2 chiều đã sẵn sàng.`
      });
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Lỗi kết nối máy chủ: ${err.message}` });
    } finally {
      setSaving(false);
    }
  };

  const handleScanChats = async () => {
    setScanning(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/get-updates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await parseJsonSafe(res);

      if (res.ok && data.chats && data.chats.length > 0) {
        setDetectedChats(data.chats);
        setStatusMessage({
          type: 'success',
          text: `Đã phát hiện ${data.chats.length} cuộc trò chuyện/nhóm gần đây với ${botDisplayName}. Hãy bấm "Chọn & Lưu" bên dưới.`
        });
      } else if (!res.ok) {
        setStatusMessage({ type: 'error', text: data.error || 'Không thể quét Chat ID.' });
      } else {
        setStatusMessage({
          type: 'info',
          text: `Chưa thấy tin nhắn mới. Hãy mở Telegram tìm ${botDisplayName}, nhấn START (hoặc thêm bot vào nhóm kỹ thuật và gửi 1 tin nhắn), sau đó bấm Quét Lại!`
        });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Lỗi kết nối máy chủ: ${err.message}` });
    } finally {
      setScanning(false);
    }
  };

  const handleSetWebhook = async () => {
    setSettingWebhook(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/set-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setStatusMessage({
          type: 'success',
          text: `Đã kích hoạt Webhook 2 chiều (${data.webhookUrl}) cho bot ${botDisplayName}!`
        });
        await fetchServerStatus();
      } else {
        setStatusMessage({ type: 'error', text: data.error || 'Không thể thiết lập Webhook.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Lỗi kết nối máy chủ: ${err.message}` });
    } finally {
      setSettingWebhook(false);
    }
  };

  const handleResetWebhook = async () => {
    setResettingWebhook(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/reset-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setStatusMessage({
          type: 'success',
          text: 'Đã chuyển về chế độ Polling 2 chiều tự động. Nút bấm [Tiếp Nhận] / [Khắc Phục Xong] và quét QR phòng học hoạt động ngay lập tức!'
        });
        await fetchServerStatus();
      } else {
        setStatusMessage({ type: 'error', text: data.error || 'Không thể reset Webhook.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setResettingWebhook(false);
    }
  };

  const handleSendTest = async () => {
    const targetChatId = chatId.trim();
    if (!targetChatId) {
      setStatusMessage({ type: 'error', text: 'Vui lòng chọn hoặc nhập Chat ID trước khi gửi thử!' });
      return;
    }

    setTesting(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: targetChatId,
          incident: {
            id: `TEST-${Date.now().toString().slice(-5)}`,
            room: 'Phòng D105',
            faculty: 'Phòng Tổ chức - Hành chính',
            deviceName: 'Máy chiếu Viewsonic PA503W',
            deviceSn: 'V0T241201123',
            severity: 'low',
            reporterName: 'Cán Bộ Khoa / Giảng Đường',
            description: 'Không kết nối được'
          },
          eventType: 'new'
        })
      });
      const data = await parseJsonSafe(res);
      if (res.ok) {
        setStatusMessage({
          type: 'success',
          text: `Đã gửi tin nhắn báo hỏng mẫu kèm 2 nút [✅ Tiếp Nhận Xử Lý] và [🎉 Đã Khắc Phục Xong] tới ${botDisplayName}. Hãy bấm thử nút trên Telegram để kiểm tra!`
        });
      } else {
        setStatusMessage({ type: 'error', text: data.error || 'Không gửi được tin nhắn thử.' });
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: `Lỗi kết nối: ${err.message}` });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fade-in">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-sky-600 via-sky-700 to-indigo-700 px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center backdrop-blur-xs shadow-inner">
              <Bot className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-base flex items-center gap-2">
                Cấu Hình Bot Telegram ({botDisplayName})
                <span className="text-[10px] uppercase font-semibold tracking-wider bg-sky-400/30 text-sky-100 px-2 py-0.5 rounded-full border border-sky-300/30">
                  Tương Tác 2 Chiều
                </span>
              </h3>
              <p className="text-xs text-sky-100">
                Nhận báo hỏng từ QR phòng học &amp; bấm Tiếp nhận / Hoàn tất trực tiếp trên Telegram
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex flex-wrap border-b border-slate-200 bg-slate-50 px-6 pt-2 gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`pb-2.5 px-3 border-b-2 flex items-center gap-1.5 transition ${
              activeTab === 'config'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            Kết Nối &amp; Chat ID
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`pb-2.5 px-3 border-b-2 flex items-center gap-1.5 transition ${
              activeTab === 'team'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Thành viên nhóm ({teamMembers.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`pb-2.5 px-3 border-b-2 flex items-center gap-1.5 transition ${
              activeTab === 'templates'
                ? 'border-sky-600 text-sky-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Xem Trước 3 Mẫu Tin Chuẩn DUE
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-600">
          {activeTab === 'config' ? (
            <>
              {/* Live Status Banner */}
              <div
                className={`p-3.5 rounded-xl border flex items-start gap-3 ${
                  serverStatus?.tokenValid && chatId
                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                    : serverStatus?.tokenError
                    ? 'bg-rose-50/90 border-rose-200 text-rose-900'
                    : 'bg-amber-50/80 border-amber-200 text-amber-900'
                }`}
              >
                {serverStatus?.tokenValid && chatId ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className={`w-5 h-5 shrink-0 mt-0.5 ${serverStatus?.tokenError ? 'text-rose-600' : 'text-amber-600'}`} />
                )}
                <div className="flex-1 space-y-1">
                  <div className="font-bold text-[13px] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {loadingStatus
                        ? 'Đang kiểm tra kết nối máy chủ Telegram...'
                        : serverStatus?.tokenValid
                        ? chatId
                          ? `Đã xác thực ${botDisplayName} • Chat ID: ${chatId}`
                          : `Bot ${botDisplayName} đã xác thực — Cần chọn Chat ID nhận thông báo`
                        : serverStatus?.tokenError
                        ? `Lỗi xác thực Bot Token (Unauthorized)`
                        : `Chưa kích hoạt Bot Token cho ${botDisplayName}`}
                    </span>
                    {serverStatus?.tokenValid && serverStatus?.mode && serverStatus.mode !== 'idle' && (
                      <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold uppercase">
                        {serverStatus.mode === 'webhook'
                          ? 'Webhook 2 Chiều'
                          : 'Polling 2 Chiều Hoạt Động'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] opacity-90">
                    {serverStatus?.tokenError
                      ? serverStatus.tokenError
                      : serverStatus?.tokenSource === 'env'
                      ? 'Bot Token đang được xác thực qua biến môi trường server (TELEGRAM_BOT_TOKEN).'
                      : serverStatus?.tokenSource === 'config'
                      ? 'Bot Token đã được xác thực và lưu trên máy chủ.'
                      : `Hãy dán Bot Token từ @BotFather vào ô phía dưới rồi bấm "Lưu Cấu Hình" để kích hoạt ${botDisplayName}.`}
                  </p>
                </div>
              </div>

              {/* 2-Way Transport Controls */}
              <div className="bg-slate-900 text-slate-200 p-4 rounded-xl border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-sky-400" />
                    <span className="font-bold text-white text-xs">
                      Kênh Tương Tác 2 Chiều (Nút Bấm &amp; Quét QR Phòng)
                    </span>
                  </div>
                  <span className="text-[10px] bg-sky-500/20 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-md font-mono">
                    {serverStatus?.webhookInfo?.url ? 'WEBHOOK' : 'AUTO-POLLING'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Hệ thống tự động lắng nghe thao tác bấm <b>[✅ Tiếp Nhận Xử Lý]</b>,{' '}
                  <b>[🎉 Đã Khắc Phục Xong]</b> và lệnh quét QR phòng học từ bot{' '}
                  <b className="text-sky-300">{botDisplayName}</b> để đồng bộ tức thì về hệ thống DUE.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSetWebhook}
                    disabled={settingWebhook || !serverStatus?.tokenConfigured}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs transition disabled:opacity-50"
                  >
                    <Zap className={`w-3.5 h-3.5 ${settingWebhook ? 'animate-spin' : ''}`} />
                    {settingWebhook ? 'Đang bật...' : 'Kích Hoạt Webhook (HTTPS)'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetWebhook}
                    disabled={resettingWebhook || !serverStatus?.tokenConfigured}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs transition border border-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${resettingWebhook ? 'animate-spin text-sky-400' : ''}`} />
                    Dùng Polling 2 Chiều (Khuyên dùng)
                  </button>
                </div>
              </div>

              {/* 2-Step Quick Guide */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2.5">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-sky-600" />
                  Kết nối nhóm kỹ thuật nhận báo hỏng (2 bước):
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={TELEGRAM_BOT_LINK}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-xs transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>1. Mở bot {botDisplayName} &amp; bấm START</span>
                  </a>

                  <button
                    type="button"
                    onClick={handleScanChats}
                    disabled={scanning || !serverStatus?.tokenConfigured}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-xs transition disabled:bg-slate-300"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                    <span>{scanning ? 'Đang quét...' : '2. Quét Chat ID Tự Động'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Mẹo: Bạn có thể gõ lệnh <code className="bg-slate-200 px-1 rounded">/id</code> trong cuộc trò chuyện hoặc nhóm có bot {botDisplayName} để lấy Chat ID ngay lập tức.
                </p>
              </div>

              {/* Detected Chats */}
              {detectedChats.length > 0 && (
                <div className="space-y-1.5 p-3 bg-sky-50/70 border border-sky-200 rounded-xl">
                  <div className="font-bold text-sky-900 text-[11px]">
                    Chọn tài khoản / nhóm kỹ thuật muốn nhận thông báo:
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {detectedChats.map(c => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between p-2 rounded-lg bg-white border border-sky-100 hover:border-sky-300 transition shadow-2xs"
                      >
                        <div>
                          <span className="font-bold text-slate-800 text-[11px]">{c.name}</span>
                          <span className="text-[10px] text-slate-400 ml-2">
                            ID: <code className="font-mono text-sky-700">{c.id}</code>
                          </span>
                          <span className="text-[9px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded ml-1.5 uppercase font-medium">
                            {c.type}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSaveConfig(c.id)}
                          className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-700 text-white font-bold text-[10px] transition flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          Chọn &amp; Lưu
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Chat ID & Optional Server Token Setup */}
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Telegram Chat ID / Group ID nhận báo hỏng:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatId}
                      onChange={e => setChatId(e.target.value)}
                      placeholder="Ví dụ: 123456789 (cá nhân) hoặc -1001234567890 (nhóm)"
                      className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono focus:outline-none focus:border-sky-500 bg-white"
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveConfig()}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold transition shadow-xs"
                    >
                      {saving ? 'Đang lưu...' : 'Lưu Cấu Hình'}
                    </button>
                  </div>
                </div>

                {serverStatus?.tokenSource !== 'env' && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <label className="font-bold text-slate-700 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-sky-600" />
                      <span>
                        Cập nhật Bot Token ({botDisplayName}) lên máy chủ{' '}
                        {serverStatus?.tokenConfigured ? '(đã có token, chỉ nhập nếu muốn đổi)' : '*'}:
                      </span>
                    </label>
                    <input
                      type="password"
                      value={newBotToken}
                      onChange={e => setNewBotToken(e.target.value)}
                      placeholder="Dán HTTP API Token từ @BotFather (được lưu bảo mật phía máy chủ)..."
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 font-mono focus:outline-none focus:border-sky-500 bg-white"
                    />
                  </div>
                )}

                {/* Shortcut to Team Members for Assign Button */}
                <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-indigo-900 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Thành viên nhóm cho nút Phân công tiếp nhận</span>
                    </div>
                    <p className="text-[11px] text-indigo-700 mt-0.5">
                      Hiện có <b>{teamMembers.length}</b> kỹ thuật viên đồng bộ 2 chiều giữa Web và Telegram (<code>/dangky</code>).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('team')}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shrink-0 transition"
                  >
                    Quản lý ({teamMembers.length})
                  </button>
                </div>
              </div>
            </>
          ) : activeTab === 'team' ? (
            /* Team Members Management Tab */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-indigo-50/80 border border-indigo-200 space-y-1.5">
                <h4 className="font-bold text-indigo-950 text-[13px] flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-indigo-600" />
                  Thành viên nhóm cho nút Phân công tiếp nhận
                </h4>
                <p className="text-[11px] text-indigo-800 leading-relaxed">
                  Danh sách kỹ thuật viên này hiển thị ngay dưới nút <b>[👤 Phân công tiếp nhận]</b> trên Telegram{' '}
                  <b>{botDisplayName}</b> và trên Web. Khi được chọn, bot sẽ tự tag <code>@username</code> để báo thẳng tới điện thoại người được giao.
                </p>
                <p className="text-[11px] text-indigo-700">
                  💡 <b>Mẹo tự đăng ký:</b> Thành viên trong nhóm Telegram chỉ cần nhắn{' '}
                  <code className="bg-white/90 px-1.5 py-0.5 rounded border border-indigo-200 font-mono">/dangky</code>{' '}
                  một lần là tự thêm tên &amp; <code>@username</code> vào danh sách này.
                </p>
              </div>

              <form onSubmit={handleAddMember} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-sky-600" />
                  Thêm kỹ thuật viên mới
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Tên kỹ thuật viên *
                    </label>
                    <input
                      type="text"
                      value={memberName}
                      onChange={e => setMemberName(e.target.value)}
                      placeholder="VD: Nguyễn Văn A"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      @username Telegram (để tag thông báo)
                    </label>
                    <div className="relative">
                      <AtSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={memberUsername}
                        onChange={e => setMemberUsername(e.target.value)}
                        placeholder="VD: nguyenvana"
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-mono focus:outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingMembers}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold text-xs shadow-xs transition"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {savingMembers ? 'Đang lưu...' : 'Thêm Vào Danh Sách'}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 text-xs">
                    Danh sách kỹ thuật viên hiện có ({teamMembers.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchServerStatus()}
                    disabled={loadingStatus}
                    className="text-[11px] font-semibold text-sky-600 hover:text-sky-700 flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingStatus ? 'animate-spin' : ''}`} />
                    Làm mới
                  </button>
                </div>

                {teamMembers.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-slate-500 text-xs bg-slate-50/50">
                    Chưa có kỹ thuật viên nào. Hãy thêm ở biểu mẫu phía trên hoặc nhắn{' '}
                    <code className="bg-slate-200 px-1.5 py-0.5 rounded font-mono">/dangky</code> trong nhóm Telegram!
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {teamMembers.map(member => (
                      <div
                        key={member.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-white border border-slate-200 hover:border-sky-300 transition shadow-2xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-xs flex items-center gap-2 flex-wrap">
                            <span>👤 {member.name}</span>
                            {member.username ? (
                              <span className="text-[11px] font-mono bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-full">
                                @{member.username}
                              </span>
                            ) : member.telegramUserId ? (
                              <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                                Đã liên kết Telegram ID
                              </span>
                            ) : (
                              <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                                Chưa có @username
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingMembers}
                          onClick={() => void handleRemoveMember(member.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition disabled:opacity-40"
                          title="Xóa khỏi danh sách"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Exact 3 Templates Preview Tab */
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-900 text-slate-100 p-4 border border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">
                  1. Khi có báo cáo sự cố mới (Kèm 3 nút bấm tương tác)
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-950/70 p-3 rounded-lg border border-slate-800">
{`🚨 BÁO CÁO SỰ CỐ THIẾT BỊ MỚI 🚨

💻 Thiết bị: Máy chiếu Viewsonic PA503W (SN: V0T241201123)
📍 Vị trí: Phòng D105 - Phòng Tổ chức - Hành chính
⚠️ Mức độ: ⚪ THẤP
👤 Người báo cáo: Cán Bộ Khoa / Giảng Đường
⏰ Thời gian: 09:29:42 6/8/2026

📝 Mô tả chi tiết sự cố:
Không kết nối được

💻 Hệ thống Quản lý Thiết bị DUE`}
                </pre>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="text-center py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-emerald-300 font-bold text-[11px]">
                    [✅ Tiếp Nhận Xử Lý]
                  </div>
                  <div className="text-center py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sky-300 font-bold text-[11px]">
                    [🎉 Đã Khắc Phục Xong]
                  </div>
                  <div className="col-span-2 text-center py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-amber-300 font-bold text-[11px]">
                    [👤 Phân công tiếp nhận]
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 text-slate-100 p-4 border border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
                  2. Khi tiếp nhận hoặc phân công xử lý sự cố
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-950/70 p-3 rounded-lg border border-slate-800">
{`⚙️ TIẾP NHẬN XỬ LÝ SỰ CỐ ⚙️

💻 Thiết bị: Máy chiếu Viewsonic PA503W (SN: V0T241201123)
📍 Vị trí: Phòng D105 - Phòng Tổ chức - Hành chính
⚠️ Mức độ: ⚪ THẤP
👤 Người báo cáo: Cán Bộ Khoa / Giảng Đường
👨‍🔧 Kỹ thuật viên tiếp nhận: Nguyễn Văn A (Kỹ thuật DUE)
⏰ Thời gian: 09:31:15 6/8/2026

⚠️ Trạng thái: 🟡 Đang kiểm tra & sửa chữa

💻 Hệ thống Quản lý Thiết bị DUE`}
                </pre>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="text-center py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-amber-300 font-bold text-[11px]">
                    [👤 Phân công lại]
                  </div>
                  <div className="text-center py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-sky-300 font-bold text-[11px]">
                    [🎉 Đã Khắc Phục Xong]
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 text-slate-100 p-4 border border-slate-800 space-y-2">
                <div className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">
                  3. Khi Kỹ thuật viên bấm [🎉 Đã Khắc Phục Xong]
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-950/70 p-3 rounded-lg border border-slate-800">
{`✅ SỰ CỐ ĐÃ ĐƯỢC KHẮC PHỤC HOÀN TẤT ✅

💻 Thiết bị: Máy chiếu Viewsonic PA503W (SN: V0T241201123)
📍 Vị trí: Phòng D105 - Phòng Tổ chức - Hành chính
👤 Người báo cáo: Cán Bộ Khoa / Giảng Đường
👨‍🔧 Người xử lý: Nguyễn Văn A (Kỹ thuật DUE)
⏰ Thời gian: 09:45:00 6/8/2026

📝 Kết quả xử lý:
Đã thay cáp tín hiệu HDMI và kiểm tra máy chiếu hoạt động bình thường

⚠️ Trạng thái: 🟢 Đã xử lý thành công (Hoạt động bình thường)

💻 Hệ thống Quản lý Thiết bị DUE`}
                </pre>
              </div>
            </div>
          )}

          {/* Feedback Banner */}
          {statusMessage && (
            <div
              className={`p-3 rounded-xl text-[11px] font-medium border flex items-start gap-2 ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : statusMessage.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : statusMessage.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <MessageSquare className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={handleSendTest}
            disabled={testing || !chatId.trim() || !serverStatus?.tokenConfigured}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-xs transition flex items-center gap-1.5 shadow-xs"
          >
            <Send className="w-3.5 h-3.5" />
            {testing ? 'Đang gửi thử...' : `Bắn Tin Mẫu Tới ${botDisplayName}`}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs transition"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
