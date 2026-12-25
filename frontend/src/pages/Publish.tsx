import { useState, useRef, useEffect, FC, ChangeEvent, FormEvent } from 'react';
import Navbar from '../components/Navbar';
import AuthModal from '../components/AuthModal';
import { motion } from 'framer-motion';
import LazyLottie from '../components/LazyLottie';
import paperplaneAnimation from '../assets/Paperplane.json';
import { Upload, X, DollarSign, MapPin, ChevronDown } from 'lucide-react';
import { FolderUpload, Clear } from '@icon-park/react';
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
  const [title, setTitle] = useState<string>('');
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
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-blue-50 to-white pb-20">
      <Navbar />

      <AuthModal
        isOpen={showAuthModal}
        onClose={handleAuthModalClose}
        onLoginSuccess={handleLoginSuccess}
      />

      <div className="pt-32 max-w-3xl mx-auto px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white/80 backdrop-blur-xl rounded-3xl shadow-xl border border-white/50 overflow-visible relative"
        >
          <div className="p-8 border-b border-slate-100/50 flex items-center justify-between gap-6 bg-gradient-to-r from-blue-50/50 to-transparent">
            <div>
              <h1 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-700 to-indigo-600">
                发布闲置
              </h1>
              <p className="text-slate-500 mt-1">填写物品信息，快速回血</p>
            </div>
          </div>

          <motion.div
            className="hidden sm:block absolute -top-16 -right-12 z-10"
            animate={{ y: [0, -10, 0], rotate: [0, 5, 0] }}
            transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
          >
            <LazyLottie
              animationData={paperplaneAnimation}
              loop={true}
              style={{ width: 225, height: 200 }}
            />
          </motion.div>

          <form className="p-8 space-y-8" onSubmit={handleSubmit}>
            <div className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">商品图片</label>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                {images.map((image, index) => (
                  <div
                    key={image.id}
                    className="relative aspect-square rounded-xl overflow-hidden group"
                  >
                    <img src={image.preview} alt="preview" className="w-full h-full object-cover" />
                    {image.uploading && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-xs">
                        上传中...
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => removeImage(index)}
                      className="absolute top-1 right-1 p-1 bg-black/50 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <label className="aspect-square rounded-xl border-2 border-dashed border-slate-200 flex flex-col items-center justify-center gap-2 text-slate-400 cursor-pointer hover:border-blue-500 hover:text-blue-500 hover:bg-blue-50/50 transition-all bg-slate-50/50">
                  <Upload size={24} />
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
            </div>

            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  标题 <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="品牌型号 + 关键特点"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50/50 border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  详细描述 <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={5}
                  placeholder="描述一下物品的新旧程度、入手渠道、转手原因等..."
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-slate-50/50 border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all resize-none"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  价格 <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <DollarSign size={18} />
                  </div>
                  <input
                    type="number"
                    placeholder="0.00"
                    value={price}
                    onChange={(event) => setPrice(event.target.value)}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50/50 border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">
                  原价（选填）
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <DollarSign size={18} />
                  </div>
                  <input
                    type="number"
                    placeholder="0.00"
                    value={originalPrice}
                    onChange={(event) => setOriginalPrice(event.target.value)}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50/50 border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                分类 <span className="text-red-500">*</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {categoryOptions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                      category === item
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-500/30 ring-2 ring-blue-500/20'
                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-2">
                发布地点 <span className="text-red-500">*</span>
              </label>
              <div className="relative" ref={locationDropdownRef}>
                <button
                  type="button"
                  onClick={() => setLocationOpen((open) => !open)}
                  className="w-full pl-10 pr-10 py-3 rounded-xl bg-slate-50/50 border border-slate-200 hover:border-blue-400 focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all text-left flex items-center"
                >
                  <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400">
                    <MapPin size={18} />
                  </div>
                  <span className={`flex-1 ${location ? 'text-slate-900' : 'text-slate-400'}`}>
                    {location || '选择校区/地点'}
                  </span>
                </button>
                <div className="pointer-events-none absolute inset-y-0 right-0 pr-4 flex items-center text-slate-400">
                  <ChevronDown
                    size={16}
                    className={`transition-transform ${locationOpen ? 'rotate-180' : ''}`}
                  />
                </div>
                {locationOpen && (
                  <div className="absolute z-20 mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                    {CAMPUS_OPTIONS.map((campus) => (
                      <button
                        type="button"
                        key={campus}
                        onClick={() => {
                          setLocation(campus);
                          setLocationOpen(false);
                        }}
                        className={`w-full text-left px-4 py-2.5 text-sm hover:bg-slate-50 ${location === campus ? 'text-blue-600 bg-blue-50' : 'text-slate-700'}`}
                      >
                        {campus}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {error && <div className="text-red-500 text-sm">{error}</div>}

            <div className="pt-6 flex items-center gap-4">
              <button
                type="button"
                onClick={handleClear}
                className="group flex-1 py-4 bg-slate-100 text-slate-700 font-bold hover:bg-slate-200 rounded-xl transition-all flex items-center justify-center gap-2"
              >
                <Clear
                  theme="filled"
                  size={30}
                  fill="#000000ff"
                  strokeLinecap="square"
                  className="transform transition-transform duration-200 group-hover:-translate-y-0.5"
                />
                <span className="transform transition-transform duration-200 group-hover:-translate-y-0.5">
                  清空填写
                </span>
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="group flex-[2] py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold shadow-lg shadow-blue-500/30 transition-all transform active:scale-95 disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {submitting ? (
                  '发布中...'
                ) : (
                  <>
                    <FolderUpload
                      theme="outline"
                      size={30}
                      fill="#ffffff"
                      strokeLinecap="square"
                      className="transform transition-transform duration-200 group-hover:-translate-y-0.5"
                    />
                    <span className="transform transition-transform duration-200 group-hover:-translate-y-0.5">
                      立即发布
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </div>
  );
};

export default Publish;
