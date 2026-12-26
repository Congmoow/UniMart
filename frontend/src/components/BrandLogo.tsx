import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  variant?: 'solid' | 'glass';
  className?: string;
}

// UniMart 定制品牌徽标：几何 U 字流转曲线 + 星芒点缀
const BrandLogo: React.FC<BrandLogoProps> = ({ size = 36, variant = 'solid', className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const bgGradId = `um-bg-${uid}`;
  const sheenGradId = `um-sheen-${uid}`;
  const sparkGradId = `um-spark-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={bgGradId} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="52%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <radialGradient
          id={sheenGradId}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(11 7) rotate(45) scale(26)"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient
          id={sparkGradId}
          x1="24"
          y1="8"
          x2="32"
          y2="16"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#BAE6FD" />
        </linearGradient>
      </defs>

      {/* Squircle Container */}
      <rect
        width="40"
        height="40"
        rx="11"
        fill={variant === 'solid' ? `url(#${bgGradId})` : 'rgba(255, 255, 255, 0.18)'}
      />
      {variant === 'solid' && <rect width="40" height="40" rx="11" fill={`url(#${sheenGradId})`} />}
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.25"
        stroke="#FFFFFF"
        strokeOpacity={variant === 'solid' ? 0.24 : 0.35}
        strokeWidth="1.5"
      />

      {/* Subtle Secondary Flow Arc */}
      <path
        d="M12.5 22.2C12.5 26.8 15.8 30 20 30C24.2 30 27.5 26.8 27.5 22.2"
        stroke="#93C5FD"
        strokeOpacity="0.55"
        strokeWidth="7.2"
        strokeLinecap="round"
      />

      {/* Sculpted Geometric U Monogram */}
      <path
        d="M12.5 13V22C12.5 26.7 15.8 29.8 20 29.8C24.2 29.8 27.5 26.7 27.5 22V20.5"
        stroke="#FFFFFF"
        strokeWidth="4.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* 4-Point Campus Spark Accent */}
      <path
        d="M27.5 8.2L28.7 11.3L31.8 12.5L28.7 13.7L27.5 16.8L26.3 13.7L23.2 12.5L26.3 11.3L27.5 8.2Z"
        fill={`url(#${sparkGradId})`}
      />
    </svg>
  );
};

export default BrandLogo;
