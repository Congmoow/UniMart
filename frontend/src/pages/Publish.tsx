import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { PageHeading } from '../components/Surface';
import ListingEditor from '../components/ListingEditor';
import { productApi } from '../api';
import { useAuthSession } from '../lib/auth';
import { queryKeys } from '../lib/queryClient';

export default function Publish() {
  const { user } = useAuthSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const categories = useQuery({
    queryKey: queryKeys.products.categories(),
    queryFn: async () => {
      const res = await productApi.getCategories();
      if (!res.success) throw Error('无法加载分类');
      return res.data ?? [];
    },
  });
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-main page-width narrow">
        <PageHeading title="发布闲置" subtitle="完善商品信息。未提交的内容暂存在当前标签页。" />
        {user && (
          <ListingEditor
            key={user.id}
            draftKey={'um:publish:' + user.id}
            categories={categories.data ?? []}
            preset={params.get('title') || ''}
            onSave={async (payload) => {
              const r = await productApi.create(payload);
              if (!r.success || !r.data?.id) throw Error(r.message || '发布失败，请稍后重试');
              void client.invalidateQueries({ queryKey: queryKeys.products.all });
              navigate('/product/' + r.data.id, { replace: true });
            }}
          />
        )}
      </main>
      <Footer />
    </div>
  );
}
