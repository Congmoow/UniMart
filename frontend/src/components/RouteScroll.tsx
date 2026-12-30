import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// 以浏览器的历史记录为单位保存位置，避免同一路径下的筛选结果相互覆盖。
export default function RouteScroll() {
  const { key, pathname, hash } = useLocation();
  const navigation = useNavigationType();
  const previous = useRef('');
  const positions = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    if (!('scrollRestoration' in window.history)) return;
    const mode = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = mode;
    };
  }, []);

  useLayoutEffect(() => {
    if (/jsdom/i.test(navigator.userAgent)) return;
    const history = positions.current;
    const saved = navigation === 'POP' ? history.get(key) : undefined;
    const samePage = pathname === previous.current;
    previous.current = pathname;
    const target = saved ?? (samePage ? window.scrollY : 0);
    const record = () => {
      history.set(key, window.scrollY);
    };
    if (!history.has(key) && history.size >= 60) {
      const first = history.keys().next().value;
      if (first !== undefined) history.delete(first);
    }

    // 列表在回退后可能先显示占位图。等到内容撑开后定位，用户主动滚动则立即让出控制。
    let observer: ResizeObserver | undefined;
    const stop = () => observer?.disconnect();
    const restore = () => {
      window.scrollTo({ top: target, behavior: 'instant' });
      if (window.scrollY >= target - 1) stop();
    };
    if (hash && saved === undefined) document.getElementById(hash.slice(1))?.scrollIntoView();
    else if (saved !== undefined || !samePage) {
      if (target > 0 && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(restore);
        observer.observe(document.body);
      }
      restore();
    }
    record();
    const timer = observer ? window.setTimeout(stop, 4000) : undefined;
    const manual = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    manual.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    window.addEventListener('scroll', record, { passive: true });
    return () => {
      stop();
      window.clearTimeout(timer);
      window.removeEventListener('scroll', record);
      manual.forEach((name) => window.removeEventListener(name, stop));
    };
  }, [key, pathname, hash, navigation]);
  return null;
}
