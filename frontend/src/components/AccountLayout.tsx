import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Home, Package, Heart, ReceiptText, MessageCircle, Pencil } from 'lucide-react';
import { useAuthSession } from '../lib/auth';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import { handleAvatarError } from '../lib/image-fallback';
import Navbar from './Navbar';
import Footer from './Footer';

type Area = '我的发布' | '我的订单' | '我的收藏' | '个人主页';
export default function AccountLayout({ area, children }: { area: Area; children: ReactNode }) {
  const { user } = useAuthSession();
  const profile = '/user/' + user?.id;
  const items = [
    { label: '个人主页', to: profile, icon: Home },
    { label: '我的发布', to: '/my-products', icon: Package },
    { label: '我的收藏', to: '/my-favorites', icon: Heart },
    { label: '我的订单', to: '/my-orders', icon: ReceiptText },
    { label: '消息', to: '/chat', icon: MessageCircle },
  ];
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-width page-main account-layout">
        <aside className="paper account-side">
          <Link to={profile} className="account-id">
            <img src={getDisplayAvatar(user, user?.id)} alt="" onError={handleAvatarError} />
            <strong>{getUserDisplayName(user)}</strong>
            <span>{user?.profile?.campus || '个人中心'}</span>
          </Link>
          <nav aria-label="个人中心">
            {items.map(({ label, to, icon: Icon }) => (
              <Link key={label} aria-current={label === area ? 'page' : undefined} to={to}>
                <Icon size={19} />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <Link className="account-edit" to={profile + '?edit=1'}>
            <Pencil size={17} />
            编辑资料
          </Link>
        </aside>
        <div className="min-w-0">{children}</div>
      </main>
      <Footer />
    </div>
  );
}

export function AccountHeading({
  title,
  summary,
  image,
  children,
}: {
  title: string;
  summary: string;
  image?: string;
  children?: ReactNode;
}) {
  return (
    <header className="account-heading">
      <div>
        <h1 className="um-title">{title}</h1>
        <p>{summary}</p>
      </div>
      {image && <img src={image} alt="" />}
      {children}
    </header>
  );
}
