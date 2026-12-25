import React, { useEffect, useState } from 'react';
import ToastContainer, { type ToastItem } from './ToastContainer';
import { subscribeConfirmAction, subscribeGlobalToast, type ConfirmRequest } from '../lib/notify';

const GlobalNotifyHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    const unsubToast = subscribeGlobalToast((event) => {
      setToasts((prev) => [...prev, event]);
    });
    const unsubConfirm = subscribeConfirmAction((request) => {
      setPendingConfirm(request);
    });
    return () => {
      unsubToast();
      unsubConfirm();
    };
  }, []);

  const handleCloseConfirm = (accepted: boolean) => {
    if (!pendingConfirm) {
      return;
    }
    const { resolve } = pendingConfirm;
    setPendingConfirm(null);
    resolve(accepted);
  };

  return (
    <>
      <ToastContainer
        toasts={toasts}
        onRemove={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[10000] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => handleCloseConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-slate-900 mb-2">{pendingConfirm.title}</h3>
            <p className="text-sm text-slate-600 mb-6">{pendingConfirm.description}</p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => handleCloseConfirm(false)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-medium transition-colors"
              >
                {pendingConfirm.cancelText ?? '取消'}
              </button>
              <button
                type="button"
                onClick={() => handleCloseConfirm(true)}
                className={`flex-1 py-2.5 text-white rounded-xl font-medium transition-colors ${
                  pendingConfirm.tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {pendingConfirm.confirmText ?? '确认'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default GlobalNotifyHost;
