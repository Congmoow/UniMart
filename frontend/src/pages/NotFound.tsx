import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowLeft, Home } from 'lucide-react';

const NotFound: React.FC = () => {
  return (
    <div className="min-h-screen bg-canvas editorial-grid flex items-center justify-center p-6">
      <div className="text-center max-w-md w-full bg-surface border border-line rounded-3xl p-10 shadow-card">
        <motion.div
          initial={{ scale: 0.92, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.4 }}
          className="mb-6"
        >
          <p className="text-xs font-semibold uppercase tracking-widest text-accent-600 mb-2">
            Error 404
          </p>
          <h1 className="text-7xl font-black tracking-tighter text-ink tabular-nums">404</h1>
          <p className="text-xl font-bold text-ink mt-2">页面走丢了</p>
        </motion.div>

        <motion.p
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.12 }}
          className="text-ink-secondary text-sm leading-relaxed mb-8"
        >
          你访问的页面似乎不存在或已被移除。如果是商品链接，它可能已经被手快的同学买走下架啦。
        </motion.p>

        <motion.div
          initial={{ y: 12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
          className="flex flex-col sm:flex-row gap-3 justify-center"
        >
          <Link
            to="/"
            className="px-6 py-2.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold transition-colors inline-flex items-center gap-2 justify-center"
          >
            <Home size={16} />
            返回首页
          </Link>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="px-6 py-2.5 bg-canvas hover:bg-sand text-ink rounded-full text-sm font-medium border border-line transition-colors inline-flex items-center gap-2 justify-center"
          >
            <ArrowLeft size={16} />
            返回上一页
          </button>
        </motion.div>
      </div>
    </div>
  );
};

export default NotFound;
