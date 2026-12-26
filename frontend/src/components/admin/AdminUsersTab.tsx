import React, { useCallback, useEffect, useState } from 'react';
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
      <div className="bg-white border border-slate-200/90 rounded-xl p-10 text-center text-sm text-slate-400">
        正在加载用户数据...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">用户列表</h2>
          <span className="text-xs text-slate-500 tabular-nums">共 {total} 位用户</span>
        </div>

        {users.length === 0 ? (
          <div className="text-center py-14 text-slate-400 text-sm">暂无用户数据</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">ID</th>
                  <th className="px-5 py-3">学号</th>
                  <th className="px-5 py-3">手机号</th>
                  <th className="px-5 py-3">角色</th>
                  <th className="px-5 py-3">状态</th>
                  <th className="px-5 py-3">注册时间</th>
                  <th className="px-5 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {users.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs text-slate-400 tabular-nums">
                      #{user.id}
                    </td>
                    <td className="px-5 py-3 font-mono font-medium text-slate-900">
                      {user.studentId}
                    </td>
                    <td className="px-5 py-3 text-slate-600 tabular-nums">
                      {user.phone ?? <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium ${
                          user.role === 'ADMIN'
                            ? 'bg-accent-50 text-accent-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {user.role}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                          user.enabled ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            user.enabled ? 'bg-emerald-500' : 'bg-rose-500'
                          }`}
                        />
                        {user.enabled ? '正常' : '已禁用'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-500 tabular-nums">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleUserStatus(user.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          user.enabled
                            ? 'text-rose-600 hover:bg-rose-50'
                            : 'text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        {user.enabled ? '禁用' : '启用'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PaginationControls page={page} total={total} pageSize={pageSize} onPageChange={setPage} />
    </div>
  );
};
