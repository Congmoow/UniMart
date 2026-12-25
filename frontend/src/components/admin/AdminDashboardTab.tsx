import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Receipt, ShoppingCart, Sparkles, UsersRound } from 'lucide-react';
import { motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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
  CARD_COLORS,
  formatCurrency,
  getErrorMessage,
  getOrderStatusLabel,
  type AdminToast,
  type CategoryChartItem,
  type ColorTone,
} from './shared';

type StatCard = {
  label: string;
  value: string;
  change: string;
  icon: typeof UsersRound;
  color: ColorTone;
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

  const stats = useMemo<StatCard[]>(() => {
    if (!statistics) {
      return [];
    }

    return [
      {
        label: '总用户数',
        value: statistics.totalUsers.toLocaleString('zh-CN'),
        change: statistics.todayUsers > 0 ? `+${statistics.todayUsers}` : '+0',
        icon: UsersRound,
        color: 'blue',
      },
      {
        label: '商品总数',
        value: statistics.totalProducts.toLocaleString('zh-CN'),
        change: statistics.todayProducts > 0 ? `+${statistics.todayProducts}` : '+0',
        icon: ShoppingCart,
        color: 'green',
      },
      {
        label: '总订单数',
        value: statistics.totalOrders.toLocaleString('zh-CN'),
        change: statistics.todayOrders > 0 ? `+${statistics.todayOrders}` : '+0',
        icon: Receipt,
        color: 'purple',
      },
      {
        label: '活跃用户',
        value: statistics.activeUsers.toLocaleString('zh-CN'),
        change:
          statistics.totalUsers > 0
            ? `${Math.round((statistics.activeUsers / statistics.totalUsers) * 100)}%`
            : '0%',
        icon: Sparkles,
        color: 'orange',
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

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-slate-500">加载中...</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-slate-900">数据概览</h2>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map((stat, index) => {
          const Icon = stat.icon;
          const colors = CARD_COLORS[stat.color];

          return (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08 }}
              className="group relative bg-white rounded-2xl p-6 border border-slate-100 shadow-sm hover:shadow-lg transition-all duration-300 overflow-hidden"
            >
              <div
                className={`absolute top-0 right-0 w-32 h-32 ${colors.light} rounded-full -mr-16 -mt-16 opacity-50 group-hover:scale-110 transition-transform duration-300`}
              />

              <div className="relative">
                <div className="flex items-start justify-between mb-4">
                  <div
                    className={`w-14 h-14 rounded-xl ${colors.bg} flex items-center justify-center shadow-lg transform group-hover:scale-110 transition-transform duration-300`}
                  >
                    <Icon className="w-7 h-7 text-white" />
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold ${colors.badge}`}>
                    {stat.change}
                  </span>
                </div>

                <div className="space-y-1">
                  <p className="text-sm font-medium text-slate-500">{stat.label}</p>
                  <p className="text-3xl font-bold text-slate-900 tracking-tight">{stat.value}</p>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900 mb-4">用户增长趋势</h3>
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={statistics?.userGrowthTrend ?? []}>
              <defs>
                <linearGradient id="adminUsersGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="month" stroke="#64748b" />
              <YAxis stroke="#64748b" />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="users"
                stroke="#3b82f6"
                strokeWidth={2}
                fill="url(#adminUsersGradient)"
                name="累计用户"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900 mb-4">商品分类分布</h3>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={categoryData}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={90}
                paddingAngle={3}
                dataKey="value"
                label={({ percent }) => `${((percent ?? 0) * 100).toFixed(0)}%`}
                labelLine={false}
              >
                {categoryData.map((item, index) => (
                  <Cell key={`${item.name}-${index}`} fill={item.color} />
                ))}
              </Pie>
              <Tooltip />
              <Legend verticalAlign="bottom" height={36} iconType="circle" />
            </PieChart>
          </ResponsiveContainer>

          <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
            {categoryData.map((item) => (
              <div key={item.name} className="flex items-center gap-2 text-slate-600">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span>{item.name}</span>
                <span className="text-slate-400">{item.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900 mb-4">订单状态分布</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={orderStatusData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="status" stroke="#64748b" />
              <YAxis stroke="#64748b" />
              <Tooltip />
              <Bar dataKey="count" fill="#8b5cf6" radius={[8, 8, 0, 0]} name="订单数" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-slate-100 shadow-sm">
          <h3 className="text-lg font-bold text-slate-900 mb-4">每日交易额趋势</h3>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={statistics?.salesTrend ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="date" stroke="#64748b" />
              <YAxis stroke="#64748b" />
              <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
              <Line
                type="monotone"
                dataKey="amount"
                stroke="#10b981"
                strokeWidth={3}
                dot={{ fill: '#10b981', r: 5 }}
                activeDot={{ r: 7 }}
                name="交易额"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
