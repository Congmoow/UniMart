import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ImagePlus,
  Loader2,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { createProductSchema, updateProductSchema } from '@unimart/shared';
import { fileApi } from '../api';
import { campuses } from '../lib/product-display';
import { PUBLISH_CATEGORY_ORDER, sortCategoriesByPublishOrder } from '../lib/product-categories';
import { confirmAction } from '../lib/notify';
import { handleProductImageError } from '../lib/image-fallback';
import plane from '../assets/campus/publish.webp';

export interface Listing {
  title: string;
  description: string;
  originalPrice: number | null;
  price: number;
  categoryName: string | null;
  location: string;
  images: string[];
}
type Draft = Omit<Listing, 'price' | 'originalPrice'> & { price: string; originalPrice: string };
type Photo = { id: string; url: string; file?: File; failed?: boolean };
type Props = {
  categories: { name: string }[];
  initial?: Listing;
  preset?: string;
  draftKey?: string;
  onSave: (listing: Listing) => Promise<void>;
  onCancel?: () => void;
  onBusy?: (busy: boolean) => void;
};

function initialDraft({ initial, preset, draftKey }: Props): Draft {
  const data = {
    title: preset?.slice(0, 200) ?? initial?.title ?? '',
    description: initial?.description ?? '',
    originalPrice: initial?.originalPrice?.toString() ?? '',
    price: initial?.price.toString() ?? '',
    location: initial?.location ?? '',
    categoryName: initial?.categoryName ?? '',
    images: initial?.images ?? [],
  };
  if (draftKey) {
    try {
      const value = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      if (
        value &&
        ['title', 'description', 'price', 'originalPrice', 'location', 'categoryName'].every(
          (k) => typeof value[k] === 'string',
        ) &&
        Array.isArray(value.images) &&
        value.images.every((image: unknown) => typeof image === 'string')
      )
        return value;
    } catch {
      /* 隐私模式下仍可直接发布 */
    }
  }
  return data;
}

