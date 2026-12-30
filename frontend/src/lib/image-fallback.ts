import blue from '../assets/campus/avatar-blue.webp';
import mint from '../assets/campus/avatar-mint.webp';
import sun from '../assets/campus/avatar-sun.webp';
import violet from '../assets/campus/avatar-violet.webp';

const portraits = [blue, sun, violet, mint];

// 只在浏览器内按稳定标识分配默认头像，不把默认值写回个人资料。
export function getCampusAvatar(id?: number | string): string {
  let index = 0;
  for (const char of String(id ?? '')) {
    index = (index * 31 + char.charCodeAt(0)) % portraits.length;
  }
  return portraits[index];
}

// Crisp light-slate inline SVG placeholder used when a product has no image or a remote image fails to load.
export const PRODUCT_IMAGE_FALLBACK =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23F1F5F9'/%3E%3Cg fill='none' stroke='%2394A3B8' stroke-width='10' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='320' y='215' width='160' height='120' rx='18'/%3E%3Ccircle cx='366' cy='256' r='12'/%3E%3Cpath d='M334 320l44-44 32 30 22-20 34 34'/%3E%3C/g%3E%3Ctext x='400' y='386' text-anchor='middle' font-family='system-ui,sans-serif' font-size='22' fill='%2364748B'%3EUniMart · 暂无实物图%3C/text%3E%3C/svg%3E";

export const AVATAR_FALLBACK = getCampusAvatar();

export const handleProductImageError = (event: React.SyntheticEvent<HTMLImageElement>) => {
  const img = event.currentTarget;
  if (img.dataset.fallbackApplied === 'true') return;
  img.dataset.fallbackApplied = 'true';
  img.src = PRODUCT_IMAGE_FALLBACK;
};

export const handleAvatarError = (event: React.SyntheticEvent<HTMLImageElement>) => {
  const img = event.currentTarget;
  if (img.dataset.fallbackApplied === 'true') return;
  img.dataset.fallbackApplied = 'true';
  img.src = AVATAR_FALLBACK;
};
