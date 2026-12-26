import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Receipt, ShoppingCart, Activity, UsersRound } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AdminStatistics } from '@unimart/shared';
import { adminApi } from '../../api';
import {
  buildCategoryChartData,
  formatCurrency,
  getErrorMessage,
  getOrderStatusLabel,
  type AdminToast,
  type CategoryChartItem,
} from './shared';

type StatItem = {
  label: string;
  value: string;
  meta: string;
  highlight?: boolean;
  icon: typeof UsersRound;
};

export const AdminDashboardTab: React.FC<{ toast: AdminToast }> = ({ toast }) => {
  const [statistics, setStatistics] = useState<AdminStatistics | null>(null);
  const [categoryData, setCategoryData] = useState<CategoryChartItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);

    const [statisticsResult, categoriesResult] = await Promise.allSettled([
      adminApi.getStatistics(),
      adminApi.getAllCategories(),
    ]);

    if (statisticsResult.status === 'fulfilled' && statisticsResult.value.success) {
      setStatistics(statisticsResult.value.data);
    } else if (statisticsResult.status === 'rejected') {
      toast.error(getErrorMessage(statisticsResult.reason, '加载统计数据失败'));
    }

    if (categoriesResult.status === 'fulfilled' && categoriesResult.value.success) {
      setCategoryData(buildCategoryChartData(categoriesResult.value.data));
    } else if (categoriesResult.status === 'rejected') {
      toast.error(getErrorMessage(categoriesResult.reason, '加载分类数据失败'));
    }

    setLoading(false);
  }, [toast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const stats = useMemo<StatItem[]>(() => {
    if (!statistics) {
      return [];
    }

    const activeRate =
      statistics.totalUsers > 0
        ? Math.round((statistics.activeUsers / statistics.totalUsers) * 100)
        : 0;

    return [
      {
        label: '总用户数',
        value: statistics.totalUsers.toLocaleString('zh-CN'),
        meta: `今日新增 +${statistics.todayUsers}`,
        highlight: statistics.todayUsers > 0,
        icon: UsersRound,
      },
      {
        label: '在售与历史商品',
        value: statistics.totalProducts.toLocaleString('zh-CN'),
        meta: `今日上架 +${statistics.todayProducts}`,
        highlight: statistics.todayProducts > 0,
        icon: ShoppingCart,
      },
      {
        label: '累计订单数',
        value: statistics.totalOrders.toLocaleString('zh-CN'),
        meta: `今日成交 +${statistics.todayOrders}`,
        highlight: statistics.todayOrders > 0,
        icon: Receipt,
      },
      {
        label: '活跃用户',
        value: statistics.activeUsers.toLocaleString('zh-CN'),
        meta: `占总用户 ${activeRate}%`,
        highlight: activeRate >= 50,
        icon: Activity,
      },
    ];
  }, [statistics]);

  const orderStatusData = useMemo(
    () =>
      (statistics?.orderStatusDistribution ?? []).map((item) => ({
        status: getOrderStatusLabel(item.status),
        count: item.count,
      })),
    [statistics],
  );

  const totalCategoryProducts = useMemo(
    () => categoryData.reduce((sum, item) => sum + item.value, 0),
    [categoryData],
  );

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-28 bg-white border border-slate-200/80 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-72 bg-white border border-slate-200/80 rounded-xl animate-pulse" />
          <div className="h-72 bg-white border border-slate-200/80 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Compact Unified Metric Strip */}
      <div className="bg-white border border-slate-200/90 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 overflow-hidden">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="p-5 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium">{stat.label}</span>
                <Icon size={15} className="text-slate-400" strokeWidth={1.8} />
              </div>
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <span className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 tabular-nums leading-none">
                  {stat.value}
                </span>
                <span
                  className={`text-xs tabular-nums ${
                    stat.highlight ? 'text-emerald-600 font-medium' : 'text-slate-400'
                  }`}
                >
                  {stat.meta}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 2x2 Clean Analytical Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl p-5 border border-slate-200/90">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">用户增长趋势</h3>
            <span className="text-xs text-slate-400">按月累计</span>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={statistics?.userGrowthTrend ?? []}>
              <defs>
                <linearGradient id="adminUsersGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity={0.14} />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#F1F5F9" />
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
                width={32}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0F172A',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#FFFFFF',
                }}
              />
              <Area
                type="monotone"
                dataKey="users"
                stroke="#2563EB"
                strokeWidth={2}
                fill="url(#adminUsersGradient)"
                name="累计用户"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl p-5 border border-slate-200/90">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">商品分类分布</h3>
            <span className="text-xs text-slate-400 tabular-nums">
              共 {totalCategoryProducts} 件
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-5">
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    data={categoryData}
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={82}
                    paddingAngle={2}
                    dataKey="value"
                    stroke="none"
                  >
                    {categoryData.map((item, index) => (
                      <Cell key={`${item.name}-${index}`} fill={item.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#FFFFFF',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="sm:col-span-7 space-y-2.5">
              {categoryData.map((item) => {
                const ratio =
                  totalCategoryProducts > 0
                    ? Math.round((item.value / totalCategoryProducts) * 100)
                    : 0;
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-slate-700 truncate">{item.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="font-semibold text-slate-900">{item.value}</span>
                        <span className="text-slate-400 w-8 text-right">{ratio}%</span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${ratio}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl p-5 border border-slate-200/90">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">订单状态分布</h3>
            <span className="text-xs text-slate-400">笔数统计</span>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={orderStatusData} barSize={32}>
              <CartesianGrid vertical={false} stroke="#F1F5F9" />
              <XAxis
                dataKey="status"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
                width={32}
              />
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                contentStyle={{
                  backgroundColor: '#0F172A',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#FFFFFF',
                }}
              />
              <Bar dataKey="count" fill="#2563EB" radius={[6, 6, 0, 0]} name="订单数" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-xl p-5 border border-slate-200/90">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900">每日交易额趋势</h3>
            <span className="text-xs text-slate-400">单位：元 (CNY)</span>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <LineChart data={statistics?.salesTrend ?? []}>
              <CartesianGrid vertical={false} stroke="#F1F5F9" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#94A3B8', fontSize: 12 }}
                width={40}
              />
              <Tooltip
                formatter={(value) => formatCurrency(Number(value ?? 0))}
                contentStyle={{
                  backgroundColor: '#0F172A',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#FFFFFF',
                }}
              />
              <Line
                type="monotone"
                dataKey="amount"
                stroke="#0EA5E9"
                strokeWidth={2}
                dot={{ fill: '#0EA5E9', r: 3 }}
                activeDot={{ r: 5 }}
                name="交易额"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
