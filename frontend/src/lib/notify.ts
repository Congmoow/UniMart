import type { ToastType } from '../components/Toast';

export interface ToastEvent {
  id: string;
  message: string;
  type: ToastType;
  duration: number;
}

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary';
  resolve: (confirmed: boolean) => void;
}

type ToastListener = (event: ToastEvent) => void;
type ConfirmListener = (request: ConfirmRequest) => void;

const toastListeners = new Set<ToastListener>();
const confirmListeners = new Set<ConfirmListener>();
let nextId = 0;

function emitToast(message: string, type: ToastType, duration = 3000): void {
  const event: ToastEvent = {
    id: `global-toast-${nextId++}`,
    message,
    type,
    duration,
  };
  toastListeners.forEach((listener) => listener(event));
}

export const notify = {
  success: (message: string, duration = 3000) => emitToast(message, 'success', duration),
  error: (message: string, duration = 3500) => emitToast(message, 'error', duration),
  warning: (message: string, duration = 3500) => emitToast(message, 'warning', duration),
  info: (message: string, duration = 3000) => emitToast(message, 'info', duration),
};

export function subscribeGlobalToast(listener: ToastListener): () => void {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

export function subscribeConfirmAction(listener: ConfirmListener): () => void {
  confirmListeners.add(listener);
  return () => {
    confirmListeners.delete(listener);
  };
}

export function confirmAction(options: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  if (confirmListeners.size === 0) {
    // 确认窗口未挂载时，不能视作用户已经同意。
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const request: ConfirmRequest = { ...options, resolve };
    confirmListeners.forEach((listener) => listener(request));
  });
}
