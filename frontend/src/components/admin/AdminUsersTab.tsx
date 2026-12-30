import { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import type { AdminUserListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { AdminBlock, AdminDialog, date, unwrap, useAdminPage, type AdminToast } from './shared';

function Telephone({ value }: { value: string | null }) {
  const [show, setShow] = useState(false);
  if (!value) return <>未填写</>;
  const Icon = show ? EyeOff : Eye;
  return (
    <div className="admin-phone">
      <span>
        {show ? value : value.length >= 8 ? value.slice(0, 3) + '••••' + value.slice(-4) : '••••'}
      </span>
      <button aria-label={show ? '隐藏手机号' : '查看手机号'} onClick={() => setShow(!show)}>
        <Icon size={16} />
      </button>
    </div>
  );
}

export function AdminUsersTab({
  toast,
  searchKeyword,
}: {
  toast: AdminToast;
  searchKeyword: string;
}) {
  const { query, pagination } = useAdminPage('users', searchKeyword, adminApi.getAllUsers);
  const [target, setTarget] = useState<AdminUserListItem | null>(null);
  const action = target?.enabled ? '停用' : '启用';
  return (
    <>
      <AdminBlock
        title={query.data ? `共 ${query.data.total} 位用户` : '用户列表'}
        query={query}
        empty={query.data?.total === 0}
        emptyTitle={searchKeyword ? '没找到匹配的用户' : '还没有注册用户'}
      >
        {(data) => (
          <>
            <table className="admin-table" aria-label="用户列表">
              <thead>
                <tr>
                  <th>学号</th>
                  <th>手机号</th>
                  <th>角色</th>
                  <th>账号状态</th>
                  <th>注册时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.studentId}</strong>
                      <small>用户 #{u.id}</small>
                    </td>
                    <td data-label="手机号">
                      <Telephone value={u.phone} />
                    </td>
                    <td data-label="角色">
                      {u.role === 'ADMIN' ? '管理员' : u.role === 'USER' ? '学生' : u.role}
                    </td>
                    <td data-label="账号状态">
                      <span className="admin-tag" data-status={u.enabled ? 'enabled' : 'disabled'}>
                        {u.enabled ? '正常' : '已停用'}
                      </span>
                    </td>
                    <td data-label="注册时间">{date(u.createdAt)}</td>
                    <td>
                      {u.role === 'ADMIN' ? (
                        <span className="admin-protected">
                          <ShieldCheck size={15} />
                          受保护
                        </span>
                      ) : (
                        <button
                          className={'action small ' + (u.enabled ? 'danger' : 'tonal')}
                          onClick={() => setTarget(u)}
                        >
                          {u.enabled ? '停用' : '启用'}账号
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pagination}
          </>
        )}
      </AdminBlock>
      {target && (
        <AdminDialog
          title={action + '账号'}
          submitLabel={'确认' + action}
          danger={target.enabled}
          onClose={() => setTarget(null)}
          onSubmit={async () => {
            const result = await unwrap(adminApi.toggleUserStatus(target.id));
            toast.success(result.enabled ? '账号已启用' : '账号已停用');
          }}
        >
          <p>
            学号 <strong>{target.studentId}</strong> · 用户 #{target.id}
          </p>
          <p>{target.enabled ? '停用后，该用户将无法登录。' : '启用后，该用户可以重新登录。'}</p>
        </AdminDialog>
      )}
    </>
  );
}
