import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatSocket } from '../useChatSocket';
import { chatApi } from '../../api';

vi.mock('../../api', () => ({
  chatApi: {
    issueWsTicket: vi.fn(),
  },
}));

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  closed = false;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
  }

  emitOpen() {
    this.onopen?.();
  }

  emitMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  emitClose(code: number) {
    this.onclose?.({ code });
  }
}

describe('useChatSocket', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket as unknown as typeof WebSocket);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('connects with a short-lived ticket and delivers message and recall events', async () => {
    vi.mocked(chatApi.issueWsTicket).mockResolvedValue({
      success: true,
      data: { ticket: 'one-time-ticket-1', expiresIn: 30 },
    });

    const onMessage = vi.fn();
    const onRecall = vi.fn();

    const { result, unmount } = renderHook(() =>
      useChatSocket({
        sessionId: 12,
        onMessage,
        onRecall,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(chatApi.issueWsTicket).toHaveBeenCalledWith(12);
    expect(MockWebSocket.instances).toHaveLength(1);
    const socket = MockWebSocket.instances[0];
    expect(socket.url).toContain('/ws?ticket=one-time-ticket-1&sessionId=12');
    expect(socket.url).not.toContain('token=');

    act(() => {
      socket.emitOpen();
    });
    expect(result.current).toBe('connected');

    act(() => {
      socket.emitMessage({
        type: 'message',
        sessionId: 12,
        message: { id: 101, sessionId: 12, senderId: 2, content: 'hello', type: 'TEXT' },
      });
      socket.emitMessage({
        type: 'recall',
        sessionId: 12,
        messageId: 101,
      });
    });

    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onRecall).toHaveBeenCalledWith(101, undefined);

    unmount();
    expect(socket.closed).toBe(true);
  });

  it('reconnects with a fresh ticket after unexpected close and stops on 4401 revocation', async () => {
    vi.mocked(chatApi.issueWsTicket)
      .mockResolvedValueOnce({
        success: true,
        data: { ticket: 'ticket-first', expiresIn: 30 },
      })
      .mockResolvedValueOnce({
        success: true,
        data: { ticket: 'ticket-second', expiresIn: 30 },
      });

    const { result } = renderHook(() =>
      useChatSocket({
        sessionId: 15,
        baseReconnectDelayMs: 500,
        maxReconnectDelayMs: 2000,
      }),
    );

    await act(async () => {
      await Promise.resolve();
    });

    const first = MockWebSocket.instances[0];
    act(() => {
      first.emitOpen();
    });
    expect(result.current).toBe('connected');

    act(() => {
      first.emitClose(1006);
    });
    expect(result.current).toBe('reconnecting');

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });

    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1].url).toContain('ticket=ticket-second');

    act(() => {
      MockWebSocket.instances[1].emitClose(4401);
    });
    expect(result.current).toBe('disconnected');

    await act(async () => {
      vi.advanceTimersByTime(5000);
      await Promise.resolve();
    });
    expect(MockWebSocket.instances).toHaveLength(2);
  });
});
