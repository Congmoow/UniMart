import { useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';
import AuthForm from './AuthForm';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: () => void;
}
export default function AuthModal({ isOpen, ...props }: Props) {
  return isOpen ? <AuthDialog {...props} /> : null;
}

function AuthDialog({ onClose, onLoginSuccess }: Omit<Props, 'isOpen'>) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="账号登录与注册"
      className="um-dialog auth-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative">
        <button
          type="button"
          className="round-action auth-close"
          aria-label="关闭弹窗"
          onClick={onClose}
        >
          <X size={19} />
        </button>
        <AuthForm
          modal
          onSuccess={() => {
            onLoginSuccess();
            onClose();
          }}
        />
      </div>
    </dialog>
  );
}
