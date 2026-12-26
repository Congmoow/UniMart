import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import LazyLottie from './LazyLottie';
import shoppingCartAnimation from '../assets/shopping-cart.json';
import mobileEarnAnimation from '../assets/men-using-mobile-and-earn-money.json';

// 首页顶部 Hero 区域：聚焦主标题 + 单一探索 CTA + 左右 Lottie 动画
const Hero: React.FC = () => {
  return (
    <section className="relative pt-28 pb-16 lg:pt-32 lg:pb-20 overflow-hidden editorial-grid border-b border-line">
      {/* 清透蓝天光晕背景 */}
      <div className="absolute inset-0 -z-10 pointer-events-none overflow-hidden">
        <div className="absolute -top-28 left-1/2 -translate-x-1/2 w-[920px] h-[520px] rounded-full bg-accent-200/45 blur-3xl" />
        <div className="absolute top-12 right-0 w-[460px] h-[460px] rounded-full bg-campus-100/70 blur-3xl translate-x-1/4" />
        <div className="absolute bottom-0 left-0 w-[420px] h-[420px] rounded-full bg-accent-100/50 blur-3xl -translate-x-1/4" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative lg:min-h-[340px] flex items-center justify-center">
        {/* 左侧购物车 Lottie 动画（外层普通 div 负责垂直居中，1024px 起即可展示） */}
        <div className="absolute left-2 xl:left-4 top-1/2 -translate-y-1/2 hidden lg:block pointer-events-none">
          <motion.div
            initial={{ opacity: 0.9, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45 }}
            className="w-[165px] h-[165px] xl:w-[210px] xl:h-[210px]"
          >
            <LazyLottie
              animationData={shoppingCartAnimation}
              loop={true}
              className="w-full h-full drop-shadow-md"
            />
          </motion.div>
        </div>

        {/* 右侧校园交易 Lottie 动画（外层普通 div 负责垂直居中，1024px 起完整展示） */}
        <div className="absolute right-0 xl:right-2 top-1/2 -translate-y-1/2 hidden lg:block pointer-events-none">
          <motion.div
            initial={{ opacity: 0.9, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45 }}
            className="w-[235px] h-[235px] xl:w-[325px] xl:h-[325px]"
          >
            <LazyLottie
              animationData={mobileEarnAnimation}
              loop={true}
              className="w-full h-full drop-shadow-md"
            />
          </motion.div>
        </div>

        {/* 居中品牌主内容 */}
        <div className="text-center max-w-lg xl:max-w-2xl mx-auto relative z-10 space-y-6">
          <motion.h1
            initial={{ opacity: 0.9, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="text-4xl sm:text-5xl xl:text-[58px] font-extrabold tracking-tight text-ink leading-[1.12]"
          >
            让闲置好物
            <span className="block mt-2 text-transparent bg-clip-text bg-gradient-to-r from-accent-600 via-accent-500 to-campus-500">
              在校园里流动起来
            </span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0.9, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="text-base sm:text-lg text-ink-secondary max-w-md xl:max-w-xl mx-auto leading-relaxed"
          >
            连接全校师生，打造安全、便捷的二手交易社区。书籍教材、数码装备、宿舍好物，当面验货一站式搞定。
          </motion.p>

          <motion.div
            initial={{ opacity: 0.9, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="pt-2"
          >
            <Link
              to="/market"
              className="inline-flex items-center gap-2 px-8 py-3.5 bg-gradient-to-r from-accent-600 to-accent-500 hover:from-accent-700 hover:to-accent-600 text-white rounded-full text-sm font-semibold shadow-lg shadow-accent-500/25 transition-all active:scale-[0.98] group"
            >
              立即开始探索
              <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default Hero;
