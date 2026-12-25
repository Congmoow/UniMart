import { useEffect, useRef, useState } from 'react';
import type { ChatMessageWithSender } from '@unimart/shared';
import { chatApi } from '../api';

export type ChatSocketStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export interface ChatRealtimeEvent {
  type?: string;
  sessionId?: number;
  messageId?: number;
  message?: ChatMessageWithSender;
}

interface UseChatSocketOptions {
  sessionId: number | null;
  enabled?: boolean;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  onMessage?: (message: ChatMessageWithSender) => void;
  onRecall?: (recalledId: number, message?: ChatMessageWithSender) => void;
}

const PERMANENT_CLOSE_CODES = new Set([4401, 4403]);

export function useChatSocket({
  sessionId,
  enabled = true,
  baseReconnectDelayMs = 1000,
  maxReconnectDelayMs = 15000,
  onMessage,
  onRecall,
}: UseChatSocketOptions): ChatSocketStatus {
  const [status, setStatus] = useState<ChatSocketStatus>('idle');
  const onMessageRef = useRef(onMessage);
  const onRecallRef = useRef(onRecall);

  onMessageRef.current = onMessage;
  onRecallRef.current = onRecall;

  useEffect(() => {
    if (!sessionId || !enabled || typeof WebSocket === 'undefined') {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let activeSocket: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const clearTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled) {
        return;
      }
      clearTimer();
      const delay = Math.min(baseReconnectDelayMs * 2 ** attempt, maxReconnectDelayMs);
      attempt += 1;
      setStatus('reconnecting');
      reconnectTimer = window.setTimeout(() => {
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (cancelled) {
        return;
      }
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      let ticket: string | undefined;
      try {
        const res = await chatApi.issueWsTicket(sessionId);
        if (res.success && res.data?.ticket) {
          ticket = res.data.ticket;
        }
      } catch {
        ticket = undefined;
      }

      if (cancelled) {
        return;
      }
      if (!ticket) {
        scheduleReconnect();
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const socket = new WebSocket(
        `${protocol}://${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}&sessionId=${sessionId}`,
      );
      activeSocket = socket;

      socket.onopen = () => {
        if (cancelled) {
          socket.close();
          return;
        }
        attempt = 0;
        setStatus('connected');
      };

      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as ChatRealtimeEvent;
          if (Number(payload.sessionId) !== sessionId) {
            return;
          }
          if (payload.type === 'recall') {
            const recalledId = payload.message?.id ?? payload.messageId;
            if (recalledId) {
              onRecallRef.current?.(recalledId, payload.message);
            }
            return;
          }
          if (payload.type === 'message' && payload.message) {
            onMessageRef.current?.(payload.message);
          }
        } catch (caughtError) {
          console.error('解析实时消息失败', caughtError);
        }
      };

      socket.onclose = (event) => {
        if (activeSocket === socket) {
          activeSocket = null;
        }
        if (cancelled) {
          return;
        }
        if (PERMANENT_CLOSE_CODES.has(event.code)) {
          setStatus('disconnected');
          return;
        }
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (!cancelled && !activeSocket) {
        attempt = 0;
        clearTimer();
        void connect();
      }
    };

    window.addEventListener('online', handleOnline);
    void connect();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      clearTimer();
      if (activeSocket) {
        activeSocket.onclose = null;
        activeSocket.close();
        activeSocket = null;
      }
    };
  }, [sessionId, enabled, baseReconnectDelayMs, maxReconnectDelayMs]);

  return status;
}
