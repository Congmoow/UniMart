import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Tag } from 'lucide-react';
import type { AdminCategoryListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { ConfirmDialog, getErrorMessage, ModalShell, type AdminToast } from './shared';

export const AdminCategoriesTab: React.FC<{ toast: AdminToast }> = ({ toast }) => {
  const [categories, setCategories] = useState<AdminCategoryListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<number | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');

  const loadCategories = useCallback(async () => {
    try {
      setLoading(true);
      const response = await adminApi.getAllCategories();
      if (response.success) {
        setCategories(response.data);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载分类列表失败'));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const maxProductCount = useMemo(
    () => Math.max(1, ...categories.map((c) => c.productCount)),
    [categories],
  );

  const addCategory = async () => {
    const trimmedName = newCategoryName.trim();
    if (!trimmedName) {
      toast.warning('请输入分类名称');
      return;
    }

    try {
      const response = await adminApi.createCategory(trimmedName);
      if (!response.success) {
        toast.error('创建分类失败');
        return;
      }

      toast.success('分类创建成功');
      setNewCategoryName('');
      setShowAddModal(false);
      await loadCategories();
    } catch (error) {
      toast.error(getErrorMessage(error, '创建分类失败'));
    }
  };

  const deleteCategory = async (categoryId: number) => {
    try {
      const response = await adminApi.deleteCategory(categoryId);
      if (!response.success) {
        toast.error('删除分类失败');
        return;
      }

      toast.success('分类已删除');
      setShowDeleteConfirm(null);
      await loadCategories();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除分类失败'));
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-xl p-10 text-center text-sm text-slate-400">
        正在加载分类数据...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-slate-900">分类列表</h2>
            <span className="text-xs text-slate-400 tabular-nums">共 {categories.length} 个</span>
          </div>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-medium transition-colors"
          >
            <Plus size={14} />
            添加分类
          </button>
        </div>

        {categories.length === 0 ? (
          <div className="text-center py-14 text-slate-400 text-sm">暂无分类数据</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3 w-20">ID</th>
                  <th className="px-5 py-3">分类名称</th>
                  <th className="px-5 py-3">在售/历史商品占比</th>
                  <th className="px-5 py-3 w-28 text-right">商品数</th>
                  <th className="px-5 py-3 w-28 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {categories.map((category) => {
                  const barWidth = Math.round((category.productCount / maxProductCount) * 100);
                  return (
                    <tr key={category.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3 font-mono text-xs text-slate-400 tabular-nums">
                        #{category.id}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <Tag size={14} className="text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-900">{category.name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="w-full max-w-[220px] h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-accent-500 rounded-full"
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right font-medium text-slate-700 tabular-nums">
                        {category.productCount} 件
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(category.id)}
                          className="px-2.5 py-1 rounded-md text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddModal && (
        <ModalShell onClose={() => setShowAddModal(false)}>
          <h3 className="text-base font-semibold text-slate-900 mb-4">添加新分类</h3>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">分类名称</label>
              <input
                type="text"
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                placeholder="例如：数码产品"
                className="w-full h-10 px-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-accent-500 focus:ring-2 focus:ring-accent-500/15"
              />
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-sm transition-colors font-medium"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void addCategory()}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm transition-colors font-medium"
              >
                添加
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showDeleteConfirm !== null && (
        <ConfirmDialog
          title="确认删除分类"
          description="确定要删除这个分类吗？该操作无法撤销。"
          confirmText="删除"
          confirmTone="danger"
          onCancel={() => setShowDeleteConfirm(null)}
          onConfirm={() => void deleteCategory(showDeleteConfirm)}
        />
      )}
    </div>
  );
};
