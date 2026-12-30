import React, { useEffect, useState } from 'react';
import { Modal } from './Surface';
import ToastContainer, { type ToastItem } from './ToastContainer';
import { subscribeConfirmAction, subscribeGlobalToast, type ConfirmRequest } from '../lib/notify';

const GlobalNotifyHost: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  const pendingConfirm = queue[0];

  useEffect(() => {
    const unsubToast = subscribeGlobalToast((event) => {
      setToasts((prev) => [...prev, event]);
    });
    const unsubConfirm = subscribeConfirmAction((request) => {
      setQueue((previous) => [...previous, request]);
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
    setQueue((previous) => previous.slice(1));
    resolve(accepted);
  };

  return (
    <>
      <ToastContainer
        toasts={toasts}
        onRemove={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
      {pendingConfirm && (
        <Modal
          title={pendingConfirm.title}
          onClose={() => handleCloseConfirm(false)}
          footer={
            <>
              <button className="action" onClick={() => handleCloseConfirm(false)}>
                {pendingConfirm.cancelText ?? '取消'}
              </button>
              <button
                className={
                  pendingConfirm.tone === 'danger' ? 'action destructive' : 'action primary'
                }
                onClick={() => handleCloseConfirm(true)}
              >
                {pendingConfirm.confirmText ?? '确认'}
              </button>
            </>
          }
        >
          <p className="text-ink-secondary leading-7 break-words">{pendingConfirm.description}</p>
        </Modal>
      )}
    </>
  );
};
export default GlobalNotifyHost;
