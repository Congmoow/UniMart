import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import campusExchange from '../assets/campus-exchange.webp';

// 首页首屏聚焦校园交易场景，图片与文字共享同一容器，避免首屏信息过度分散。
const Hero: React.FC = () => {
  return (
    <section className="relative overflow-hidden bg-canvas pt-20 pb-5 sm:pt-24 lg:pt-[92px] lg:pb-6">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative isolate min-h-[400px] overflow-hidden rounded-3xl border border-accent-100 bg-[#edf7ff] shadow-[0_24px_70px_-42px_rgba(37,99,235,0.42)] sm:min-h-[440px] lg:min-h-[320px]">
          <div className="hero-art absolute right-0 top-0 h-[165px] w-full sm:h-[195px] lg:inset-y-0 lg:h-full lg:w-[62%]">
            <img
              src={campusExchange}
              alt="校园同学交换二手教材的插画"
              className="h-full w-full object-cover object-[64%_18%] lg:object-[58%_18%]"
              fetchPriority="high"
            />
          </div>

          <div className="relative z-10 flex min-h-[400px] flex-col justify-end p-6 pt-[165px] sm:min-h-[440px] sm:p-10 sm:pt-[195px] lg:min-h-[320px] lg:max-w-[56%] lg:justify-center lg:px-10 lg:py-7 xl:px-12">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="max-w-xl"
            >
              <div className="um-eyebrow mb-3">校园二手集市</div>
              <h1 className="max-w-none text-[clamp(26px,8.2vw,32px)] font-extrabold leading-[1.08] tracking-[-0.045em] text-ink sm:text-4xl lg:text-[50px] lg:leading-[1.17]">
                闲置好物，
                <span className="block text-accent-600">在校园里流动起来</span>
              </h1>
              <p className="mt-3 max-w-[35rem] text-sm leading-6 text-ink-secondary sm:text-base">
                课本、数码、宿舍好物，约好在校园里当面交接。
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  to="/market"
                  className="um-btn-accent h-11 rounded-xl px-5 text-sm shadow-[0_10px_24px_-14px_rgba(37,99,235,0.8)]"
                >
                  逛逛集市
                  <ArrowRight size={16} />
                </Link>
                <Link to="/publish" className="um-btn-secondary h-11 rounded-xl px-5 text-sm">
                  发布闲置
                </Link>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default Hero;
