import React, { useEffect, useState } from 'react';
import Navbar from '../components/Navbar';
import AuthModal from '../components/AuthModal';
import { useParams, useNavigate } from 'react-router-dom';
import {
  MapPin,
  CreditCard,
  ChevronRight,
  ShieldCheck,
  AlertCircle,
  Store,
  ArrowLeft,
  Truck,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { productApi, orderApi, userApi } from '../api';
import { getCurrentUser, isAuthenticated } from '../lib/auth';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { getUserAvatarUrl, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import { createOrderSchema, type ProductWithDetails, type User } from '@unimart/shared';

interface ProductDisplay {
  id: number;
  title: string;
  price: number;
  image: string;
  location: string;
  seller: string;
  sellerAvatar: string;
}

interface BuyerContact {
  name: string;
  phone: string;
  campus?: string;
}

type CurrentUserLike = ReturnType<typeof getCurrentUser>;

const getCampusValue = (user?: User | CurrentUserLike | null): string | undefined => {
  if (!user) return undefined;
  const profile =
    'profile' in user && user.profile && typeof user.profile === 'object'
      ? (user.profile as { campus?: string })
      : undefined;
  const campus = 'campus' in user && typeof user.campus === 'string' ? user.campus : undefined;

  return profile?.campus || campus;
};

const Checkout: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [paymentMethod, setPaymentMethod] = useState<'offline' | 'online'>('offline');
  const [tradeMethod, setTradeMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [product, setProduct] = useState<ProductDisplay | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [pageError, setPageError] = useState<string>('');
  const [submitError, setSubmitError] = useState<string>('');
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [buyerContact, setBuyerContact] = useState<BuyerContact | null>(null);

  useEffect(() => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
    }
  }, []);

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const handleAuthModalClose = () => {
    setShowAuthModal(false);
    if (!isAuthenticated()) {
      navigate(id ? `/product/${id}` : '/');
    }
  };

  useEffect(() => {
    const loadProduct = async () => {
      if (!id) return;
      try {
        setLoading(true);
        setPageError('');
        const res = await productApi.getDetail(Number(id));
        if (res.success && res.data) {
          const productDetail: ProductWithDetails = res.data;
          const images = productDetail.images.length
            ? productDetail.images.map((image) => image.url)
            : [PRODUCT_IMAGE_FALLBACK];
          const sellerAvatar =
            getUserAvatarUrl(
              productDetail.seller,
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                String(
                  productDetail.sellerId || productDetail.seller?.studentId || productDetail.id,
                ),
              )}`,
            ) || '';

          setProduct({
            id: productDetail.id,
            title: productDetail.title,
            price: productDetail.price,
            image: images[0],
            location: productDetail.location || '校内',
            seller: getUserDisplayName(
              productDetail.seller,
              productDetail.seller?.studentId || '同学',
            ),
            sellerAvatar,
          });
        } else {
          setPageError(res.message || '加载商品信息失败');
        }
      } catch {
        setPageError('加载商品信息失败，请稍后重试');
      } finally {
        setLoading(false);
      }
    };

    void loadProduct();
  }, [id]);

  useEffect(() => {
    const loadBuyerContact = async () => {
      const authUser = getCurrentUser();
      if (!authUser?.id) return;

      const fallbackName = getUserDisplayName(authUser, authUser.studentId || '同学');
      setBuyerContact({
        name: fallbackName,
        phone: authUser.phone || '',
        campus: getCampusValue(authUser) || '',
      });

      try {
        const res = await userApi.getProfile(Number(authUser.id));
        if (res.success && res.data) {
          setBuyerContact({
            name: getUserDisplayName(res.data, fallbackName),
            phone: res.data.profile?.phone || res.data.phone || authUser.phone || '',
            campus: getCampusValue(res.data) || getCampusValue(authUser) || '',
          });
        }
      } catch {
        // Keep local fallback data.
      }
    };

    if (isAuthenticated()) {
      void loadBuyerContact();
    }
  }, []);

  const handleCheckout = async () => {
    if (!product?.id) return;

    if (!isAuthenticated()) {
      setShowAuthModal(true);
      return;
    }

    if (!buyerContact?.name || !buyerContact.phone) {
      setSubmitError('缺少联系电话，请先完善个人资料后再下单。');
      return;
    }

    const meetLocation =
      tradeMethod === 'pickup'
        ? product.location
        : buyerContact.campus || '校内送货上门，具体地点请在聊天中确认';

    const parsed = createOrderSchema.safeParse({
      productId: product.id,
      meetLocation,
      contactPhone: buyerContact.phone,
      contactName: buyerContact.name,
      remark: `tradeMethod=${tradeMethod};paymentMethod=${paymentMethod}`,
    });
    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message || '请完善下单联系信息');
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');
    try {
      const res = await orderApi.create(parsed.data);
      if (res.success && res.data) {
        void appQueryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
        void appQueryClient.invalidateQueries({ queryKey: queryKeys.products.all });
        navigate(res.data.id ? `/order-success?orderId=${res.data.id}` : '/order-success');
      } else {
        setSubmitError(res.message || '提交订单失败，请稍后重试');
      }
    } catch {
      setSubmitError('提交订单失败，请稍后重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas font-sans">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={handleAuthModalClose}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="pt-24 sm:pt-28 pb-32 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3.5 mb-8 rounded-[1.75rem] border border-accent-100 bg-gradient-to-r from-accent-50/75 via-surface to-surface px-4 py-4 sm:px-5"
        >
          <button
            type="button"
            aria-label="返回上一页"
            onClick={() => navigate(-1)}
            className="w-10 h-10 flex items-center justify-center bg-surface border border-line hover:border-accent-300 hover:text-accent-700 rounded-xl transition-colors text-ink"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <p className="text-[11px] font-semibold tracking-[0.18em] text-accent-600">
              校园交易 · 确认订单
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-ink tracking-tight">确认订单</h1>
          </div>
        </motion.div>

        {loading && (
          <div className="bg-surface border border-line rounded-3xl py-20 text-center text-ink-muted text-sm">
            正在加载下单商品信息...
          </div>
        )}
        {pageError && !loading && (
          <div className="bg-surface border border-line rounded-3xl py-20 text-center text-rose-600 text-sm">
            {pageError}
          </div>
        )}

        {!loading && !pageError && product && (
          <>
            <div className="grid lg:grid-cols-12 gap-7">
              <div className="lg:col-span-7 space-y-6">
                {/* Product Summary */}
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-surface p-6 rounded-[1.75rem] shadow-card border border-line"
                >
                  <div className="flex items-center gap-2.5 mb-5 pb-4 border-b border-line">
                    <div className="w-8 h-8 rounded-xl bg-accent-50 flex items-center justify-center text-accent-600">
                      <Store size={16} />
                    </div>
                    <h2 className="font-bold text-base text-ink">商品详情</h2>
                  </div>

                  <div className="flex gap-3 sm:gap-5 group">
                    <div className="w-[84px] h-[84px] sm:w-32 sm:h-32 bg-sand rounded-2xl overflow-hidden shrink-0 border border-line">
                      <img
                        src={product.image}
                        alt={product.title}
                        onError={handleProductImageError}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 flex flex-col min-w-0 py-0.5">
                      <h3 className="font-bold text-base sm:text-lg text-ink line-clamp-2 leading-snug mb-2 break-words">
                        {product.title}
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-ink-muted mb-4 min-w-0">
                        <img
                          src={product.sellerAvatar}
                          alt=""
                          onError={handleAvatarError}
                          className="w-5 h-5 rounded-full bg-sand border border-line object-cover shrink-0"
                        />
                        <span className="truncate">卖家：{product.seller}</span>
                      </div>
                      <div className="mt-auto flex flex-wrap items-end justify-between gap-2">
                        <span className="text-2xl font-bold text-accent-600 tabular-nums whitespace-nowrap">
                          ¥{product.price}
                        </span>
                        <span className="px-2 py-1 bg-canvas border border-line rounded-full text-xs font-medium text-ink-secondary tabular-nums shrink-0 whitespace-nowrap leading-none">
                          × 1
                        </span>
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Trade Method */}
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.06 }}
                  className="bg-surface p-6 rounded-[1.75rem] shadow-card border border-line"
                >
                  <div className="flex items-center justify-between mb-5 pb-4 border-b border-line">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-sand flex items-center justify-center text-ink">
                        <MapPin size={16} />
                      </div>
                      <h2 className="font-bold text-base text-ink">交易方式</h2>
                    </div>
                    <span className="px-3 py-1 bg-ink text-white text-xs font-medium rounded-full">
                      {tradeMethod === 'delivery' ? '送货上门' : '线下自提'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setTradeMethod('pickup')}
                      className={`w-full text-left flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        tradeMethod === 'pickup'
                          ? 'border-ink bg-canvas ring-1 ring-ink'
                          : 'border-line hover:border-line-strong bg-surface'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-surface border border-line flex items-center justify-center text-accent-600 shrink-0">
                          <MapPin size={20} />
                        </div>
                        <div>
                          <p className="font-semibold text-sm text-ink">线下自提</p>
                          <p className="text-xs text-ink-secondary mt-0.5">
                            在 {product.location} 约定公共区域，当面验货交接。
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          tradeMethod === 'pickup' ? 'border-ink bg-ink' : 'border-line-strong'
                        }`}
                      >
                        {tradeMethod === 'pickup' && (
                          <div className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTradeMethod('delivery')}
                      className={`w-full text-left flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        tradeMethod === 'delivery'
                          ? 'border-ink bg-canvas ring-1 ring-ink'
                          : 'border-line hover:border-line-strong bg-surface'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-surface border border-line flex items-center justify-center text-campus-600 shrink-0">
                          <Truck size={20} />
                        </div>
                        <div>
                          <p className="font-semibold text-sm text-ink">送货上门</p>
                          <p className="text-xs text-ink-secondary mt-0.5">
                            卖家在校内为你送货，当面验货后完成交易。
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          tradeMethod === 'delivery' ? 'border-ink bg-ink' : 'border-line-strong'
                        }`}
                      >
                        {tradeMethod === 'delivery' && (
                          <div className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </div>
                    </button>
                  </div>
                </motion.div>

                {/* Payment Method */}
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.12 }}
                  className="bg-surface p-6 rounded-[1.75rem] shadow-card border border-line"
                >
                  <div className="flex items-center gap-2.5 mb-5 pb-4 border-b border-line">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
                      <CreditCard size={16} />
                    </div>
                    <h2 className="font-bold text-base text-ink">支付方式</h2>
                  </div>

                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('offline')}
                      className={`w-full text-left flex items-center justify-between p-4 rounded-2xl border transition-all ${
                        paymentMethod === 'offline'
                          ? 'border-ink bg-canvas ring-1 ring-ink'
                          : 'border-line hover:border-line-strong bg-surface'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                          <ShieldCheck size={20} />
                        </div>
                        <div>
                          <p className="font-semibold text-sm text-ink">线下当面支付</p>
                          <p className="text-xs text-ink-secondary mt-0.5">
                            当面验货确认无误后，扫码转账给卖家。
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          paymentMethod === 'offline' ? 'border-ink bg-ink' : 'border-line-strong'
                        }`}
                      >
                        {paymentMethod === 'offline' && (
                          <div className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </div>
                    </button>

                    <div className="opacity-50 pointer-events-none p-4 rounded-2xl border border-line bg-canvas/50 flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-sand text-ink-muted flex items-center justify-center shrink-0">
                        <CreditCard size={20} />
                      </div>
                      <div>
                        <p className="font-semibold text-sm text-ink">在线支付</p>
                        <p className="text-xs text-ink-muted mt-0.5">暂未开放，敬请期待。</p>
                      </div>
                    </div>
                  </div>
                </motion.div>
              </div>

              {/* Right Sticky Summary */}
              <div className="lg:col-span-5">
                <div className="sticky top-28 space-y-5">
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.14 }}
                    className="bg-amber-50/80 p-5 rounded-[1.35rem] border border-amber-200/80 text-amber-900"
                  >
                    <div className="flex gap-3">
                      <AlertCircle size={18} className="shrink-0 text-amber-600 mt-0.5" />
                      <div className="text-xs leading-relaxed">
                        <p className="font-bold text-amber-950 mb-1">安全交易提示</p>
                        <p>
                          为了保障资金安全，请务必在
                          <span className="font-semibold underline decoration-amber-400 underline-offset-2 mx-0.5">
                            当面验货确认商品无误后
                          </span>
                          再付款，切勿提前私下转账。
                        </p>
                      </div>
                    </div>
                  </motion.div>

                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.18 }}
                    className="bg-surface p-6 sm:p-7 rounded-[1.75rem] shadow-card border border-line"
                  >
                    <h3 className="font-bold text-base text-ink mb-5 pb-4 border-b border-line">
                      订单概览
                    </h3>

                    <div className="space-y-3.5 mb-7 text-sm">
                      <div className="flex justify-between text-ink-secondary">
                        <span>商品金额</span>
                        <span className="font-semibold text-ink tabular-nums">
                          ¥{product.price}
                        </span>
                      </div>
                      <div className="flex justify-between text-ink-secondary">
                        <span>交易方式</span>
                        <span className="font-medium text-ink">
                          {tradeMethod === 'delivery' ? '送货上门' : '线下自提'}
                        </span>
                      </div>
                      <div className="flex justify-between text-ink-secondary">
                        <span>收货人</span>
                        <span className="font-medium text-ink">
                          {buyerContact?.name || '待补充'}
                        </span>
                      </div>
                      <div className="flex justify-between text-ink-secondary">
                        <span>联系电话</span>
                        <span className="font-medium text-ink tabular-nums">
                          {buyerContact?.phone || '待补充'}
                        </span>
                      </div>
                      <div className="h-px bg-line my-3" />
                      <div className="flex justify-between items-baseline">
                        <span className="font-bold text-ink">实付金额</span>
                        <span className="text-3xl font-bold text-accent-600 tabular-nums">
                          ¥{product.price}
                        </span>
                      </div>
                    </div>

                    {submitError && (
                      <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-700 text-xs font-medium">
                        {submitError}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleCheckout()}
                      disabled={isSubmitting}
                      className="w-full py-3.5 bg-accent-600 hover:bg-accent-700 disabled:opacity-60 text-white rounded-2xl text-sm font-semibold shadow-lg shadow-accent-600/20 transition-all active:scale-[0.98] flex items-center justify-center gap-2"
                    >
                      {isSubmitting ? (
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <>
                          <span>提交订单</span>
                          <ChevronRight size={17} />
                        </>
                      )}
                    </button>

                    <p className="text-[11px] text-center text-ink-muted mt-4">
                      提交订单即表示同意《UniMart 校园交易公约》
                    </p>
                  </motion.div>
                </div>
              </div>
            </div>

            {/* Mobile Sticky Checkout Bar */}
            <div className="fixed bottom-0 left-0 right-0 bg-surface/95 backdrop-blur-md border-t border-line p-4 lg:hidden z-40">
              <div className="flex items-center justify-between gap-4 max-w-xl mx-auto">
                <div className="flex flex-col">
                  <span className="text-[11px] text-ink-muted">实付款</span>
                  <span className="text-2xl font-bold text-accent-600 tabular-nums">
                    ¥{product.price}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCheckout()}
                  disabled={isSubmitting}
                  className="flex-1 py-3 bg-accent-600 hover:bg-accent-700 text-white rounded-2xl text-sm font-semibold shadow-lg shadow-accent-600/20 active:scale-[0.98] transition-all"
                >
                  {isSubmitting ? '提交中...' : '提交订单'}
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default Checkout;
