import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowLeft, Loader2, RefreshCw, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import parcel from '../assets/campus/pending.webp';
import cat from '../assets/campus/listings.webp';

export function Back({
  to,
  children = '返回',
  goBack = false,
}: {
  to: string;
  children?: ReactNode;
  goBack?: boolean;
}) {
  const navigate = useNavigate();
  if (goBack)
    return (
      <button type="button" className="backlink" onClick={() => navigate(-1)}>
        <ArrowLeft size={16} aria-hidden />
        {children}
      </button>
    );
  return (
    <Link to={to} className="backlink">
      <ArrowLeft size={16} aria-hidden />
      {children}
    </Link>
  );
}

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div className="min-w-0">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

export function Notice({
  title,
  children,
  action,
  retry,
  busy = false,
  error = false,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  retry?: () => void;
  busy?: boolean;
  error?: boolean;
}) {
  return (
    <div className="surface-state" role={error || retry ? 'alert' : 'status'}>
      {busy ? (
        <Loader2 className="animate-spin text-accent-600" size={30} aria-hidden />
      ) : (
        <img src={error || retry ? parcel : cat} alt="" />
      )}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {retry && (
        <button className="action" type="button" onClick={retry}>
          <RefreshCw size={16} />
          重新加载
        </button>
      )}
      {action}
    </div>
  );
}

export function Skeletons({ count = 4 }: { count?: number }) {
  return (
    <>
      <span role="status" className="sr-only">
        正在加载商品
      </span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} aria-hidden className="min-w-0 space-y-3">
          <div className="shimmer aspect-[4/3]" />
          <div className="shimmer h-4 w-3/4" />
          <div className="shimmer h-5 w-1/3" />
          <div className="shimmer h-3 w-1/2" />
        </div>
      ))}
    </>
  );
}

type ModalProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  locked?: boolean;
};
// 原生对话框将焦点留在当前任务内，滚动仅发生在正文区域。
export function Modal({ title, onClose, children, footer, wide, locked }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (node.showModal) node.showModal();
    else node.setAttribute('open', '');
    return () => node.close?.();
  }, []);
  return (
    <dialog
      className={`um-dialog ${wide ? 'wide' : ''}`}
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !locked) onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2 className="um-subtitle" id={id}>
            {title}
          </h2>
          <button
            type="button"
            className="round-action"
            onClick={onClose}
            disabled={locked}
            aria-label="关闭弹窗"
          >
            <X size={18} />
          </button>
        </header>
        <div className="dialog-content">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}
