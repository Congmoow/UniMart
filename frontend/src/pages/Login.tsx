import { useLocation, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import AuthForm from '../components/AuthForm';

export default function Login() {
  const location = useLocation();
  const navigate = useNavigate();
  const from = location.state?.from;
  const next = typeof from === 'string' && /^\/(?![\\/])/.test(from) ? from : '/';
  return (
    <main className="auth-page">
      <div>
        <Link to="/" className="backlink">
          <ArrowLeft size={16} />
          返回首页
        </Link>
        <AuthForm onSuccess={() => navigate(next, { replace: true })} />
      </div>
    </main>
  );
}
