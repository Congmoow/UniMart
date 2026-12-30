import React, { Suspense, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { routeId } from '../lib/route-id';
import '../styles/chat.css';
import emojiZh from '@emoji-mart/data/i18n/zh.json';
import Navbar from '../components/Navbar';
import { Link, useLocation } from 'react-router-dom';
import {
  Send,
  Image as ImageIcon,
  Smile,
  ChevronDown,
  Search,
  ReceiptText,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import { chatApi, fileApi } from '../api';
import { orderInteractionsApi } from '../api/orderInteractions';
import { getCurrentUser } from '../lib/auth';
import { notify } from '../lib/notify';
import { Modal, Notice } from '../components/Surface';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import { useChatSocket } from '../hooks/useChatSocket';
import type { ChatMessage, ChatMessageWithSender, ChatSessionWithDetails } from '@unimart/shared';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';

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

// 会话列表与聊天标题始终展示同一位对方同学。
function sessionPartner(session: SessionDisplay, userId?: number | string) {
  const id =
    session.partnerId ??
    (String(session.buyerId) === String(userId) ? session.sellerId : session.buyerId);
  const user = id === session.sellerId ? session.seller : session.buyer;
  return {
    id,
    name: session.partnerName || getUserDisplayName(user),
    avatar: session.partnerAvatar || getDisplayAvatar(user, id),
  };
}

function TradeMessage({ content, buyer }: { content: string; buyer: boolean }) {
  const number = content.match(/订单号\s*([^），,\s)]+)/)?.[1];
  if (!number) return <p className="system-message">{content}</p>;
  const details = content
    .replace(/tradeMethod=pickup/g, '线下自提')
    .replace(/tradeMethod=delivery/g, '送货上门')
    .replace(/paymentMethod=offline/g, '当面付款')
    .replace(/paymentMethod=online/g, '在线支付')
    .replace(/;/g, ' · ');
  return (
    <article className="trade-message">
      <header>
        <ReceiptText size={18} />
        已下单<span>系统通知</span>
      </header>
      <p>订单号 {number}</p>
      <details>
        <summary>查看交接信息</summary>
        <p>{details}</p>
      </details>
      <Link className="text-action" to={'/my-orders?role=' + (buyer ? 'BUY' : 'SELL')}>
        查看我的订单
        <ChevronRight size={15} />
      </Link>
    </article>
  );
}

const Chat: React.FC = () => {
  const [sessionError, setSessionError] = useState(false);
  const [threadError, setThreadError] = useState(false);
  const [enlarged, setEnlarged] = useState('');
  const [find, setFind] = useState('');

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
    return routeId(rawSessionId) ?? -1;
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
                lastMessage: incoming,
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
    setThreadError(false);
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
        setThreadError(true);
      }
    } catch (caughtError) {
      console.error('加载消息失败', caughtError);
      if (requestVersion === messageRequestVersion.current) setThreadError(true);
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
      setMobileShowThread(false);
      setSessionError(false);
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
              if (!exactResponse.success || exactResponse.data?.id !== preferredSessionId) {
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
          // 手机首先只展示列表，点击会话后再读取消息并发送已读回执。
          if (preferredSessionId === null && window.matchMedia?.('(max-width: 767px)').matches)
            return;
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
          setSessionError(true);
        }
      } catch (caughtError) {
        if (requestVersion !== sessionRequestVersion.current) return;
        console.error('加载会话列表失败', caughtError);
        setSessions([]);
        activeSessionIdRef.current = null;
        setCurrentSessionId(null);
        setMessages([]);
        setSessionError(true);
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
          notify.error('表情暂时无法加载，请稍后重试');
          setShowEmojiPicker(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showEmojiPicker, emojiData]);

  const handleSelectSession = async (session: SessionDisplay) => {
    setShowEmojiPicker(false);
    setMobileShowThread(true);
    if (session.id === currentSessionId) {
      requestAnimationFrame(() => scrollToBottom('instant'));
      return;
    }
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
        setMessage((current) => (current === message ? '' : current));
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

  const myAvatarUrl = currentUser && getDisplayAvatar(currentUser, currentUser.id);
  const partner = activeSession && sessionPartner(activeSession, currentUser?.id);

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

  const sessionRows = sessions.filter((s) => {
    const partnerName = sessionPartner(s, currentUser?.id).name;
    return [partnerName, s.productTitle, s.product?.title].some((t) =>
      t?.toLowerCase().includes(find.trim().toLowerCase()),
    );
  });
  const item = activeSession?.product;
  const threadStatus =
    socketStatus === 'connected'
      ? '实时连接已建立'
      : socketStatus === 'reconnecting'
        ? '正在重连'
        : socketStatus === 'connecting'
          ? '正在连接'
          : '实时连接已断开';
  return (
    <div className="chat-screen">
      <Navbar />
      <main className="page-width messenger paper">
        <aside className={mobileShowThread ? 'thread-menu mobile-hidden' : 'thread-menu'}>
          <header>
            <div className="section-heading">
              <h1>消息会话</h1>
              <span className="tag blue">{sessions.length}</span>
            </div>
            <label className="chat-find">
              <Search size={16} />
              <input
                type="search"
                aria-label="查找会话"
                value={find}
                onChange={(e) => setFind(e.target.value)}
                placeholder="搜索已加载的同学或商品"
              />
            </label>
          </header>
          <div className="session-list">
            {loadingSessions ? (
              <Notice title="加载会话…" busy />
            ) : sessionError ? (
              <Notice title="会话加载失败" retry={() => void loadSessions(initialSessionId)} />
            ) : !sessionRows.length ? (
              <Notice
                title={find ? '没有匹配的会话' : '暂无聊天会话'}
                action={
                  find ? (
                    <button className="action" onClick={() => setFind('')}>
                      清空搜索
                    </button>
                  ) : (
                    <Link to="/market" className="action">
                      逛逛集市
                    </Link>
                  )
                }
              />
            ) : (
              sessionRows.map((s) => {
                const who = sessionPartner(s, currentUser?.id);
                const last = s.lastMessage;
                const text =
                  typeof last === 'string'
                    ? last
                    : last?.isRecalled
                      ? '消息已撤回'
                      : last?.type === 'SYSTEM'
                        ? '订单动态'
                        : last?.type === 'IMAGE'
                          ? '[图片]'
                          : last?.content || '暂无聊天记录';
                return (
                  <button
                    type="button"
                    className="session-button"
                    key={s.id}
                    aria-pressed={s.id === currentSessionId}
                    onClick={() => void handleSelectSession(s)}
                  >
                    <img src={who.avatar} alt="" onError={handleAvatarError} />
                    <span>
                      <strong>{who.name}</strong>
                      <small>{s.productTitle || s.product?.title || '校园闲置'}</small>
                      <span>{text}</span>
                    </span>
                    <span>
                      <time>{formatTime(s.lastTime || s.updatedAt)}</time>
                      {!!s.unreadCount && <b>{s.unreadCount}</b>}
                    </span>
                  </button>
                );
              })
            )}
            {hasMoreSessions && !loadingSessions && (
              <button
                className="text-action w-full"
                disabled={loadingMoreSessions}
                onClick={() => void loadMoreSessions()}
              >
                {loadingMoreSessions ? '加载中…' : '加载更多会话'}
              </button>
            )}
          </div>
        </aside>
        <section className={!mobileShowThread ? 'chat-thread mobile-hidden' : 'chat-thread'}>
          {activeSession ? (
            <header className="chat-peer">
              <button
                className="round-action md:hidden"
                type="button"
                aria-label="返回会话列表"
                onClick={() => setMobileShowThread(false)}
              >
                <ChevronLeft size={18} />
              </button>
              <Link to={'/user/' + partner?.id}>
                <img src={partner?.avatar} alt="" onError={handleAvatarError} />
                <div>
                  <strong>{partner?.name}</strong>
                  <p
                    role="status"
                    className={socketStatus === 'connected' ? 'text-emerald-700' : 'text-ink-muted'}
                  >
                    {threadStatus}
                  </p>
                </div>
              </Link>
              {!!activeSession.productId && (
                <button
                  className="text-action"
                  type="button"
                  aria-expanded={showProduct}
                  onClick={() => setShowProduct((x) => !x)}
                >
                  商品
                  <ChevronDown size={16} className={showProduct ? 'rotate-180' : ''} />
                </button>
              )}
            </header>
          ) : (
            <header className="chat-peer">请选择左侧会话开始聊天</header>
          )}
          {activeSession?.productId && showProduct && (
            <Link className="chat-item" to={'/product/' + activeSession.productId}>
              <img
                alt=""
                src={activeSession.productThumbnail || PRODUCT_IMAGE_FALLBACK}
                onError={handleProductImageError}
              />
              <div>
                <small>正在沟通的商品</small>
                <strong>{activeSession.productTitle || item?.title || '查看商品'}</strong>
              </div>
              {(activeSession.productPrice ?? item?.price) != null && (
                <b>¥{activeSession.productPrice ?? item?.price}</b>
              )}
              <ChevronRight size={16} />
            </Link>
          )}
          <div
            className="conversation"
            ref={messagesContainerRef}
            data-testid="chat-messages"
            role="log"
            aria-label="聊天记录"
          >
            {activeSession && hasOlderMessages && (
              <button
                type="button"
                className="text-action w-full"
                disabled={loadingOlderMessages}
                onClick={() => void loadOlderMessages()}
              >
                {loadingOlderMessages ? '加载中…' : '加载更早消息'}
              </button>
            )}
            {loadingMessages ? (
              <Notice title="正在加载消息…" busy />
            ) : !activeSession ? (
              <Notice
                title="从会话列表选择一位同学"
                action={
                  <Link className="action" to="/market">
                    去集市看看
                  </Link>
                }
              />
            ) : threadError ? (
              <Notice title="暂时无法查看消息" retry={() => void loadMessages(activeSession.id)} />
            ) : !messages.length ? (
              <Notice title="打个招呼吧">可以先问问成色，或约个时间当面看货。</Notice>
            ) : (
              messages.map((msg, i) => {
                const mine = String(msg.senderId) === String(currentUser?.id);
                return (
                  <React.Fragment key={msg.id}>
                    {shouldShowTimeDivider(messages, i) && (
                      <time className="time-cut">{formatMessageTimeLabel(msg.createdAt)}</time>
                    )}
                    {msg.isRecalled ? (
                      <div className="time-cut">
                        {mine ? '你撤回了一条消息' : '对方撤回了一条消息'}
                      </div>
                    ) : msg.type === 'SYSTEM' ? (
                      <TradeMessage content={msg.content} buyer={mine} />
                    ) : (
                      <div className={mine ? 'bubble-row mine' : 'bubble-row'}>
                        <img
                          alt=""
                          src={mine ? myAvatarUrl || undefined : partner?.avatar}
                          onError={handleAvatarError}
                        />
                        <div className="bubble-content">
                          {msg.type === 'IMAGE' ? (
                            <button className="chat-image" onClick={() => setEnlarged(msg.content)}>
                              <img
                                alt="查看聊天图片"
                                src={msg.content}
                                onError={handleProductImageError}
                                onLoad={() => scrollToBottom('auto')}
                              />
                            </button>
                          ) : (
                            <p>{msg.content}</p>
                          )}
                          {mine && canRecall(msg) && (
                            <button
                              type="button"
                              className="recall"
                              onClick={() => void handleRecall(msg)}
                            >
                              撤回
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>
          {activeSession && (
            <div
              className="composer"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setShowEmojiPicker(false);
              }}
            >
              <button
                className="round-action"
                aria-label="发送图片"
                disabled={sending}
                onClick={handleImageButtonClick}
              >
                <ImageIcon size={20} />
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleImageChange}
              />
              <button
                className="round-action"
                aria-label="选择表情"
                aria-expanded={showEmojiPicker}
                onClick={() => setShowEmojiPicker((x) => !x)}
              >
                <Smile size={20} />
              </button>
              {showEmojiPicker && (
                <div className="emoji-box">
                  <Suspense fallback="加载表情…">
                    {emojiData ? (
                      <EmojiPicker
                        data={emojiData}
                        onEmojiSelect={handleEmojiSelect}
                        theme="light"
                        i18n={emojiZh}
                        locale="zh"
                        previewPosition="none"
                        dynamicWidth
                      />
                    ) : (
                      '加载表情…'
                    )}
                  </Suspense>
                </div>
              )}
              <textarea
                aria-label="输入消息"
                rows={2}
                placeholder="输入消息，回车发送"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onFocus={() => setShowEmojiPicker(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
              />
              <button
                type="button"
                aria-label="发送消息"
                disabled={!message.trim() || sending}
                onClick={() => void handleSend()}
                className="action primary"
              >
                <Send size={17} />
                <span className="hidden sm:inline">{sending ? '发送中…' : '发送'}</span>
              </button>
            </div>
          )}
        </section>
      </main>
      {enlarged && (
        <Modal title="聊天图片" wide onClose={() => setEnlarged('')}>
          <img
            src={enlarged}
            alt="聊天图片"
            className="mx-auto max-h-[66dvh] object-contain"
            onError={handleProductImageError}
          />
        </Modal>
      )}
    </div>
  );
};
export default Chat;
