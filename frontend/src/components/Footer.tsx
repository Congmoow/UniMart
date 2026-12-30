import { Link, useInRouterContext } from 'react-router-dom';
import { ArrowUp, ShieldCheck } from 'lucide-react';
import BrandLogo from './BrandLogo';

const groups = [
  {
    heading: '逛校园',
    links: [
      ['逛逛集市', '/market'],
      ['书籍教材', '/market?category=书籍教材'],
      ['数码产品', '/market?category=数码产品'],
      ['发布闲置', '/publish'],
    ],
  },
  {
    heading: '我的交易',
    links: [
      ['我的发布', '/my-products'],
      ['我的收藏', '/my-favorites'],
      ['我的订单', '/my-orders'],
      ['消息中心', '/chat'],
    ],
  },
];

export default function Footer() {
  const router = useInRouterContext();
  return (
    <footer className="site-footer">
      <div className="page-width">
        <div className="footer-grid">
          <div>
            <a href="/" className="wordmark">
              <BrandLogo size={33} />
              <span>
                Uni<b>Mart</b>
              </span>
            </a>
            <p className="mt-3">在下沙和南浔，给闲置物品找个新主人。</p>
          </div>
          {groups.map((section) => (
            <div key={section.heading}>
              <h3>{section.heading}</h3>
              <ul>
                {section.links.map(([label, to]) => (
                  <li key={to}>
                    {router ? <Link to={to}>{label}</Link> : <a href={to}>{label}</a>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h3 className="flex items-center gap-2">
              <ShieldCheck size={19} className="text-accent-600" />
              校园交易公约
            </h3>
            <p>约在图书馆、食堂等公共区域见面。验货后再付款，有疑问可在订单详情提交反馈。</p>
          </div>
        </div>
        <div className="footer-note">
          <span>© {new Date().getFullYear()} UniMart · 校园二手集市</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 p-1 hover:text-accent-600"
            onClick={() => window.scrollTo(0, 0)}
          >
            返回顶部
            <ArrowUp size={14} />
          </button>
        </div>
      </div>
    </footer>
  );
}
