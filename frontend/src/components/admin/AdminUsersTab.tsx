import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle } from 'lucide-react';
import type { AdminUserListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { formatDate, getErrorMessage, PaginationControls, type AdminToast } from './shared';

export const AdminUsersTab: React.FC<{ searchKeyword: string; toast: AdminToast }> = ({
  searchKeyword,
  toast,
}) => {
  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const pageSize = 20;

  const loadUsers = useCallback(async () => {
    try {
      setLoading(true);
      const response = await adminApi.getAllUsers({
        page,
        pageSize,
        keyword: searchKeyword || undefined,
      });

      if (response.success) {
        setUsers(response.data.users);
        setTotal(response.data.total);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '加载用户列表失败'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, searchKeyword, toast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const toggleUserStatus = async (userId: number) => {
    try {
      const response = await adminApi.toggleUserStatus(userId);
      if (!response.success) {
        toast.error('更新用户状态失败');
        return;
      }

      setUsers((current) =>
        current.map((user) =>
          user.id === userId ? { ...user, enabled: response.data.enabled } : user,
        ),
      );
      toast.success('用户状态已更新');
    } catch (error) {
      toast.error(getErrorMessage(error, '更新用户状态失败'));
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
        <h2 className="text-2xl font-bold text-slate-900">用户管理</h2>
        <span className="text-sm text-slate-500">共 {total} 位用户</span>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {users.length === 0 ? (
          <div className="text-center py-12 text-slate-400">暂无用户数据</div>
        ) : (
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  用户 ID
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">学号</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">手机号</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">角色</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">状态</th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">
                  注册时间
                </th>
                <th className="px-6 py-4 text-left text-sm font-semibold text-slate-900">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((user) => (
                <tr key={user.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-4 text-sm text-slate-900">#{user.id}</td>
                  <td className="px-6 py-4 text-sm text-slate-900 font-medium">{user.studentId}</td>
                  <td className="px-6 py-4 text-sm text-slate-600">{user.phone ?? '未填写'}</td>
                  <td className="px-6 py-4 text-sm text-slate-600">{user.role}</td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex px-3 py-1 rounded-full text-xs font-medium ${
                        user.enabled ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {user.enabled ? '正常' : '已禁用'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-slate-500">{formatDate(user.createdAt)}</td>
                  <td className="px-6 py-4">
                    <button
                      onClick={() => void toggleUserStatus(user.id)}
                      className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                        user.enabled
                          ? 'bg-red-50 hover:bg-red-100 text-red-600'
                          : 'bg-green-50 hover:bg-green-100 text-green-600'
                      }`}
                    >
                      {user.enabled ? <Ban size={16} /> : <CheckCircle size={16} />}
                      {user.enabled ? '禁用' : '启用'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />
    </div>
  );
};
