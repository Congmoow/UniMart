import { useState, useRef, useEffect, FC, ChangeEvent, FormEvent } from 'react';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import AuthModal from '../components/AuthModal';
import { motion } from 'framer-motion';
import { Upload, X, MapPin, ChevronDown, RotateCcw, ArrowUpRight, ImagePlus } from 'lucide-react';
import LazyLottie from '../components/LazyLottie';
import paperplaneAnimation from '../assets/Paperplane.json';
import { useNavigate } from 'react-router-dom';
import { productApi, fileApi } from '../api';
import { isAuthenticated } from '../lib/auth';
import { isUnauthorizedResponseError } from '../lib/http';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { PUBLISH_CATEGORY_ORDER, sortCategoriesByPublishOrder } from '../lib/product-categories';
import {
  createProductSchema,
  type ApiResponse,
  type CreateProductRequest,
  type UploadResponse,
} from '@unimart/shared';

const CAMPUS_OPTIONS = ['下沙校区', '南浔校区'];

interface ImageItem {
  id: string;
  preview: string;
  url: string;
  uploading: boolean;
}

const Publish: FC = () => {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [category, setCategory] = useState<string>('');
  const [title, setTitle] = useState<string>(() =>
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('title') || ''
      : '',
  );
  const [description, setDescription] = useState<string>('');
  const [price, setPrice] = useState<string>('');
  const [originalPrice, setOriginalPrice] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [categoryOptions, setCategoryOptions] = useState<string[]>([...PUBLISH_CATEGORY_ORDER]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [locationOpen, setLocationOpen] = useState<boolean>(false);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const locationDropdownRef = useRef<HTMLDivElement>(null);

  const navigate = useNavigate();

  useEffect(() => {
    if (!isAuthenticated()) {
      setShowAuthModal(true);
    }
  }, []);

  useEffect(() => {
    if (!locationOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        locationDropdownRef.current &&
        !locationDropdownRef.current.contains(event.target as Node)
      ) {
        setLocationOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [locationOpen]);

  useEffect(() => {
    const loadCategories = async () => {
      try {
        const res = await productApi.getCategories();
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setCategoryOptions(sortCategoriesByPublishOrder(res.data).map((item) => item.name));
        }
      } catch {
        // Keep local fallback categories when the request fails.
      }
    };

    void loadCategories();
  }, []);

  const handleClear = () => {
    images.forEach((image) => URL.revokeObjectURL(image.preview));
    setImages([]);
    setCategory('');
    setTitle('');
    setDescription('');
    setPrice('');
    setOriginalPrice('');
    setLocation('');
    setError('');
  };

  const uploadImage = async (file: File, id: string, preview: string) => {
    try {
      const res: ApiResponse<UploadResponse> = await fileApi.uploadImage(file, 'product');
      if (res.success && res.data?.url) {
        setImages((prev) =>
          prev.map((image) =>
            image.id === id ? { ...image, url: res.data.url, uploading: false } : image,
          ),
        );
      } else {
        setImages((prev) => prev.filter((image) => image.id !== id));
        setError(res.message || '图片上传失败，请重试');
        URL.revokeObjectURL(preview);
      }
    } catch {
      setImages((prev) => prev.filter((image) => image.id !== id));
      setError('图片上传失败，请稍后重试');
      URL.revokeObjectURL(preview);
    }
  };

  const handleImageUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    files.forEach((file) => {
      const preview = URL.createObjectURL(file);
      const tempId = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
      setImages((prev) => [...prev, { id: tempId, preview, url: '', uploading: true }]);
      void uploadImage(file, tempId, preview);
    });
  };

  const removeImage = (index: number) => {
    const target = images[index];
    if (target) {
      URL.revokeObjectURL(target.preview);
    }
    setImages(images.filter((_, currentIndex) => currentIndex !== index));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!category) {
      setError('请选择商品分类');
      return;
    }
    if (images.some((image) => image.uploading)) {
      setError('还有图片正在上传，请稍等');
      return;
    }

    const imageUrls = images.filter((image) => image.url).map((image) => image.url);
    const parsed = createProductSchema.safeParse({
      title,
      description,
      price,
      originalPrice: originalPrice ? Number(originalPrice) : null,
      categoryName: category || null,
      location,
      images: imageUrls,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || '请检查商品信息');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const payload: CreateProductRequest = {
        title: parsed.data.title,
        description: parsed.data.description,
        price: parsed.data.price,
        originalPrice: parsed.data.originalPrice ?? null,
        categoryName: parsed.data.categoryName ?? null,
        location: parsed.data.location,
        images: parsed.data.images,
      };

      const res = await productApi.create(payload);
      if (res.success && res.data?.id) {
        void appQueryClient.invalidateQueries({ queryKey: queryKeys.products.all });
        navigate(`/product/${res.data.id}`);
      } else {
        setError(res.message || '发布失败，请稍后重试');
      }
    } catch (caughtError: unknown) {
      if (isUnauthorizedResponseError(caughtError)) {
        setError('请先登录后再发布商品');
      } else {
        setError('发布失败，请稍后重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSuccess = () => {
    setShowAuthModal(false);
  };

  const handleAuthModalClose = () => {
    setShowAuthModal(false);
    if (!isAuthenticated()) {
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={handleAuthModalClose}
        onLoginSuccess={handleLoginSuccess}
      />

      <main className="flex-1 pt-24 sm:pt-28 pb-20 max-w-4xl w-full mx-auto px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0.9, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-7 flex items-center justify-between gap-4 rounded-[2rem] border border-accent-100 bg-gradient-to-r from-accent-50/80 via-surface to-surface px-5 py-5 sm:px-7"
        >
          <div>
            <p className="text-[11px] font-semibold tracking-[0.18em] text-accent-600 mb-1.5">
              校园市集 · 发布
            </p>
            <h1 className="text-3xl sm:text-[2.15rem] font-bold tracking-tight text-ink">
              发布闲置
            </h1>
            <p className="text-sm text-ink-secondary mt-2 max-w-xl leading-relaxed">
              清晰的照片与真实描述，能让好物更快遇到下一位主人。
            </p>
          </div>
          <div className="hidden sm:block w-36 h-28 shrink-0 -my-3 pointer-events-none">
            <LazyLottie animationData={paperplaneAnimation} loop={true} className="w-full h-full" />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="bg-surface border border-line rounded-[2rem] shadow-card overflow-visible"
        >
          <form className="p-5 sm:p-8 space-y-8" onSubmit={handleSubmit}>
            {/* 01 Images */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-accent-50 px-2 text-[11px] font-bold text-accent-700">
                    01
                  </span>
                  <h2 className="text-base font-bold text-ink">商品图片</h2>
                </div>
                <span className="text-xs text-ink-muted">首张图片将作为封面主图</span>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3.5">
                {images.map((image, index) => (
                  <div
                    key={image.id}
                    className="relative aspect-square rounded-2xl overflow-hidden group border border-line bg-sand"
                  >
                    <img src={image.preview} alt="preview" className="w-full h-full object-cover" />
                    {index === 0 && (
                      <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-ink/85 text-white text-[10px] font-medium">
                        主图
                      </span>
                    )}
                    {image.uploading && (
                      <div className="absolute inset-0 bg-ink/55 backdrop-blur-[1px] flex items-center justify-center text-white text-xs font-medium">
                        上传中...
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label="移除图片"
                      onClick={() => removeImage(index)}
                      className="absolute top-2 right-2 w-7 h-7 flex items-center justify-center bg-ink/80 hover:bg-rose-600 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}

                <label className="aspect-square rounded-2xl border-2 border-dashed border-line hover:border-ink flex flex-col items-center justify-center gap-2 text-ink-muted hover:text-ink cursor-pointer hover:bg-canvas transition-all bg-canvas/60">
                  {images.length === 0 ? <ImagePlus size={22} /> : <Upload size={20} />}
                  <span className="text-xs font-medium">上传图片</span>
                  <input
                    type="file"
                    multiple
                    className="hidden"
                    onChange={handleImageUpload}
                    accept="image/*"
                  />
                </label>
              </div>
            </section>

            {/* 02 Details */}
            <section className="space-y-5 pt-6 border-t border-line">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-accent-50 px-2 text-[11px] font-bold text-accent-700">
                  02
                </span>
                <h2 className="text-base font-bold text-ink">物品详情</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  标题 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="品牌型号 + 关键特点（如：iPad Air 5 256G 九九新）"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="um-input px-4 py-3"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  详细描述 <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={5}
                  placeholder="描述一下物品的新旧程度、入手渠道、配件是否齐全以及转手原因..."
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="um-input px-4 py-3 resize-none"
                />
              </div>
            </section>

            {/* 03 Pricing & Category */}
            <section className="space-y-5 pt-6 border-t border-line">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-accent-50 px-2 text-[11px] font-bold text-accent-700">
                  03
                </span>
                <h2 className="text-base font-bold text-ink">价格与分类</h2>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                    售价 <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-ink-muted font-semibold text-sm">
                      ¥
                    </span>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                      className="um-input pl-9 pr-4 py-3 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                    原价（选填）
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-ink-muted font-semibold text-sm">
                      ¥
                    </span>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={originalPrice}
                      onChange={(event) => setOriginalPrice(event.target.value)}
                      className="um-input pl-9 pr-4 py-3 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-2.5">
                  分类 <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {categoryOptions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCategory(item)}
                      className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                        category === item
                          ? 'bg-accent-600 text-white shadow-sm shadow-accent-600/20'
                          : 'bg-canvas text-ink-secondary border border-line hover:border-accent-300 hover:bg-accent-50 hover:text-accent-700'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 04 Location */}
            <section className="space-y-4 pt-6 border-t border-line">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-accent-50 px-2 text-[11px] font-bold text-accent-700">
                  04
                </span>
                <h2 className="text-base font-bold text-ink">交接校区</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  发布地点 <span className="text-rose-500">*</span>
                </label>
                <div className="relative" ref={locationDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setLocationOpen((open) => !open)}
                    className="w-full pl-10 pr-10 py-3 rounded-xl bg-canvas border border-line hover:border-line-strong focus:outline-none focus:bg-surface focus:border-ink transition-all text-left text-sm flex items-center"
                  >
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-ink-muted">
                      <MapPin size={16} />
                    </div>
                    <span
                      className={`flex-1 ${location ? 'text-ink font-medium' : 'text-ink-faint'}`}
                    >
                      {location || '选择校区/地点'}
                    </span>
                  </button>
                  <div className="pointer-events-none absolute inset-y-0 right-0 pr-3.5 flex items-center text-ink-muted">
                    <ChevronDown
                      size={16}
                      className={`transition-transform ${locationOpen ? 'rotate-180' : ''}`}
                    />
                  </div>
                  {locationOpen && (
                    <div className="absolute z-20 mt-1.5 w-full bg-surface border border-line rounded-2xl shadow-popover p-1.5">
                      {CAMPUS_OPTIONS.map((campus) => (
                        <button
                          type="button"
                          key={campus}
                          onClick={() => {
                            setLocation(campus);
                            setLocationOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 text-sm rounded-xl transition-colors ${
                            location === campus
                              ? 'text-accent-600 bg-accent-50 font-semibold'
                              : 'text-ink-secondary hover:bg-canvas hover:text-ink'
                          }`}
                        >
                          {campus}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {error && (
              <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-700 text-sm font-medium">
                {error}
              </div>
            )}

            <div className="pt-4 border-t border-line flex flex-col-reverse sm:flex-row items-center gap-3">
              <button
                type="button"
                onClick={handleClear}
                className="w-full sm:w-auto sm:px-7 py-3.5 bg-canvas hover:bg-sand border border-line text-ink-secondary hover:text-ink font-medium rounded-full transition-colors text-sm inline-flex items-center justify-center gap-2"
              >
                <RotateCcw size={15} />
                清空填写
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:flex-1 py-3.5 bg-accent-600 hover:bg-accent-700 text-white rounded-2xl text-sm font-semibold shadow-lg shadow-accent-600/20 transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
              >
                {submitting ? (
                  '发布中...'
                ) : (
                  <>
                    <span>立即发布</span>
                    <ArrowUpRight size={16} />
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </main>

      <Footer />
    </div>
  );
};

export default Publish;
