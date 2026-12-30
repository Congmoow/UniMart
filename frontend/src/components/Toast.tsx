import React, { useEffect } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  onClose: () => void;
}

const Toast: React.FC<ToastProps> = ({ message, type = 'info', duration = 3000, onClose }) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, duration);

    return () => clearTimeout(timer);
  }, [duration, onClose]);

  const config = {
    success: {
      icon: CheckCircle2,
      badge: 'bg-emerald-50 text-emerald-600',
      border: 'border-emerald-200/80',
    },
    error: {
      icon: XCircle,
      badge: 'bg-rose-50 text-rose-600',
      border: 'border-rose-200/80',
    },
    warning: {
      icon: AlertTriangle,
      badge: 'bg-amber-50 text-amber-600',
      border: 'border-amber-200/80',
    },
    info: {
      icon: Info,
      badge: 'bg-sand text-ink',
      border: 'border-line',
    },
  };

  const { icon: Icon, badge, border } = config[type];

  return (
    <motion.div
      initial={{ opacity: 0, y: -14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -14, scale: 0.96 }}
      role={type === 'error' ? 'alert' : 'status'}
      className={`bg-surface ${border} border rounded-xl shadow-popover px-4 py-3 flex items-center gap-3 w-full max-w-sm`}
    >
      <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${badge}`}>
        <Icon size={16} />
      </div>
      <p className="text-ink flex-1 text-sm font-medium leading-snug">{message}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="关闭通知"
        className="shrink-0 p-1 hover:bg-sand rounded-full transition-colors text-ink-muted hover:text-ink"
      >
        <X size={15} />
      </button>
    </motion.div>
  );
};

export default Toast;
