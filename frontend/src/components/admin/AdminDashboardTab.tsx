import { useId } from 'react';
import { ReceiptText, ShoppingBag, UserCheck, UsersRound } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { adminApi } from '../../api';
import { getOrderStatusLabel } from '../../lib/order-status';
import { AdminBlock, colors, formatCurrency, useAdminQuery } from './shared';

const axis = {
  axisLine: false,
  tickLine: false,
  tick: { fill: '#5b6c85', fontSize: 12 },
  tickMargin: 8,
};
const orderColors: Record<string, string> = {
  PENDING: '#df873b',
  SHIPPED: '#2560d7',
  COMPLETED: '#24907c',
  CANCELLED: '#92a2b9',
};

export function AdminDashboardTab() {
  const gradient = useId().replace(/:/g, '');
  const stats = useAdminQuery(['statistics'], adminApi.getStatistics);
  const categories = useAdminQuery(['categories'], adminApi.getAllCategories);
  return (
    <>
      <AdminBlock title="平台概况" query={stats} action={<small>按 UTC 自然日统计</small>}>
        {(s) => {
          const points = s.salesTrend.map((v) => ({ ...v, day: v.date.slice(5) }));
          const volume = points.reduce((sum, v) => sum + v.amount, 0);
          const orders = s.orderStatusDistribution.map((v) => ({
            ...v,
            name: getOrderStatusLabel(v.status),
          }));
          const growth = s.userGrowthTrend.map((v) => ({
            ...v,
            period: v.month.slice(2).replace('-', '/'),
          }));
          const metrics = [
            {
              label: '注册用户',
              value: s.totalUsers,
              note: '今日新增 ' + s.todayUsers,
              icon: UsersRound,
            },
            {
              label: '已启用账号',
              value: s.activeUsers,
              note: '已停用 ' + Math.max(0, s.totalUsers - s.activeUsers),
              icon: UserCheck,
            },
            {
              label: '商品总数',
              value: s.totalProducts,
              note: '今日新增 ' + s.todayProducts,
              icon: ShoppingBag,
            },
            {
              label: '累计订单',
              value: s.totalOrders,
              note: '今日新增 ' + s.todayOrders,
              icon: ReceiptText,
            },
          ];
          return (
            <>
              <dl className="admin-metrics">
                {metrics.map((m) => (
                  <div key={m.label}>
                    <dt>
                      <m.icon size={18} />
                      {m.label}
                    </dt>
                    <dd>{m.value.toLocaleString('zh-CN')}</dd>
                    <dd>{m.note}</dd>
                  </div>
                ))}
              </dl>
              <div className="admin-graphs">
                <figure>
                  <figcaption>
                    近 7 天下单金额<strong>{formatCurrency(volume)}</strong>
                  </figcaption>
                  <p>按下单日期汇总，含进行中订单，已排除取消订单</p>
                  {points.length ? (
                    <div className="admin-plot">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={points}
                          margin={{ left: 0, right: 16, top: 12, bottom: 6 }}
                        >
                          <defs>
                            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={colors[0]} stopOpacity={0.2} />
                              <stop offset="100%" stopColor={colors[0]} stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="#e6ecf4" strokeDasharray="4 5" vertical={false} />
                          <XAxis {...axis} dataKey="day" minTickGap={18} />
                          <YAxis
                            {...axis}
                            width={50}
                            tickFormatter={(n) =>
                              new Intl.NumberFormat('zh-CN', { notation: 'compact' }).format(n)
                            }
                          />
                          <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                          <Area
                            type="monotone"
                            stroke={colors[0]}
                            dataKey="amount"
                            name="下单金额"
                            fill={`url(#${gradient})`}
                            strokeWidth={2.6}
                            dot={{ r: 3, strokeWidth: 2, fill: 'white' }}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p>这周暂无金额记录</p>
                  )}
                </figure>
                <figure>
                  <figcaption>订单状态</figcaption>
                  <p>全部订单，按当前状态统计</p>
                  {!s.totalOrders || !orders.length ? (
                    <p>暂无订单</p>
                  ) : (
                    <div className="admin-donut">
                      <div>
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={orders}
                              dataKey="count"
                              nameKey="name"
                              innerRadius="68%"
                              outerRadius="96%"
                              paddingAngle={2}
                              isAnimationActive={false}
                            >
                              {orders.map((o) => (
                                <Cell key={o.status} fill={orderColors[o.status] || colors[6]} />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <ul>
                        {orders.map((o) => (
                          <li key={o.status}>
                            <i style={{ background: orderColors[o.status] || colors[6] }} />
                            {o.name}
                            <strong>{o.count} 笔</strong>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </figure>
                <figure>
                  <figcaption>近 6 个月注册趋势</figcaption>
                  <p>每月新注册账号数量</p>
                  {growth.length ? (
                    <div className="admin-plot">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={growth} margin={{ left: 0, right: 5, top: 14, bottom: 6 }}>
                          <CartesianGrid stroke="#e6ecf4" strokeDasharray="4 5" vertical={false} />
                          <XAxis {...axis} dataKey="period" />
                          <YAxis {...axis} allowDecimals={false} width={45} />
                          <Tooltip cursor={{ fill: '#eff4fa' }} />
                          <Bar
                            dataKey="newUsers"
                            name="新注册"
                            radius={[6, 6, 0, 0]}
                            maxBarSize={34}
                            fill={colors[1]}
                            isAnimationActive={false}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p>暂无注册数据</p>
                  )}
                </figure>
                <figure>
                  <figcaption>月末累计用户</figcaption>
                  <p>本月显示截至当前的累计注册数</p>
                  <dl className="admin-bars">
                    {growth.map((v) => (
                      <div key={v.month}>
                        <dt>{v.month}</dt>
                        <dd>
                          <progress max={Math.max(1, s.totalUsers, v.users)} value={v.users} />
                          <strong>{v.users} 人</strong>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </figure>
              </div>
            </>
          );
        }}
      </AdminBlock>
      <AdminBlock
        title="商品分类分布"
        query={categories}
        empty={!categories.data?.length}
        emptyTitle="还没有商品分类"
      >
        {(data) => (
          <div className="admin-classes">
            {data.map((c, i) => (
              <div key={c.id}>
                <i style={{ background: colors[i % colors.length] }} />
                <span>{c.name}</span>
                <strong>{c.productCount} 件</strong>
              </div>
            ))}
          </div>
        )}
      </AdminBlock>
    </>
  );
}
