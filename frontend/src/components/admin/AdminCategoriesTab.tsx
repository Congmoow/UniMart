import { useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import type { AdminCategoryListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { categoryArt } from '../../lib/category-art';
import { AdminBlock, AdminDialog, unwrap, useAdminQuery, type AdminToast } from './shared';

export function AdminCategoriesTab({ toast }: { toast: AdminToast }) {
  const query = useAdminQuery(['categories'], adminApi.getAllCategories);
  const [name, setName] = useState('');
  const [target, setTarget] = useState<AdminCategoryListItem | null>(null);
  const [creating, open] = useState(false);
  const trimmed = name.trim();
  const duplicate = query.data?.some((c) => c.name === trimmed);
  return (
    <>
      <AdminBlock
        title={query.data ? `共 ${query.data.length} 个分类` : '商品分类'}
        query={query}
        empty={!query.data?.length}
        emptyTitle="还没有商品分类"
        action={
          <button
            className="action small primary"
            onClick={() => {
              setName('');
              open(true);
            }}
          >
            <Plus size={16} />
            新增分类
          </button>
        }
      >
        {(data) => (
          <ul className="admin-categories">
            {data.map((c) => (
              <li key={c.id}>
                {categoryArt.has(c.name) ? (
                  <img src={categoryArt.get(c.name)} alt="" />
                ) : (
                  <Tag aria-hidden size={28} />
                )}
                <div>
                  <strong>{c.name}</strong>
                  <small>
                    分类 #{c.id} · {c.productCount} 件商品
                  </small>
                </div>
                <button className="action small danger" onClick={() => setTarget(c)}>
                  删除
                </button>
              </li>
            ))}
          </ul>
        )}
      </AdminBlock>
      {creating && (
        <AdminDialog
          title="新增分类"
          submitLabel="创建分类"
          disabled={!trimmed || duplicate}
          onClose={() => open(false)}
          onSubmit={async () => {
            await unwrap(adminApi.createCategory(trimmed));
            toast.success('分类已创建');
          }}
        >
          <label>
            <span className="field-label">分类名称</span>
            <input
              className="um-input"
              placeholder="输入新的商品分类"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={duplicate}
              required
            />
          </label>
          {duplicate && <p role="alert">分类名称已存在，换一个名称试试。</p>}
        </AdminDialog>
      )}
      {target && (
        <AdminDialog
          title="删除分类"
          danger
          submitLabel="确认删除"
          onClose={() => setTarget(null)}
          onSubmit={async () => {
            await unwrap(adminApi.deleteCategory(target.id));
            toast.success('分类已删除');
          }}
        >
          <p>
            <strong>{target.name}</strong> · 分类 #{target.id}
          </p>
          <p>
            {target.productCount
              ? `该分类下的 ${target.productCount} 件商品将保留，原分类会被清空。`
              : '该分类下暂无商品。'}
            删除后无法撤销。
          </p>
        </AdminDialog>
      )}
    </>
  );
}
