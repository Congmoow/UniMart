import React from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { ArrowUpRight, ShieldCheck, MapPin, Sparkles } from 'lucide-react';
import BrandLogo from './BrandLogo';

interface SafeLinkProps {
  to: string;
  className?: string;
  children: React.ReactNode;
}

const SafeLink: React.FC<SafeLinkProps> = ({ to, className, children }) => {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={to} className={className}>
      {children}
    </a>
  );
};

const Footer: React.FC = () => {
  return (
    <footer className="bg-surface border-t border-line mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 pb-10 border-b border-line">
          <div className="md:col-span-5 space-y-4">
            <SafeLink to="/" className="inline-flex items-center gap-2.5 group">
              <div className="rounded-xl shadow-sm shadow-accent-500/20 group-hover:scale-[1.03] transition-transform">
                <BrandLogo size={36} />
              </div>
              <div className="flex flex-col">
                <span className="text-lg font-bold tracking-tight text-ink leading-none">
                  Uni<span className="text-accent-500">Mart</span>
                </span>
                <span className="text-[11px] text-ink-muted tracking-wide mt-0.5">
                  校园闲置潮集 · Campus Curated Market
                </span>
              </div>
            </SafeLink>
            <p className="text-sm text-ink-secondary leading-relaxed max-w-sm">
              面向本校师生的温暖极简闲置流转社区。让书籍教材、数码装备与生活好物，在可信的校园里体面交接。
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary bg-canvas border border-line px-3 py-1 rounded-full">
                <ShieldCheck size={13} className="text-emerald-600" />
                校园实名认证
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary bg-canvas border border-line px-3 py-1 rounded-full">
                <MapPin size={13} className="text-accent-500" />
                校内当面自提
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary bg-canvas border border-line px-3 py-1 rounded-full">
                <Sparkles size={13} className="text-campus-500" />
                零手续费流转
              </span>
            </div>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">探索</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <SafeLink
                  to="/market"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  逛逛集市
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/publish"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  发布闲置
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/search?q=教材"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  精选教材
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/search?q=数码"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  数码好物
                </SafeLink>
              </li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">我的</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <SafeLink
                  to="/my-products"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  我的发布
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/my-orders"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  我的订单
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/my-favorites"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  我的收藏
                </SafeLink>
              </li>
              <li>
                <SafeLink
                  to="/chat"
                  className="text-ink-secondary hover:text-ink transition-colors"
                >
                  消息沟通
                </SafeLink>
              </li>
            </ul>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              校园交易公约
            </h4>
            <div className="p-4 rounded-2xl bg-canvas border border-line space-y-2">
              <p className="text-xs text-ink-secondary leading-relaxed">
                建议优先选择教学楼、图书馆或食堂等公共区域当面验货交接，保障双方权益。
              </p>
              <SafeLink
                to="/publish"
                className="inline-flex items-center gap-1 text-xs font-semibold text-accent-600 hover:text-accent-700"
              >
                让闲置重新发光
                <ArrowUpRight size={13} />
              </SafeLink>
            </div>
          </div>
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <p>© {new Date().getFullYear()} UniMart 校园二手潮集 · 为每一次校园流转保驾护航</p>
          <p>下沙校区 · 南浔校区</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
