import React, { Suspense, lazy, memo, useEffect, useRef, useState } from 'react';
import type { LottieRefCurrentProps } from 'lottie-react';

const Lottie = lazy(() => import('lottie-react'));

interface LazyLottieProps {
  animationData: unknown;
  loop?: boolean;
  autoplay?: boolean;
  style?: React.CSSProperties;
  className?: string;
  [key: string]: unknown;
}

/**
 * 性能优化的 Lottie 动画组件
 * - 使用 memo 避免不必要的重渲染
 * - 默认允许首屏立即播放，配合 IntersectionObserver 在离开视口时暂停、回到视口时恢复
 */
const LazyLottie: React.FC<LazyLottieProps> = memo(
  ({ animationData, loop = true, autoplay = true, style, className, ...props }) => {
    const [isVisible, setIsVisible] = useState(true);
    const containerRef = useRef<HTMLDivElement>(null);
    const lottieRef = useRef<LottieRefCurrentProps>(null);

    useEffect(() => {
      if (typeof IntersectionObserver === 'undefined' || !containerRef.current) {
        return;
      }

      const observer = new IntersectionObserver(
        ([entry]) => {
          setIsVisible(entry.isIntersecting);
        },
        { rootMargin: '80px', threshold: 0.01 },
      );

      observer.observe(containerRef.current);
      return () => observer.disconnect();
    }, []);

    useEffect(() => {
      if (!lottieRef.current) return;
      if (isVisible && autoplay) {
        lottieRef.current.play();
      } else {
        lottieRef.current.pause();
      }
    }, [isVisible, autoplay]);

    return (
      <div ref={containerRef} className={className} style={style}>
        <Suspense fallback={null}>
          <Lottie
            lottieRef={lottieRef}
            animationData={animationData}
            loop={loop}
            autoplay={autoplay}
            className="w-full h-full"
            rendererSettings={{
              preserveAspectRatio: 'xMidYMid meet',
              progressiveLoad: true,
              hideOnTransparent: true,
            }}
            {...props}
          />
        </Suspense>
      </div>
    );
  },
);

LazyLottie.displayName = 'LazyLottie';

export default LazyLottie;
