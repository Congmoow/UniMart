import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Upload, Trash2, Save, Loader2, ChevronDown } from 'lucide-react';
import { updateProductSchema } from '@unimart/shared';
import { fileApi } from '../api';
import { notify } from '../lib/notify';
import { PUBLISH_CATEGORY_ORDER, sortCategoriesByPublishOrder } from '../lib/product-categories';

interface Category {
  id: number;
  name: string;
  icon?: string;
}

type ProductImageValue =
  | string
  | {
      url?: string;
    };

interface Product {
  id: number;
  title: string;
  description: string;
  price: number;
  originalPrice?: number | null;
  categoryName?: string;
  category?: Category | null;
  location?: string;
  images: ProductImageValue[];
}

interface EditProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  categories: Category[];
  onSave: (data: {
    title: string;
    description: string;
    price: number;
    originalPrice: number | null;
    categoryName: string | null;
    location: string;
    images: string[];
  }) => Promise<void>;
}

interface FormData {
  title: string;
  description: string;
  price: string;
  originalPrice: string;
  categoryName: string;
  location: string;
  images: string[];
}

// 商品编辑弹窗：用于修改已发布商品的标题、价格、分类、图片等信息
const CAMPUS_OPTIONS = ['下沙校区', '南浔校区'];
const EditProductModal: React.FC<EditProductModalProps> = ({
  isOpen,
  onClose,
  product,
  categories,
  onSave,
}) => {
  const [formData, setFormData] = useState<FormData>({
    title: '',
    description: '',
    price: '',
    originalPrice: '',
    categoryName: '',
    location: '',
    images: [],
  });
  const [loading, setLoading] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const campusDropdownRef = useRef<HTMLDivElement>(null);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);
  const [campusOpen, setCampusOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const categoryOptions = sortCategoriesByPublishOrder(
    categories.length > 0
      ? categories
      : PUBLISH_CATEGORY_ORDER.map((name, index) => ({ id: index + 1, name })),
  );

  useEffect(() => {
    if (product && isOpen) {
      const normalizedImages = (product.images || []).flatMap((image) => {
        if (typeof image === 'string') {
          return image ? [image] : [];
        }

        return image?.url ? [image.url] : [];
      });
      const initLocation =
        product.location && CAMPUS_OPTIONS.includes(product.location) ? product.location : '';
      setFormData({
        title: product.title || '',
        description: product.description || '',
        price: product.price?.toString() || '',
        originalPrice: product.originalPrice?.toString() || '',
        categoryName: product.categoryName || product.category?.name || '',
        location: initLocation,
        images: normalizedImages,
      });
      setImageUrls(normalizedImages);
    }
  }, [product, isOpen]);

  useEffect(() => {
    if (!campusOpen && !categoryOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (campusDropdownRef.current && !campusDropdownRef.current.contains(event.target as Node)) {
        setCampusOpen(false);
      }
      if (
        categoryDropdownRef.current &&
        !categoryDropdownRef.current.contains(event.target as Node)
      ) {
        setCategoryOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [campusOpen, categoryOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      notify.warning('请输入商品标题');
      return;
    }
    if (!formData.price || parseFloat(formData.price) <= 0) {
      notify.warning('请输入有效的价格');
      return;
    }
    if (!formData.location) {
      notify.warning('请选择发布地点');
      return;
    }

    const payload = {
      title: formData.title.trim(),
      description: formData.description.trim(),
      price: parseFloat(formData.price),
      originalPrice: formData.originalPrice ? parseFloat(formData.originalPrice) : null,
      categoryName: formData.categoryName || null,
      location: formData.location,
      images: imageUrls,
    };

    const parsed = updateProductSchema.safeParse(payload);
    if (!parsed.success) {
      notify.warning(parsed.error.issues[0]?.message || '请检查商品信息');
      return;
    }

    setLoading(true);
    try {
      await onSave(payload);
      onClose();
    } catch {
      notify.error('更新失败，请重试');
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveImage = (index: number) => {
    setImageUrls(imageUrls.filter((_, i) => i !== index));
  };

  const handleUploadClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    setUploading(true);
    try {
      const res = await fileApi.uploadImage(file, 'product');
      if (res.success && res.data) {
        const imageUrl = res.data.url || (res.data as any).path || res.data;
        if (imageUrl) {
          setImageUrls((prev) => [...prev, imageUrl]);
        } else {
          notify.error('上传成功但未返回图片地址');
        }
      } else {
        notify.error(res.message || '上传图片失败');
      }
    } catch (error) {
      console.error('上传图片失败', error);
      notify.error('上传图片失败，请稍后重试');
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-ink/45 backdrop-blur-sm z-50"
          />

          <div className="fixed inset-0 z-50 flex items-center justify-center px-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              className="w-full max-w-3xl max-h-[85vh] bg-surface border border-line rounded-3xl shadow-modal overflow-hidden pointer-events-auto flex flex-col"
            >
              {/* Header */}
              <div className="shrink-0 px-6 py-5 border-b border-line flex items-center justify-between bg-canvas/70">
                <div>
                  <h2 className="text-lg font-bold text-ink">编辑商品信息</h2>
                  <p className="text-xs text-ink-muted mt-0.5">更新标题、价格、分类或实物照片</p>
                </div>
                <button
                  type="button"
                  aria-label="关闭编辑弹窗"
                  onClick={onClose}
                  className="w-9 h-9 flex items-center justify-center hover:bg-sand rounded-full text-ink-secondary hover:text-ink transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Form Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-6">
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* 基本信息 */}
                  <div className="space-y-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent-500" />
                      基本信息
                    </h3>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          商品标题 <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={formData.title}
                          onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                          className="um-input px-4 py-2.5"
                          placeholder="请输入商品标题"
                          maxLength={100}
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          商品描述
                        </label>
                        <textarea
                          value={formData.description}
                          onChange={(e) =>
                            setFormData({ ...formData, description: e.target.value })
                          }
                          className="um-input px-4 py-2.5 resize-none"
                          rows={4}
                          placeholder="详细描述你的商品..."
                          maxLength={500}
                        />
                        <p className="text-xs text-ink-muted mt-1 text-right tabular-nums">
                          {formData.description.length}/500
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* 价格信息 */}
                  <div className="space-y-4 pt-4 border-t border-line">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      价格信息
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          售价 <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted font-medium">
                            ¥
                          </span>
                          <input
                            type="number"
                            value={formData.price}
                            onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                            className="um-input pl-9 pr-4 py-2.5 tabular-nums"
                            placeholder="0.00"
                            min="0"
                            step="0.01"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          原价（选填）
                        </label>
                        <div className="relative">
                          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted font-medium">
                            ¥
                          </span>
                          <input
                            type="number"
                            value={formData.originalPrice}
                            onChange={(e) =>
                              setFormData({ ...formData, originalPrice: e.target.value })
                            }
                            className="um-input pl-9 pr-4 py-2.5 tabular-nums"
                            placeholder="0.00"
                            min="0"
                            step="0.01"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 分类和位置 */}
                  <div className="space-y-4 pt-4 border-t border-line">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-campus-500" />
                      分类与校区
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          商品分类
                        </label>
                        <div className="relative" ref={categoryDropdownRef}>
                          <button
                            type="button"
                            onClick={() => setCategoryOpen((open) => !open)}
                            className="w-full px-4 py-2.5 border border-line rounded-xl bg-canvas text-left text-sm flex items-center justify-between gap-2 hover:border-line-strong focus:outline-none focus:bg-surface focus:border-ink transition-all"
                          >
                            <span className={formData.categoryName ? 'text-ink' : 'text-ink-faint'}>
                              {formData.categoryName || '选择分类'}
                            </span>
                            <ChevronDown
                              size={16}
                              className={`text-ink-muted transition-transform ${categoryOpen ? 'rotate-180' : ''}`}
                            />
                          </button>
                          {categoryOpen && (
                            <div className="absolute z-20 mt-1.5 w-full bg-surface border border-line rounded-xl shadow-popover py-1 max-h-56 overflow-auto">
                              {categoryOptions.map((category) => (
                                <button
                                  type="button"
                                  key={category.id}
                                  onClick={() => {
                                    setFormData((prev) => ({
                                      ...prev,
                                      categoryName: category.name,
                                    }));
                                    setCategoryOpen(false);
                                  }}
                                  className={`w-full text-left px-4 py-2 text-sm hover:bg-canvas transition-colors ${
                                    formData.categoryName === category.name
                                      ? 'text-accent-600 bg-accent-50 font-medium'
                                      : 'text-ink-secondary'
                                  }`}
                                >
                                  {category.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                          发布地点 <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative" ref={campusDropdownRef}>
                          <button
                            type="button"
                            onClick={() => setCampusOpen((open) => !open)}
                            className="w-full px-4 py-2.5 border border-line rounded-xl bg-canvas text-left text-sm flex items-center justify-between gap-2 hover:border-line-strong focus:outline-none focus:bg-surface focus:border-ink transition-all"
                          >
                            <span className={formData.location ? 'text-ink' : 'text-ink-faint'}>
                              {formData.location || '请选择校区'}
                            </span>
                            <ChevronDown
                              size={16}
                              className={`text-ink-muted transition-transform ${campusOpen ? 'rotate-180' : ''}`}
                            />
                          </button>
                          {campusOpen && (
                            <div className="absolute z-20 mt-1.5 w-full bg-surface border border-line rounded-xl shadow-popover py-1">
                              {CAMPUS_OPTIONS.map((campus) => (
                                <button
                                  type="button"
                                  key={campus}
                                  onClick={() => {
                                    setFormData((prev) => ({ ...prev, location: campus }));
                                    setCampusOpen(false);
                                  }}
                                  className={`w-full text-left px-4 py-2 text-sm hover:bg-canvas transition-colors ${
                                    formData.location === campus
                                      ? 'text-accent-600 bg-accent-50 font-medium'
                                      : 'text-ink-secondary'
                                  }`}
                                >
                                  {campus}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 图片管理 */}
                  <div className="space-y-4 pt-4 border-t border-line">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-ink" />
                      商品图片
                    </h3>

                    {imageUrls.length > 0 && (
                      <div className="grid grid-cols-3 gap-3">
                        {imageUrls.map((url, index) => (
                          <div key={index} className="relative group rounded-xl overflow-hidden">
                            <img
                              src={url}
                              alt={`商品图 ${index + 1}`}
                              className="w-full h-32 object-cover rounded-xl border border-line"
                            />
                            <button
                              type="button"
                              aria-label={`删除图片 ${index + 1}`}
                              onClick={() => handleRemoveImage(index)}
                              className="absolute top-2 right-2 p-1.5 bg-ink/80 hover:bg-rose-600 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all shadow-sm"
                            >
                              <Trash2 size={13} />
                            </button>
                            {index === 0 && (
                              <span className="absolute bottom-2 left-2 px-2 py-0.5 bg-ink/85 text-white text-[11px] font-medium rounded-full">
                                主图
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        disabled={uploading}
                        className="px-4 py-2.5 bg-canvas hover:bg-sand border border-line text-ink rounded-full text-sm font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {uploading ? (
                          <>
                            <Loader2 size={16} className="animate-spin" />
                            上传中...
                          </>
                        ) : (
                          <>
                            <Upload size={16} />
                            上传图片
                          </>
                        )}
                      </button>
                      <input
                        type="file"
                        accept="image/*"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </div>
                  </div>
                </form>
              </div>

              {/* Footer */}
              <div className="shrink-0 px-6 py-4 border-t border-line flex items-center justify-end gap-3 bg-canvas/70">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 border border-line bg-surface text-ink-secondary rounded-full hover:bg-sand hover:text-ink transition-colors text-sm font-medium"
                  disabled={loading}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  className="px-6 py-2.5 bg-accent-500 hover:bg-accent-600 text-white rounded-full transition-colors text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                  disabled={loading}
                >
                  {loading ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      保存中...
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      保存修改
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
};

export default EditProductModal;