export default function ListingEditor(props: Props) {
  const { initial, draftKey, categories, onSave, onCancel, onBusy } = props;
  const [start] = useState(() => initialDraft(props));
  const [fields, setFields] = useState(start);
  const [photos, setPhotos] = useState<Photo[]>(() =>
    start.images.map((url, i) => ({ url, id: 'old' + i })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [restored, setRestored] = useState(
    !!draftKey &&
      (start.title !== props.preset || !props.preset) &&
      Object.values(start).some((v) => v && v.length),
  );
  const file = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const errRef = useRef<HTMLDivElement>(null);
  const options = sortCategoriesByPublishOrder(
    categories.length ? categories : PUBLISH_CATEGORY_ORDER.map((name) => ({ name })),
  );
  const uploading = photos.some((p) => p.file && !p.failed);
  const change = (key: keyof Omit<Draft, 'images'>, value: string) => {
    setFields((previous) => ({ ...previous, [key]: value }));
    setError('');
  };
  useEffect(() => {
    if (!draftKey) return;
    const data = { ...fields, images: photos.map((p) => p.url).filter(Boolean) };
    try {
      if (Object.values(data).some((v) => v && v.length))
        sessionStorage.setItem(draftKey, JSON.stringify(data));
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* 本地缓存不可用不影响提交 */
    }
  }, [fields, photos, draftKey]);
  useEffect(() => {
    if (error) errRef.current?.focus();
  }, [error]);
  const upload = async (id: string, image: File) => {
    setError('');
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, failed: false } : p)));
    try {
      const res = await fileApi.uploadImage(image, 'product');
      if (!res.success || !res.data?.url) throw Error();
      setPhotos((prev) => prev.map((p) => (p.id === id ? { id, url: res.data.url } : p)));
    } catch {
      setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, failed: true } : p)));
    }
  };
  const clear = async () => {
    if (
      !(await confirmAction({
        title: '清空本次填写？',
        description: '标题、图片和价格等内容将一起从草稿中移除。',
        confirmText: '清空',
        tone: 'danger',
      }))
    )
      return;
    setFields({
      title: '',
      description: '',
      location: '',
      categoryName: '',
      price: '',
      originalPrice: '',
      images: [],
    });
    setPhotos([]);
    setRestored(false);
    setError('');
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || uploading) return;
    if (photos.some((p) => p.failed)) {
      setError('请重试或移除上传失败的图片');
      return;
    }
    const data = {
      ...fields,
      title: fields.title.trim(),
      description: fields.description.trim(),
      price: Number(fields.price),
      originalPrice: fields.originalPrice ? Number(fields.originalPrice) : null,
      images: photos.map((p) => p.url),
    };
    const parsed = (initial ? updateProductSchema : createProductSchema).safeParse(data);
    if (!data.title || !data.location || !parsed.success || (!initial && !data.categoryName)) {
      setError(
        !data.title
          ? '请输入商品标题'
          : !data.location
            ? '请选择交易校区'
            : !data.categoryName
              ? '请选择商品分类'
              : !parsed.success
                ? parsed.error.issues[0].message
                : '请检查商品信息',
      );
      return;
    }
    setError('');
    setBusy(true);
    onBusy?.(true);
    try {
      await onSave({ ...data, categoryName: data.categoryName || null });
      if (draftKey)
        try {
          sessionStorage.removeItem(draftKey);
        } catch {
          /* 仅清理本次草稿 */
        }
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败，请稍后重试');
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  };
  return (
    <form className={initial ? 'listing-editor editing' : 'listing-editor'} onSubmit={submit}>
      <div className="listing-fields paper sheet-pad">
        {restored && (
          <div role="status" className="hint mb-4 flex-wrap">
            <span>已恢复这个标签页中上次填写的内容。</span>
            {props.preset && props.preset !== fields.title && (
              <button
                className="text-action"
                type="button"
                onClick={() => {
                  change('title', props.preset!.slice(0, 200));
                  setRestored(false);
                }}
              >
                改用首页填写的标题
              </button>
            )}
          </div>
        )}
        <section>
          <div className="section-heading">
            <h2>商品图片</h2>
            <span className="text-xs text-ink-muted">
              {photos.length ? '点击星标更换封面' : '首张图作为封面'}
            </span>
          </div>
          <div className="photo-grid">
            {photos.map((photo, i) => (
              <div key={photo.id} className="edit-photo">
                {photo.url ? (
                  <img
                    src={photo.url}
                    alt={'商品图 ' + (i + 1)}
                    onError={handleProductImageError}
                  />
                ) : photo.failed ? (
                  <button type="button" onClick={() => void upload(photo.id, photo.file!)}>
                    上传失败，重试
                  </button>
                ) : (
                  <Loader2 aria-label="上传中" className="animate-spin text-accent-600" />
                )}
                <button
                  type="button"
                  className="remove-photo"
                  aria-label={'删除图片 ' + (i + 1)}
                  onClick={() => {
                    setError('');
                    setPhotos((ps) => ps.filter((p) => p.id !== photo.id));
                  }}
                >
                  <Trash2 size={15} />
                </button>
                {photo.url && (
                  <button
                    className="make-cover"
                    type="button"
                    aria-label={i ? '设为封面' : '当前封面'}
                    onClick={() =>
                      setPhotos((ps) => [photo, ...ps.filter((p) => p.id !== photo.id)])
                    }
                  >
                    {i ? <Star size={15} /> : '封面'}
                  </button>
                )}
              </div>
            ))}
            <button className="add-photo" type="button" onClick={() => file.current?.click()}>
              <ImagePlus size={24} />
              上传图片
            </button>
            <input
              ref={file}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                for (const item of Array.from(e.target.files ?? [])) {
                  const id = 'new' + nextId.current++;
                  setPhotos((old) => [...old, { id, file: item, url: '' }]);
                  void upload(id, item);
                }
                e.target.value = '';
              }}
            />
          </div>
          <p className="field-note">拍下全貌、配件和使用痕迹，方便买家了解成色。</p>
        </section>
        <section className="grid gap-5">
          <label>
            <span className="field-label">商品标题</span>
            <input
              className="um-input"
              maxLength={200}
              value={fields.title}
              placeholder="品牌、型号和成色，例如九成新蓝牙耳机"
              onChange={(e) => change('title', e.target.value)}
            />
          </label>
          <label>
            <span className="field-label">
              商品描述{' '}
              <small className="ml-auto text-ink-muted">{fields.description.length} / 5000</small>
            </span>
            <textarea
              className="um-input"
              rows={5}
              maxLength={5000}
              value={fields.description}
              onChange={(e) => change('description', e.target.value)}
              placeholder="写一下使用时间、瑕疵、配件和转手原因"
            />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label>
              <span className="field-label">售价（元）</span>
              <input
                className="um-input"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={fields.price}
                onChange={(e) => change('price', e.target.value)}
              />
            </label>
            <label>
              <span className="field-label">原价（选填）</span>
              <input
                className="um-input"
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0.00"
                value={fields.originalPrice}
                onChange={(e) => change('originalPrice', e.target.value)}
              />
            </label>
          </div>
        </section>
        <section className="grid gap-5">
          <div>
            <h3 className="field-label">商品分类</h3>
            {initial && (
              <button
                type="button"
                className="action justify-between w-full"
                onClick={() => setOpen(!open)}
                aria-expanded={open}
              >
                {fields.categoryName || '选择分类'}
                <ChevronDown size={16} />
              </button>
            )}
            {(!initial || open) && (
              <div className="option-list">
                {options.map((c) => (
                  <button
                    type="button"
                    key={c.name}
                    aria-pressed={fields.categoryName === c.name}
                    onClick={() => {
                      change('categoryName', c.name);
                      setOpen(false);
                    }}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <h3 className="field-label">交易校区</h3>
            <div className="option-list">
              {[...new Set([...campuses, initial?.location])].map(
                (c) =>
                  c && (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={fields.location === c}
                      onClick={() => change('location', c)}
                    >
                      {fields.location === c && <Check size={15} />}
                      {c}
                    </button>
                  ),
              )}
            </div>
          </div>
        </section>
      </div>
      <aside className={initial ? 'edit-actions' : 'paper sheet-pad listing-preview'}>
        {!initial && (
          <>
            <div className="section-heading">
              <h2>发布预览</h2>
              <img src={plane} alt="" className="campus-flight h-12 w-16 object-contain" />
            </div>
            <div className="listing-sample">
              {photos[0]?.url ? (
                <img src={photos[0].url} alt="封面预览" onError={handleProductImageError} />
              ) : (
                <span>
                  <ImagePlus size={32} />
                  添加图片后可预览封面
                </span>
              )}
              <h3>{fields.title || '商品标题'}</h3>
              <strong className="price">¥{fields.price || '0.00'}</strong>
              <p className="field-note">
                {fields.categoryName || '未选分类'} · {fields.location || '未选校区'}
              </p>
            </div>
          </>
        )}
        {error && (
          <div tabIndex={-1} ref={errRef} role="alert" className="hint error mb-3">
            {error}
          </div>
        )}
        <div className="flex gap-3">
          {initial ? (
            <button type="button" className="action" disabled={busy} onClick={onCancel}>
              取消
            </button>
          ) : (
            <button type="button" className="action" disabled={busy} onClick={() => void clear()}>
              <RotateCcw size={16} />
              清空填写
            </button>
          )}
          <button className="action primary flex-1" type="submit" disabled={uploading || busy}>
            {busy ? '提交中…' : uploading ? '上传中…' : initial ? '保存修改' : '立即发布'}
            <ArrowRight size={16} />
          </button>
        </div>
      </aside>
    </form>
  );
}
