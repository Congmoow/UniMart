import { useEffect, useState, FC } from 'react';
import { useRef } from 'react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { motion, AnimatePresence } from 'framer-motion';
import { Package, Clock, Eye, Edit, Trash2, Plus, Search, MoreVertical, X } from 'lucide-react';
import { userApi, productApi } from '../api';
import { confirmAction, notify } from '../lib/notify';
import { Link, useNavigate } from 'react-router-dom';
import EditProductModal from '../components/EditProductModal';
import LazyLottie from '../components/LazyLottie';
import loaderCat from '../assets/Loader-cat.json';
import { handleProductImageError, PRODUCT_IMAGE_FALLBACK } from '../lib/image-fallback';
import type {
  Category,
  ProductListItem,
  ProductStatus,
  ProductWithDetails,
  UpdateProductRequest,
} from '@unimart/shared';

const formatTime = (timeStr: string | Date): string => {
  if (!timeStr) return '';
  const date = new Date(timeStr);
  return `${date.toLocaleDateString('zh-CN')} ${date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
};

interface Toast {
  type: 'success' | 'error';
  message: string;
}

const MyProducts: FC = () => {
  const navigate = useNavigate();
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filter, setFilter] = useState<'ALL' | 'ON_SALE' | 'SOLD'>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [editingProduct, setEditingProduct] = useState<ProductWithDetails | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [showEditModal, setShowEditModal] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [showActionMenu, setShowActionMenu] = useState<number | null>(null);
  const [confirmingProduct, setConfirmingProduct] = useState<ProductListItem | null>(null);
  const [confirmNewStatus, setConfirmNewStatus] = useState<ProductStatus | null>(null);
  const [confirmLoading, setConfirmLoading] = useState<boolean>(false);
  const [confirmError, setConfirmError] = useState<string>('');
  const [toast, setToast] = useState<Toast | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const pageSize = 100;
  const productsRequestVersion = useRef(0);

  useEffect(() => {
    void loadProducts(0, false, 'ALL');
    void loadCategories();
    // 页面首次进入只加载一次，筛选切换会在按钮处理器中重置分页。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadCategories = async () => {
    try {
      const res = await productApi.getCategories();
      if (res.success) {
        setCategories(res.data || []);
      }
    } catch (caughtError) {
      console.error('加载分类失败', caughtError);
    }
  };

  const showToast = (type: Toast['type'], message: string) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 3000);
  };

  const loadProducts = async (
    offset = 0,
    append = false,
    statusFilter: 'ALL' | 'ON_SALE' | 'SOLD' = filter,
  ) => {
    const requestVersion = ++productsRequestVersion.current;
    setLoading(true);
    try {
      const status = statusFilter === 'ALL' ? undefined : statusFilter;
      const res = await userApi.getMyProducts(status, { limit: pageSize, offset });
      if (requestVersion !== productsRequestVersion.current) return;
      if (res.success) {
        const nextProducts = res.data || [];
        setProducts((previous) => (append ? [...previous, ...nextProducts] : nextProducts));
        setHasMore(nextProducts.length === pageSize);
      }
    } catch (caughtError) {
      if (requestVersion !== productsRequestVersion.current) return;
      console.error('加载商品失败', caughtError);
    } finally {
      if (requestVersion === productsRequestVersion.current) setLoading(false);
    }
  };

  const filteredProducts = products.filter((product) => {
    if (product.status === 'DELETED') return false;
    if (filter !== 'ALL' && product.status !== filter) return false;
    if (searchTerm && !product.title.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  const handleToggleStatus = (product: ProductListItem) => {
    if (product.status === 'RESERVED') {
      notify.info('该商品已有进行中的订单，暂不能修改状态');
      return;
    }
    const newStatus: ProductStatus = product.status === 'ON_SALE' ? 'SOLD' : 'ON_SALE';
    setShowActionMenu(null);
    setConfirmError('');
    setConfirmingProduct(product);
    setConfirmNewStatus(newStatus);
  };

  const handleEdit = async (product: ProductListItem) => {
    setShowActionMenu(null);
    try {
      const res = await productApi.getDetail(product.id);
      if (res.success) {
        setEditingProduct(res.data);
        setShowEditModal(true);
      } else {
        notify.error(res.message || '加载商品详情失败');
      }
    } catch (caughtError) {
      console.error('加载商品详情失败', caughtError);
      notify.error('加载商品详情失败，请稍后重试');
    }
  };

  const handleSaveEdit = async (updatedData: UpdateProductRequest) => {
    if (!editingProduct) return;
    try {
      const res = await productApi.update(editingProduct.id, updatedData);
      if (res.success) {
        showToast('success', '商品信息更新成功');
        setShowEditModal(false);
        setEditingProduct(null);
        await loadProducts();
      } else {
        showToast('error', res.message || '更新失败');
      }
    } catch (caughtError) {
      console.error('更新商品失败', caughtError);
      showToast('error', '更新商品失败，请稍后重试');
      throw caughtError;
    }
  };

  const handleDelete = async (product: ProductListItem) => {
    if (product.status === 'RESERVED') {
      notify.info('该商品已有进行中的订单，暂不能删除');
      return;
    }
    const confirmed = await confirmAction({
      title: '确认删除商品',
      description: '确认删除该商品？删除后将不再显示在列表中。',
      confirmText: '确认删除',
      tone: 'danger',
    });
    if (!confirmed) return;

    setDeletingId(product.id);
    try {
      const res = await productApi.delete(product.id);
      if (res.success) {
        setProducts((prev) => prev.filter((item) => item.id !== product.id));
        notify.success('商品已删除');
      } else {
        notify.error(res.message || '删除商品失败');
      }
    } catch (caughtError) {
      console.error('删除商品失败', caughtError);
      notify.error('删除商品失败，请稍后重试');
    } finally {
      setDeletingId(null);
      setShowActionMenu(null);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-28 pb-20">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-4">
          <div className="flex items-center gap-4">
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-accent-600 mb-1.5">
                商品管理
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-ink">我的发布</h1>
              <p className="text-sm text-ink-secondary mt-1">
                管理已发布的闲置商品、状态和浏览数据。
              </p>
            </div>
            <div className="hidden md:block w-24 h-24 shrink-0 pointer-events-none">
              <LazyLottie animationData={loaderCat} loop autoplay className="w-full h-full" />
            </div>
          </div>

          <Link
            to="/publish"
            className="inline-flex items-center gap-2 bg-accent-500 hover:bg-accent-600 text-white px-5 py-2.5 rounded-full text-sm font-semibold shadow-sm shadow-accent-500/20 transition-all active:scale-[0.98]"
          >
            <Plus size={16} strokeWidth={2.5} />
            发布新商品
          </Link>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-surface p-3.5 sm:p-4 rounded-2xl shadow-card border border-line mb-8 flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center">
          <div className="flex p-1 bg-canvas border border-line rounded-full w-fit">
            {(['ALL', 'ON_SALE', 'SOLD'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setFilter(status);
                  void loadProducts(0, false, status);
                }}
                className={`px-5 py-1.5 rounded-full text-sm font-medium transition-all ${
                  filter === status
                    ? 'bg-ink text-white shadow-sm'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {status === 'ALL' ? '全部' : status === 'ON_SALE' ? '在售' : '已售出'}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
            />
            <input
              type="text"
              placeholder="搜索商品标题..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              className="um-input rounded-full pl-10 pr-4 py-2"
            />
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((index) => (
              <div
                key={index}
                className="bg-surface rounded-2xl overflow-hidden animate-pulse border border-line"
              >
                <div className="aspect-[4/3] bg-sand" />
                <div className="p-4 space-y-3">
                  <div className="h-4 bg-sand rounded w-3/4" />
                  <div className="h-3 bg-sand rounded w-full" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length > 0 ? (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5"
            >
              {filteredProducts.map((product, index) => (
                <motion.div
                  key={product.id}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.04 }}
                  className="group bg-surface rounded-2xl overflow-visible border border-line shadow-card hover:shadow-card-hover hover:border-line-strong transition-all duration-300 cursor-pointer flex flex-col"
                  onClick={() => navigate(`/product/${product.id}`)}
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-sand rounded-t-2xl">
                    <img
                      src={product.images?.[0]?.url || PRODUCT_IMAGE_FALLBACK}
                      alt={product.title}
                      onError={handleProductImageError}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />

                    <span
                      className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-xs font-medium border backdrop-blur-md ${
                        product.status === 'ON_SALE'
                          ? 'bg-emerald-50/90 text-emerald-700 border-emerald-200'
                          : 'bg-surface/90 text-ink-secondary border-line'
                      }`}
                    >
                      {product.status === 'ON_SALE'
                        ? '在售中'
                        : product.status === 'RESERVED'
                          ? '已预订'
                          : '已售出'}
                    </span>

                    {product.status === 'SOLD' && (
                      <div className="absolute inset-0 pointer-events-none bg-ink/30">
                        <img
                          src="/images/sold-out.jpg"
                          alt="已售出"
                          className="w-full h-full object-cover opacity-80 mix-blend-luminosity"
                        />
                      </div>
                    )}
                  </div>

                  <div className="p-4 flex flex-col flex-1">
                    <h3 className="font-semibold text-ink line-clamp-2 text-[15px] leading-snug group-hover:text-accent-600 transition-colors mb-1.5">
                      {product.title}
                    </h3>

                    <p className="text-ink-secondary text-xs mb-4 line-clamp-2 flex-1 leading-relaxed">
                      {product.description || '暂无描述'}
                    </p>

                    <div className="flex items-center justify-between pt-3 border-t border-line/80">
                      <span className="text-lg font-bold text-accent-600 tabular-nums">
                        ¥{product.price}
                      </span>

                      <div className="flex items-center gap-2">
                        <div className="flex items-center text-ink-muted text-xs gap-2.5 tabular-nums">
                          <span className="flex items-center gap-1" title="发布时间">
                            <Clock size={11} />
                            {formatTime(product.createdAt).split(' ')[0]}
                          </span>
                          <span className="flex items-center gap-1" title="浏览量">
                            <Eye size={11} />
                            {product.viewCount || 0}
                          </span>
                        </div>

                        <div className="relative">
                          <button
                            type="button"
                            aria-label="更多操作"
                            onClick={(event) => {
                              event.stopPropagation();
                              setShowActionMenu(showActionMenu === product.id ? null : product.id);
                            }}
                            className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-sand text-ink-muted hover:text-ink transition-colors"
                          >
                            <MoreVertical size={15} />
                          </button>
                          {showActionMenu === product.id && (
                            <div
                              className="absolute bottom-full right-0 mb-2 w-40 bg-surface rounded-2xl shadow-popover border border-line p-1.5 z-50"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => void handleEdit(product)}
                                className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-canvas text-ink rounded-xl flex items-center gap-2 transition-colors"
                              >
                                <Edit size={13} /> 编辑信息
                              </button>
                              {product.status !== 'RESERVED' && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleStatus(product)}
                                  className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-canvas text-ink rounded-xl flex items-center gap-2 transition-colors"
                                >
                                  <Package size={13} />
                                  {product.status === 'ON_SALE' ? '标记已售' : '重新上架'}
                                </button>
                              )}
                              <div className="h-px bg-line my-1" />
                              <button
                                type="button"
                                onClick={() => void handleDelete(product)}
                                disabled={
                                  deletingId === product.id || product.status === 'RESERVED'
                                }
                                className="w-full px-3 py-2 text-left text-xs font-medium hover:bg-rose-50 text-rose-600 rounded-xl flex items-center gap-2 transition-colors disabled:opacity-60"
                              >
                                <Trash2 size={13} /> 删除商品
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </motion.div>
            {hasMore && (
              <div className="mt-8 text-center">
                <button
                  type="button"
                  onClick={() => void loadProducts(products.length, true, filter)}
                  disabled={loading}
                  className="px-5 py-2.5 rounded-full border border-line-strong text-sm font-medium text-ink-secondary hover:text-ink hover:bg-sand transition-colors disabled:opacity-60"
                >
                  {loading ? '加载中...' : '加载更多商品'}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-24 px-6 bg-surface rounded-3xl border border-line">
            <div className="w-16 h-16 bg-sand rounded-2xl flex items-center justify-center mx-auto mb-5 text-ink-muted">
              <Package size={28} />
            </div>
            <h3 className="text-lg font-bold text-ink mb-1.5">暂无相关商品</h3>
            <p className="text-ink-secondary text-sm mb-7 max-w-xs mx-auto">
              {searchTerm || filter !== 'ALL'
                ? '换个搜索词或筛选条件试试看。'
                : '你还没有发布过任何商品，快去发布第一件闲置吧。'}
            </p>
            {!searchTerm && filter === 'ALL' && (
              <Link
                to="/publish"
                className="inline-flex items-center gap-2 px-7 py-3 bg-accent-500 hover:bg-accent-600 text-white rounded-full text-sm font-semibold transition-colors"
              >
                发布闲置
              </Link>
            )}
            {hasMore && (
              <button
                type="button"
                onClick={() => void loadProducts(products.length, true, filter)}
                disabled={loading}
                className="mt-4 px-5 py-2.5 rounded-full border border-line-strong text-sm font-medium text-ink-secondary hover:text-ink hover:bg-sand transition-colors disabled:opacity-60"
              >
                {loading ? '加载中...' : '继续加载商品'}
              </button>
            )}
          </div>
        )}
      </main>

      <Footer />

      <EditProductModal
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          setEditingProduct(null);
        }}
        product={editingProduct}
        categories={categories}
        onSave={handleSaveEdit}
      />

      <AnimatePresence>
        {confirmingProduct && confirmNewStatus && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              className="w-full max-w-md bg-surface rounded-3xl shadow-modal border border-line p-6 sm:p-7 relative"
            >
              <button
                type="button"
                aria-label="关闭"
                className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-full hover:bg-sand text-ink-muted hover:text-ink transition-colors"
                onClick={() =>
                  !confirmLoading && (setConfirmingProduct(null), setConfirmNewStatus(null))
                }
              >
                <X size={16} />
              </button>

              <div className="flex items-start gap-3.5 mb-5">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    confirmNewStatus === 'SOLD'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-accent-50 text-accent-600'
                  }`}
                >
                  <Package size={20} />
                </div>
                <div className="text-left pr-6">
                  <h3 className="text-base font-bold text-ink">
                    {confirmNewStatus === 'SOLD' ? '标记为已售出？' : '重新上架该商品？'}
                  </h3>
                  <p className="text-xs text-ink-secondary mt-1 leading-relaxed">
                    {confirmNewStatus === 'SOLD'
                      ? '标记后商品将移至“已售出”，不会再出现在首页和集市在售列表中。'
                      : '重新上架后，商品将重新展示在买家可见的在售列表中。'}
                  </p>
                </div>
              </div>

              <div className="bg-canvas border border-line rounded-2xl px-4 py-3 text-left text-sm mb-4">
                <div className="line-clamp-1 font-semibold text-ink mb-1">
                  {confirmingProduct.title}
                </div>
                <div className="flex justify-between text-xs text-ink-muted tabular-nums">
                  <span>
                    价格：
                    <span className="font-semibold text-accent-600">
                      ¥{confirmingProduct.price}
                    </span>
                  </span>
                  {confirmingProduct.createdAt && (
                    <span>{new Date(confirmingProduct.createdAt).toLocaleDateString('zh-CN')}</span>
                  )}
                </div>
              </div>

              {confirmError && (
                <div className="mb-3 text-xs text-rose-600 font-medium">{confirmError}</div>
              )}

              <div className="flex justify-end gap-3 mt-5">
                <button
                  type="button"
                  className="px-5 py-2.5 rounded-full bg-sand text-ink text-sm font-medium hover:bg-slate-200/80 transition-colors"
                  onClick={() =>
                    !confirmLoading && (setConfirmingProduct(null), setConfirmNewStatus(null))
                  }
                >
                  再想想
                </button>
                <button
                  type="button"
                  className="px-5 py-2.5 rounded-full bg-ink hover:bg-slate-800 text-white text-sm font-semibold transition-colors disabled:opacity-60"
                  disabled={confirmLoading}
                  onClick={async () => {
                    if (!confirmingProduct || !confirmNewStatus) return;
                    try {
                      setConfirmLoading(true);
                      setConfirmError('');
                      const res = await productApi.updateStatus(
                        confirmingProduct.id,
                        confirmNewStatus,
                      );
                      if (res.success) {
                        setProducts((prev) =>
                          prev.map((product) =>
                            product.id === confirmingProduct.id
                              ? { ...product, status: confirmNewStatus }
                              : product,
                          ),
                        );
                        setConfirmingProduct(null);
                        setConfirmNewStatus(null);
                      } else {
                        setConfirmError(res.message || '更新商品状态失败，请稍后重试');
                      }
                    } catch (caughtError) {
                      console.error('更新商品状态失败', caughtError);
                      setConfirmError('更新商品状态失败，请稍后重试');
                    } finally {
                      setConfirmLoading(false);
                    }
                  }}
                >
                  {confirmLoading
                    ? '处理中...'
                    : confirmNewStatus === 'SOLD'
                      ? '标记已售'
                      : '重新上架'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            className={`fixed bottom-6 right-6 z-50 max-w-xs rounded-2xl border px-4 py-3 shadow-popover text-sm ${
              toast.type === 'success'
                ? 'bg-surface border-emerald-200 text-emerald-800'
                : 'bg-surface border-rose-200 text-rose-700'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  toast.type === 'success' ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              <div className="flex-1 leading-snug font-medium">{toast.message}</div>
              <button
                type="button"
                className="text-xs text-ink-muted hover:text-ink"
                onClick={() => setToast(null)}
              >
                关闭
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default MyProducts;
