import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Store } from 'lucide-react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import plane from '../assets/campus/publish.webp';
export default function NotFound() {
  const navigate = useNavigate();
  return (
    <div className="um-shell">
      <Navbar />
      <main className="recovery page-width">
        <img className="campus-flight" src={plane} alt="" />
        <div>
          <span className="text-accent-600 font-bold text-2xl">404</span>
          <h1 className="um-title">没有找到这个页面</h1>
          <p>链接可能有误，或页面已被移除。</p>
          <div className="flex flex-wrap gap-3 mt-6">
            <Link to="/market" className="action primary">
              <Store size={17} />
              逛逛集市
            </Link>
            <Link to="/" className="action">
              返回首页
            </Link>
            {window.history.state?.idx > 0 && (
              <button className="text-action" onClick={() => navigate(-1)}>
                <ArrowLeft size={16} />
                返回上一页
              </button>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
