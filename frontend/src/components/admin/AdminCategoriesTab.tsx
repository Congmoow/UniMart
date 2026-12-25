import React, { useCallback, useEffect, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { motion } from 'framer-motion';
import type { AdminCategoryListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  CATEGORY_ICONS,
  ConfirmDialog,
  getErrorMessage,
  ModalShell,
  type AdminToast,
} from './shared';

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
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-slate-900">分类管理</h2>
        <button
          onClick={() => setShowAddModal(true)}
          className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium"
        >
          + 添加分类
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {categories.map((category) => (
          <motion.div
            key={category.id}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm hover:shadow-md transition-shadow"
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="text-4xl">{CATEGORY_ICONS[category.name] ?? '📦'}</div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{category.name}</h3>
                  <p className="text-sm text-slate-500">{category.productCount} 件商品</p>
                </div>
              </div>
              <button type="button" className="p-2 hover:bg-slate-100 rounded-lg transition-colors">
                <MoreVertical size={18} className="text-slate-400" />
              </button>
            </div>
            <button
              onClick={() => setShowDeleteConfirm(category.id)}
              className="w-full px-4 py-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg transition-colors text-sm font-medium"
            >
              删除
            </button>
          </motion.div>
        ))}
      </div>

      {showAddModal && (
        <ModalShell onClose={() => setShowAddModal(false)}>
          <h3 className="text-xl font-bold text-slate-900 mb-4">添加新分类</h3>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">分类名称</label>
              <input
                type="text"
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                placeholder="例如：数码产品"
                className="w-full px-4 py-2 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowAddModal(false)}
                className="flex-1 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors font-medium"
              >
                取消
              </button>
              <button
                onClick={() => void addCategory()}
                className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors font-medium"
              >
                添加
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showDeleteConfirm !== null && (
        <ConfirmDialog
          title="确认删除"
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
