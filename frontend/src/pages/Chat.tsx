import React, { Suspense, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import Navbar from '../components/Navbar';
import { Link, useLocation } from 'react-router-dom';
import {
  Send,
  Image as ImageIcon,
  Smile,
  ChevronDown,
  MessageCircle,
  ChevronLeft,
} from 'lucide-react';
import { chatApi, fileApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { getCurrentUser } from '../lib/auth';
import { notify } from '../lib/notify';
import { handleAvatarError, handleProductImageError } from '../lib/image-fallback';
import { useChatSocket } from '../hooks/useChatSocket';
import type { ChatMessage, ChatMessageWithSender, ChatSessionWithDetails } from '@unimart/shared';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';

const EmojiPicker = React.lazy(() => import('@emoji-mart/react'));

type CurrentUser = {
  id?: number | string;
  studentId?: string;
  avatarUrl?: string | null;
};

type EmojiSelection = {
  native?: string;
};

type ApiErrorLike = {
  response?: {
    data?: {
      message?: string;
    };
  };
};

const formatTime = (isoStr: string | Date): string => {
  if (!isoStr) return '';
  const date = new Date(isoStr);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

const formatMessageTimeLabel = (isoStr: string | Date): string => {
  if (!isoStr) return '';
  const date = new Date(isoStr);
  const now = new Date();

  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const diffDays = Math.floor(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) / (24 * 60 * 60 * 1000),
  );
  const timeStr = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

  if (diffDays === 0) return timeStr;
  if (diffDays === 1) return `昨天 ${timeStr}`;

  if (diffDays >= 2 && diffDays < 7) {
    const weekdayNames = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return `${weekdayNames[date.getDay()]} ${timeStr}`;
  }

  if (now.getFullYear() === date.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${timeStr}`;
  }

  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${timeStr}`;
};

const shouldShowTimeDivider = (messages: ChatMessageWithSender[], index: number): boolean => {
  if (index === 0) return true;
  const current = new Date(messages[index].createdAt);
  const previous = new Date(messages[index - 1].createdAt);
  return current.getTime() - previous.getTime() > 5 * 60 * 1000;
};

interface SessionDisplay extends Omit<ChatSessionWithDetails, 'lastMessage'> {
  partnerName?: string;
  partnerId?: number;
  partnerAvatar?: string;
  lastMessage?: string | ChatMessage;
  lastTime?: string | Date;
  unreadCount?: number;
  productThumbnail?: string;
  productTitle?: string;
  productPrice?: number;
}

const Chat: React.FC = () => {
  const [message, setMessage] = useState<string>('');
  const [sessions, setSessions] = useState<SessionDisplay[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessageWithSender[]>([]);
  const [loadingSessions, setLoadingSessions] = useState<boolean>(true);
  const [loadingMessages, setLoadingMessages] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState<boolean>(false);
  const [emojiData, setEmojiData] = useState<unknown>(null);
  const [hasInitialScroll, setHasInitialScroll] = useState<boolean>(false);
  const [showProduct, setShowProduct] = useState<boolean>(true);
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [hasMoreSessions, setHasMoreSessions] = useState<boolean>(false);
  const [loadingMoreSessions, setLoadingMoreSessions] = useState<boolean>(false);
  const [hasOlderMessages, setHasOlderMessages] = useState<boolean>(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState<boolean>(false);
  const messageRequestVersion = useRef(0);
  const sessionOffset = useRef(0);
  const activeSessionIdRef = useRef<number | null>(null);
  const preserveScrollRef = useRef<{ height: number; top: number } | null>(null);
  const sendRequestVersion = useRef(0);
  const sessionRequestVersion = useRef(0);

  const currentUser = useMemo<CurrentUser | null>(() => {
    const authUser = getCurrentUser();
    if (!authUser) {
      return null;
    }

    return {
      id: authUser.id,
      studentId: authUser.studentId,
      avatarUrl: authUser.avatar || authUser.profile?.avatarUrl || null,
    };
  }, []);

  const location = useLocation();

  const initialSessionId = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const rawSessionId = params.get('sessionId');
    if (rawSessionId === null) return null;
    if (!rawSessionId.trim()) return -1;
    const parsed = Number(rawSessionId);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : -1;
  }, [location.search]);

  const handleRealtimeMessage = useCallback(
    (incoming: ChatMessageWithSender) => {
      setMessages((prev) =>
        prev.some((item) => item.id === incoming.id) ? prev : [...prev, incoming],
      );
      setSessions((prev) =>
        prev.map((session) =>
          session.id === currentSessionId
            ? {
                ...session,
                lastMessage: incoming.type === 'IMAGE' ? '[图片]' : incoming.content,
                lastTime: incoming.createdAt,
              }
            : session,
        ),
      );
    },
    [currentSessionId],
  );

  const handleRealtimeRecall = useCallback(
    (recalledId: number, recalledMessage?: ChatMessageWithSender) => {
      setMessages((prev) =>
        prev.map((item) =>
          item.id === recalledId
            ? recalledMessage || { ...item, isRecalled: true, content: '消息已撤回' }
            : item,
        ),
      );
      setSessions((prev) =>
        prev.map((session) =>
          session.id === currentSessionId
            ? {
                ...session,
                lastMessage:
                  currentUser &&
                  recalledMessage &&
                  String(recalledMessage.senderId) === String(currentUser.id)
                    ? '你撤回了一条消息'
                    : '对方撤回了一条消息',
              }
            : session,
        ),
      );
    },
    [currentSessionId, currentUser],
  );

  const socketStatus = useChatSocket({
    sessionId: currentSessionId,
    enabled: Boolean(currentSessionId && currentUser),
    onMessage: handleRealtimeMessage,
    onRecall: handleRealtimeRecall,
  });

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const container = messagesContainerRef.current;
    if (!container) return;

    container.scrollTo({
      top: container.scrollHeight,
      behavior,
    });
  };

  useEffect(() => {
    if (!messages.length) return;

    const preserved = preserveScrollRef.current;
    if (preserved) {
      preserveScrollRef.current = null;
      const timer = window.setTimeout(() => {
        const container = messagesContainerRef.current;
        if (container) {
          container.scrollTop = preserved.top + container.scrollHeight - preserved.height;
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const behavior = hasInitialScroll ? 'smooth' : 'auto';
    const timer = window.setTimeout(() => {
      scrollToBottom(behavior);
    }, 0);

    if (!hasInitialScroll) {
      setHasInitialScroll(true);
    }

    return () => window.clearTimeout(timer);
  }, [messages, hasInitialScroll]);

  const loadMessages = useCallback(async (sessionId: number) => {
    const requestVersion = ++messageRequestVersion.current;
    setLoadingMessages(true);
    try {
      const res = await chatApi.getMessages(sessionId, { limit: 200 });
      if (
        requestVersion !== messageRequestVersion.current ||
        activeSessionIdRef.current !== sessionId
      ) {
        return;
      }
      if (res.success) {
        const nextMessages = res.data || [];
        setMessages(nextMessages);
        setHasOlderMessages(nextMessages.length >= 200);
        setSessions((prev) =>
          prev.map((session) =>
            session.id === sessionId ? { ...session, unreadCount: 0 } : session,
          ),
        );
        void chatApi.markAsRead(sessionId).catch(() => {
          // ignore best-effort read receipt errors
        });
      } else {
        notify.error(res.message || '加载消息失败');
      }
    } catch (caughtError) {
      console.error('加载消息失败', caughtError);
      notify.error('加载消息失败，请稍后重试');
    } finally {
      if (requestVersion === messageRequestVersion.current) {
        setLoadingMessages(false);
      }
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    if (!currentSessionId || !hasOlderMessages || loadingOlderMessages || messages.length === 0)
      return;
    const oldestId = messages[0]?.id;
    if (!oldestId) return;
    const requestedSessionId = currentSessionId;
    const container = messagesContainerRef.current;
    const previousHeight = container?.scrollHeight ?? 0;
    setLoadingOlderMessages(true);
    try {
      const res = await chatApi.getMessages(currentSessionId, { limit: 200, beforeId: oldestId });
      if (requestedSessionId !== activeSessionIdRef.current) return;
      if (res.success) {
        const existing = new Set(messages.map((messageItem) => messageItem.id));
        const older = (res.data || []).filter((messageItem) => !existing.has(messageItem.id));
        setMessages((previous) => [...older, ...previous]);
        setHasOlderMessages((res.data || []).length >= 200);
        preserveScrollRef.current = { height: previousHeight, top: container?.scrollTop ?? 0 };
      } else {
        notify.error(res.message || '加载更早消息失败');
      }
    } catch (caughtError) {
      console.error('加载更早消息失败', caughtError);
      notify.error('加载更早消息失败，请稍后重试');
    } finally {
      setLoadingOlderMessages(false);
    }
  }, [currentSessionId, hasOlderMessages, loadingOlderMessages, messages]);

  const loadSessions = useCallback(
    async (preferredSessionId: number | null) => {
      const requestVersion = ++sessionRequestVersion.current;
      activeSessionIdRef.current = null;
      sendRequestVersion.current += 1;
      setCurrentSessionId(null);
      setMessages([]);
      setHasOlderMessages(false);
      setMessage('');
      setSending(false);
      setLoadingSessions(true);
      try {
        const res = await chatApi.getList({ limit: 50, offset: 0 });
        if (requestVersion !== sessionRequestVersion.current) return;
        if (res.success) {
          let list = (res.data || []) as SessionDisplay[];
          sessionOffset.current = list.length;
          setHasMoreSessions(list.length >= 50);
          if (preferredSessionId !== null) {
            if (preferredSessionId <= 0) {
              setSessions(list);
              activeSessionIdRef.current = null;
              setCurrentSessionId(null);
              setMessages([]);
              notify.error('聊天会话编号无效，请从列表选择会话');
              return;
            }
            const exact = list.find((session) => session.id === preferredSessionId);
            if (!exact) {
              let exactResponse;
              try {
                exactResponse = await orderInteractionsApi.getSession(preferredSessionId);
                if (requestVersion !== sessionRequestVersion.current) return;
              } catch (caughtError) {
                if (requestVersion !== sessionRequestVersion.current) return;
                console.error('加载指定聊天会话失败', caughtError);
                setSessions(list);
                activeSessionIdRef.current = null;
                setCurrentSessionId(null);
                setMessages([]);
                notify.error('该聊天会话不存在或无权访问，请从列表选择会话');
                return;
              }
              if (!exactResponse.success || !exactResponse.data) {
                setSessions(list);
                activeSessionIdRef.current = null;
                setCurrentSessionId(null);
                setMessages([]);
                notify.error(exactResponse.message || '该聊天会话不存在或无权访问');
                return;
              }
              list = [exactResponse.data as SessionDisplay, ...list];
            }
          }
          setSessions(list);
          if (list.length > 0) {
            const target = preferredSessionId
              ? list.find((session) => session.id === preferredSessionId)
              : list[0];
            if (!target) return;
            if (preferredSessionId !== null) setMobileShowThread(true);
            activeSessionIdRef.current = target.id;
            setCurrentSessionId(target.id);
            setHasInitialScroll(false);
            await loadMessages(target.id);
          }
        } else {
          notify.error(res.message || '加载会话列表失败');
        }
      } catch (caughtError) {
        if (requestVersion !== sessionRequestVersion.current) return;
        console.error('加载会话列表失败', caughtError);
        setSessions([]);
        activeSessionIdRef.current = null;
        setCurrentSessionId(null);
        setMessages([]);
        notify.error('加载会话列表失败，请稍后重试');
      } finally {
        if (requestVersion === sessionRequestVersion.current) setLoadingSessions(false);
      }
    },
    [loadMessages],
  );

  useEffect(() => {
    void loadSessions(initialSessionId);
  }, [initialSessionId, loadSessions]);

  useEffect(() => {
    if (!showEmojiPicker || emojiData) return;

    let cancelled = false;

    void import('@emoji-mart/data')
      .then((module) => {
        if (!cancelled) {
          setEmojiData(module.default ?? module);
        }
      })
      .catch((caughtError) => {
        console.error('加载表情数据失败', caughtError);
        if (!cancelled) {
          setShowEmojiPicker(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showEmojiPicker, emojiData]);

  const handleSelectSession = async (session: SessionDisplay) => {
    setMobileShowThread(true);
    if (session.id === currentSessionId) return;
    activeSessionIdRef.current = session.id;
    sendRequestVersion.current += 1;
    setSending(false);
    setCurrentSessionId(session.id);
    setMessages([]);
    setHasOlderMessages(false);
    setMessage('');
    setHasInitialScroll(false);
    await loadMessages(session.id);
  };

  const loadMoreSessions = async () => {
    if (loadingMoreSessions || !hasMoreSessions) return;
    setLoadingMoreSessions(true);
    try {
      const res = await chatApi.getList({ limit: 50, offset: sessionOffset.current });
      if (res.success) {
        const existing = new Set(sessions.map((session) => session.id));
        const next = ((res.data || []) as SessionDisplay[]).filter(
          (session) => !existing.has(session.id),
        );
        setSessions((previous) => [...previous, ...next]);
        sessionOffset.current += (res.data || []).length;
        setHasMoreSessions((res.data || []).length >= 50);
      } else {
        notify.error(res.message || '加载更多会话失败');
      }
    } catch (caughtError) {
      console.error('加载更多会话失败', caughtError);
      notify.error('加载更多会话失败，请稍后重试');
    } finally {
      setLoadingMoreSessions(false);
    }
  };

  const handleSend = async () => {
    if (!message.trim() || !currentSessionId || sending) return;
    const sessionId = currentSessionId;
    const requestVersion = ++sendRequestVersion.current;
    setSending(true);
    try {
      const res = await chatApi.sendMessage(sessionId, {
        type: 'TEXT',
        content: message.trim(),
      });
      if (
        requestVersion !== sendRequestVersion.current ||
        activeSessionIdRef.current !== sessionId
      ) {
        return;
      }
      if (res.success) {
        setMessages((prev) =>
          prev.some((item) => item.id === res.data.id) ? prev : [...prev, res.data],
        );
        setMessage('');
        setSessions((prev) =>
          prev.map((session) =>
            session.id === sessionId
              ? { ...session, lastMessage: res.data.content, lastTime: res.data.createdAt }
              : session,
          ),
        );
      } else {
        notify.error(res.message || '发送消息失败');
      }
    } catch (caughtError) {
      console.error('发送消息失败', caughtError);
      notify.error('发送消息失败，请稍后重试');
    } finally {
      if (requestVersion === sendRequestVersion.current) setSending(false);
    }
  };

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === currentSessionId) || null,
    [sessions, currentSessionId],
  );

  const myAvatarUrl = useMemo(() => {
    if (!currentUser) return null;
    const seed = currentUser.id || currentUser.studentId || 'user';
    return (
      currentUser.avatarUrl ||
      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(String(seed))}`
    );
  }, [currentUser]);

  const handleEmojiSelect = (emoji: EmojiSelection) => {
    if (!emoji.native) return;
    setMessage((prev) => prev + emoji.native);
    setShowEmojiPicker(false);
  };

  const handleImageButtonClick = () => {
    if (!activeSession || !imageInputRef.current || sending) return;
    imageInputRef.current.click();
  };

  const handleImageChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !currentSessionId) {
      return;
    }

    event.target.value = '';
    const sessionId = currentSessionId;
    const requestVersion = ++sendRequestVersion.current;

    try {
      setSending(true);

      const uploadRes = await fileApi.uploadImage(file, 'chat');
      if (!uploadRes.success || !uploadRes.data?.url) {
        notify.error(uploadRes.message || '上传图片失败，请稍后重试');
        return;
      }

      const sendRes = await chatApi.sendMessage(sessionId, {
        type: 'IMAGE',
        content: uploadRes.data.url,
      });

      if (
        requestVersion !== sendRequestVersion.current ||
        activeSessionIdRef.current !== sessionId
      ) {
        return;
      }

      if (sendRes.success) {
        setMessages((prev) =>
          prev.some((item) => item.id === sendRes.data.id) ? prev : [...prev, sendRes.data],
        );
        setSessions((prev) =>
          prev.map((session) =>
            session.id === sessionId
              ? { ...session, lastMessage: '[图片]', lastTime: sendRes.data.createdAt }
              : session,
          ),
        );
      } else {
        notify.error(sendRes.message || '发送图片失败');
      }
    } catch (caughtError) {
      console.error('发送图片失败', caughtError);
      notify.error('发送图片失败，请稍后重试');
    } finally {
      if (requestVersion === sendRequestVersion.current) setSending(false);
    }
  };

  const canRecall = (msg: ChatMessageWithSender): boolean => {
    if (!currentUser || !msg.createdAt) return false;
    if (msg.isRecalled) return false;
    if (String(msg.senderId) !== String(currentUser.id)) return false;
    const created = new Date(msg.createdAt).getTime();
    if (Number.isNaN(created)) return false;
    return Date.now() - created <= 2 * 60 * 1000;
  };

  const handleRecall = async (msg: ChatMessageWithSender) => {
    if (!currentSessionId || !canRecall(msg)) return;

    const isLast = messages.length > 0 && messages[messages.length - 1].id === msg.id;
    try {
      const res = await chatApi.recallMessage(msg.id);
      if (res.success && res.data) {
        const recalled = res.data as ChatMessageWithSender;
        setMessages((prev) => prev.map((item) => (item.id === msg.id ? recalled : item)));
        if (isLast) {
          setSessions((prev) =>
            prev.map((session) =>
              session.id === currentSessionId
                ? { ...session, lastMessage: '你撤回了一条消息', lastTime: recalled.createdAt }
                : session,
            ),
          );
        }
      } else {
        notify.error(res.message || '撤回失败，请稍后重试');
      }
    } catch (caughtError: unknown) {
      console.error('撤回消息失败', caughtError);
      const errorLike = caughtError as ApiErrorLike;
      notify.error(errorLike.response?.data?.message || '撤回失败，可能已超过可撤回时间');
    }
  };

  return (
    <div className="h-[100dvh] bg-canvas flex flex-col overflow-hidden">
      <Navbar />

      <div className="flex-1 pt-20 sm:pt-24 pb-4 sm:pb-6 max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 overflow-hidden">
        <div className="bg-surface rounded-[1.5rem] shadow-card border border-line overflow-hidden flex h-full min-h-[480px]">
          {/* Session List Sidebar */}
          <div
            className={`w-full md:w-80 border-r border-line flex-col bg-surface ${
              mobileShowThread ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between bg-canvas/60">
              <div className="flex items-center gap-2">
                <MessageCircle size={17} className="text-accent-500" />
                <h2 className="font-bold text-base text-ink">消息会话</h2>
              </div>
              <span className="text-xs text-ink-muted tabular-nums">{sessions.length}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-line/60">
              {loadingSessions ? (
                <div className="h-full flex items-center justify-center text-ink-muted text-sm">
                  加载中...
                </div>
              ) : sessions.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-ink-muted text-sm px-6 text-center gap-2">
                  <MessageCircle size={24} className="text-ink-faint" />
                  <span>暂无聊天会话</span>
                </div>
              ) : (
                sessions.map((session) => {
                  const isActive = session.id === currentSessionId;
                  const name = session.partnerName || getUserDisplayName(session.buyer, '同学');
                  const seed = session.partnerId || name;
                  const avatar =
                    session.partnerAvatar ||
                    getUserAvatarUrl(
                      session.buyer,
                      `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(String(seed))}`,
                    ) ||
                    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(String(seed))}`;

                  return (
                    <button
                      type="button"
                      key={session.id}
                      onClick={() => void handleSelectSession(session)}
                      className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors ${
                        isActive ? 'bg-canvas' : 'hover:bg-canvas/60'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={avatar}
                          alt={name}
                          onError={handleAvatarError}
                          className={`w-11 h-11 rounded-full bg-sand object-cover border ${
                            isActive ? 'border-accent-400' : 'border-line'
                          }`}
                        />
                        {(session.unreadCount || 0) > 0 && (
                          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-accent-500 text-white text-[10px] font-semibold flex items-center justify-center rounded-full border-2 border-surface tabular-nums">
                            {session.unreadCount}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline mb-0.5 gap-2">
                          <h3 className="font-semibold text-sm text-ink truncate">{name}</h3>
                          <span className="text-[11px] text-ink-muted tabular-nums shrink-0">
                            {formatTime(session.lastTime || session.updatedAt)}
                          </span>
                        </div>
                        <p className="text-xs text-ink-secondary truncate">
                          {typeof session.lastMessage === 'string'
                            ? session.lastMessage
                            : session.lastMessage?.type === 'IMAGE'
                              ? '[图片]'
                              : session.lastMessage?.content || '暂无聊天记录'}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
              {!loadingSessions && sessions.length > 0 && hasMoreSessions && (
                <button
                  type="button"
                  onClick={() => void loadMoreSessions()}
                  disabled={loadingMoreSessions}
                  className="w-full px-4 py-3 text-xs font-medium text-accent-600 hover:bg-canvas disabled:opacity-50"
                >
                  {loadingMoreSessions ? '加载中...' : '加载更多会话'}
                </button>
              )}
            </div>
          </div>

          {/* Active Thread */}
          <div
            className={`flex-1 flex-col bg-surface ${mobileShowThread ? 'flex' : 'hidden md:flex'}`}
          >
            {/* Thread Header */}
            <div className="bg-surface border-b border-line shadow-sm">
              {activeSession ? (
                <div className="flex flex-col">
                  <div className="flex items-center gap-2 px-4 py-3">
                    <button
                      type="button"
                      aria-label="返回会话列表"
                      onClick={() => setMobileShowThread(false)}
                      className="md:hidden w-8 h-8 flex items-center justify-center rounded-full hover:bg-sand text-ink"
                    >
                      <ChevronLeft size={18} />
                    </button>

                    <Link
                      to={`/user/${activeSession.partnerId}`}
                      className="flex items-center gap-3 group flex-1 min-w-0"
                    >
                      {(() => {
                        const headerSeed =
                          activeSession.partnerId || activeSession.partnerName || 'user';
                        const headerAvatar =
                          activeSession.partnerAvatar ||
                          `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(String(headerSeed))}`;
                        return (
                          <img
                            src={headerAvatar}
                            alt=""
                            onError={handleAvatarError}
                            className="w-10 h-10 rounded-full bg-sand border border-line object-cover shrink-0"
                          />
                        );
                      })()}
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-ink group-hover:text-accent-600 transition-colors truncate">
                          {activeSession.partnerName || '同学'}
                        </h3>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              socketStatus === 'connected'
                                ? 'bg-emerald-500'
                                : socketStatus === 'connecting' || socketStatus === 'reconnecting'
                                  ? 'bg-amber-400 animate-pulse'
                                  : 'bg-slate-300'
                            }`}
                          />
                          <span className="text-[11px] text-ink-muted">
                            {socketStatus === 'connected'
                              ? '实时连接已建立'
                              : socketStatus === 'reconnecting'
                                ? '正在重连实时通道...'
                                : socketStatus === 'connecting'
                                  ? '正在连接实时通道...'
                                  : '实时连接已断开'}
                          </span>
                        </div>
                      </div>
                    </Link>
                  </div>

                  {activeSession.productId && (
                    <div className="mx-4 mb-3 bg-canvas border border-line rounded-2xl overflow-hidden">
                      <button
                        type="button"
                        className="w-full flex items-center justify-between text-xs text-ink-muted px-3.5 py-2 hover:text-ink transition-colors"
                        onClick={() => setShowProduct((prev) => !prev)}
                      >
                        <span>正在沟通的商品</span>
                        <ChevronDown
                          size={15}
                          className={`transition-transform duration-200 ${showProduct ? 'rotate-180' : ''}`}
                        />
                      </button>
                      {showProduct && (
                        <Link
                          to={`/product/${activeSession.productId}`}
                          className="flex items-center gap-3.5 px-3.5 pb-3 pt-1 hover:bg-sand/50 transition-colors"
                        >
                          {activeSession.productThumbnail && (
                            <img
                              src={activeSession.productThumbnail}
                              alt={activeSession.productTitle || '商品缩略图'}
                              onError={handleProductImageError}
                              className="w-14 h-14 rounded-xl object-cover bg-surface shrink-0 border border-line"
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-ink truncate">
                              {activeSession.productTitle || '商品详情'}
                            </p>
                            {activeSession.productPrice != null && (
                              <p className="mt-0.5 text-sm font-bold text-accent-600 tabular-nums">
                                ¥{activeSession.productPrice}
                              </p>
                            )}
                          </div>
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="px-5 py-4 text-sm text-ink-muted">请选择左侧会话开始聊天</div>
              )}
            </div>

            {/* Messages Thread */}
            <div
              ref={messagesContainerRef}
              data-testid="chat-messages"
              className="flex-1 min-h-[240px] overflow-y-auto px-3 py-4 sm:p-5 space-y-3.5 no-scrollbar bg-canvas"
            >
              {activeSession && hasOlderMessages && (
                <button
                  type="button"
                  onClick={() => void loadOlderMessages()}
                  disabled={loadingOlderMessages}
                  className="mx-auto block rounded-full border border-line bg-surface px-4 py-1.5 text-xs text-ink-secondary hover:text-ink disabled:opacity-50"
                >
                  {loadingOlderMessages ? '加载中...' : '加载更早消息'}
                </button>
              )}
              {loadingMessages ? (
                <div className="h-full flex items-center justify-center text-ink-muted text-sm">
                  加载消息中...
                </div>
              ) : !activeSession ? (
                <div className="h-full flex items-center justify-center text-ink-muted text-sm">
                  请选择左侧会话
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-ink-muted text-sm">
                  暂无消息，发一句打个招呼吧。
                </div>
              ) : (
                messages.map((msg, index) => {
                  const isMe = currentUser && String(msg.senderId) === String(currentUser.id);
                  const isRecalled = msg.isRecalled;
                  const showRecall = isMe && canRecall(msg);

                  return (
                    <React.Fragment key={msg.id}>
                      {shouldShowTimeDivider(messages, index) && (
                        <div className="flex justify-center my-2">
                          <span className="text-[11px] text-ink-muted bg-sand/70 px-2.5 py-0.5 rounded-full tabular-nums">
                            {formatMessageTimeLabel(msg.createdAt)}
                          </span>
                        </div>
                      )}

                      {isRecalled ? (
                        <div className="flex justify-center my-1 text-[11px] text-ink-muted">
                          <span className="px-3 py-1 rounded-full bg-surface border border-line">
                            {isMe ? '你撤回了一条消息' : '对方撤回了一条消息'}
                          </span>
                        </div>
                      ) : (
                        <div
                          className={`flex gap-2.5 ${
                            isMe ? 'items-end justify-end' : 'items-end justify-start'
                          }`}
                        >
                          <div className="max-w-[72%] flex flex-col gap-1">
                            <div
                              className={`rounded-2xl px-4 py-2.5 text-sm shadow-card ${
                                isMe
                                  ? 'bg-accent-500 text-white rounded-br-sm shadow-accent-500/20'
                                  : 'bg-surface text-ink rounded-bl-sm border border-line'
                              }`}
                            >
                              {msg.type === 'IMAGE' ? (
                                <img
                                  src={msg.content}
                                  alt="sent image"
                                  className="rounded-xl max-w-full max-h-72 object-contain"
                                  onError={handleProductImageError}
                                  onLoad={() => scrollToBottom('auto')}
                                />
                              ) : (
                                <p className="leading-relaxed whitespace-pre-wrap break-words">
                                  {msg.content}
                                </p>
                              )}
                            </div>
                            {showRecall && (
                              <button
                                type="button"
                                onClick={() => void handleRecall(msg)}
                                className="self-end text-[11px] text-ink-muted hover:text-rose-600 transition-colors"
                              >
                                撤回
                              </button>
                            )}
                          </div>
                          {isMe && myAvatarUrl && (
                            <div className="w-8 h-8 rounded-full bg-sand border border-line overflow-hidden shrink-0">
                              <img
                                src={myAvatarUrl}
                                alt=""
                                className="w-full h-full object-cover"
                                onError={handleAvatarError}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="px-3 py-3 sm:px-4 bg-surface border-t border-line flex flex-col gap-2">
              <div className="flex items-center gap-1.5 relative">
                <button
                  type="button"
                  aria-label="发送图片"
                  onClick={handleImageButtonClick}
                  disabled={!activeSession || sending}
                  className="w-9 h-9 flex items-center justify-center text-ink-muted hover:text-ink hover:bg-sand rounded-full transition-colors disabled:opacity-40"
                >
                  <ImageIcon size={18} />
                </button>
                <button
                  type="button"
                  aria-label="选择表情"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  disabled={!activeSession}
                  className="w-9 h-9 flex items-center justify-center text-ink-muted hover:text-ink hover:bg-sand rounded-full transition-colors disabled:opacity-40"
                >
                  <Smile size={18} />
                </button>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleImageChange}
                />

                {showEmojiPicker && (
                  <div className="absolute bottom-11 left-0 z-20">
                    <Suspense
                      fallback={
                        <div className="w-[352px] rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-ink-muted shadow-popover">
                          正在加载表情面板...
                        </div>
                      }
                    >
                      {emojiData ? (
                        <EmojiPicker
                          data={emojiData}
                          onEmojiSelect={(emoji: EmojiSelection) => handleEmojiSelect(emoji)}
                          theme="light"
                        />
                      ) : (
                        <div className="w-[352px] rounded-2xl border border-line bg-surface px-4 py-3 text-xs text-ink-muted shadow-popover">
                          正在加载表情面板...
                        </div>
                      )}
                    </Suspense>
                  </div>
                )}
              </div>

              <div className="flex items-end gap-2.5">
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={
                    activeSession
                      ? '输入消息，按 Enter 发送（Shift+Enter 换行）...'
                      : '请选择左侧会话后再发送'
                  }
                  rows={2}
                  className="flex-1 bg-canvas border border-line rounded-2xl px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:bg-surface focus:border-ink outline-none resize-none transition-colors"
                  disabled={!activeSession}
                />
                <button
                  type="button"
                  aria-label="发送消息"
                  onClick={() => void handleSend()}
                  className={`h-11 px-4 rounded-2xl transition-all inline-flex items-center justify-center gap-1.5 text-sm font-semibold shrink-0 ${
                    message.trim() && activeSession && !sending
                      ? 'bg-accent-500 hover:bg-accent-600 text-white shadow-sm active:scale-[0.98]'
                      : 'bg-sand text-ink-faint cursor-not-allowed'
                  }`}
                  disabled={!message.trim() || !activeSession || sending}
                >
                  <Send size={16} />
                  <span className="hidden sm:inline">发送</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Chat;
