import { routeId } from '../lib/route-id';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, MapPin, ShieldCheck, Store, Truck } from 'lucide-react';
import { createOrderSchema } from '@unimart/shared';
import Navbar from '../components/Navbar';
import { Back, Notice, PageHeading } from '../components/Surface';
import { orderApi, productApi, userApi } from '../api';
import { useAuthSession } from '../lib/auth';
import { appQueryClient, queryKeys } from '../lib/queryClient';
import { getDisplayAvatar, getUserDisplayName } from '../lib/user-display';
import {
  handleAvatarError,
  handleProductImageError,
  PRODUCT_IMAGE_FALLBACK,
} from '../lib/image-fallback';
import { productState } from '../lib/product-display';

export default function Checkout() {
  const { user } = useAuthSession();
  const { id } = useParams();
  const productId = routeId(id) ?? 0;
  const navigate = useNavigate();
  const location = useLocation();
  const [method, setMethod] = useState<'pickup' | 'delivery'>('pickup');
  const [contact, setContact] = useState({
    name: user ? getUserDisplayName(user, '') : '',
    phone: user?.profile?.phone || user?.phone || '',
    campus: user?.profile?.campus || '',
  });
  const [meet, setMeet] = useState('');
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const edited = useRef(new Set<string>());
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (uncertain) {
      result.current?.focus();
      result.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [uncertain]);
  const product = useQuery({
    queryKey: queryKeys.products.detail(productId),
    staleTime: 0,
    enabled: Number.isSafeInteger(productId) && productId > 0,
    queryFn: async () => {
      const res = await productApi.getDetail(productId);
      if (!res.success || res.data?.id !== productId) throw Error(res.message || '加载商品失败');
      return res.data;
    },
  });
  useEffect(() => {
    let stale = false;
    if (user?.id)
      void userApi
        .getProfile(user.id)
        .then((res) => {
          if (stale || !res.success || !res.data) return;
          const profile = res.data;
          const campus =
            profile.profile?.campus ||
            ('campus' in profile && typeof profile.campus === 'string' ? profile.campus : '');
          setContact((old) => ({
            name: edited.current.has('name') ? old.name : getUserDisplayName(profile, old.name),
            phone: edited.current.has('phone')
              ? old.phone
              : profile.profile?.phone || profile.phone || old.phone,
            campus: campus || old.campus,
          }));
        })
        .catch(() => {});
    return () => {
      stale = true;
    };
  }, [user?.id]);
  const item = product.data;
  const place = method === 'pickup' ? item?.location : contact.campus;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (
      !item ||
      busy ||
      uncertain ||
      product.isFetching ||
      !user ||
      item.status !== 'ON_SALE' ||
      item.sellerId === user.id
    )
      return;
    const parsed = createOrderSchema.safeParse({
      productId: item.id,
      contactName: contact.name,
      contactPhone: contact.phone,
      meetLocation: meet.trim() || place || '校内，具体地点请在聊天中确认',
      remark: `tradeMethod=${method};paymentMethod=offline`,
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const key = String(issue.path[0]);
      setInvalid(key);
      setError(issue.message);
      const field = e.currentTarget.elements.namedItem(key) as HTMLInputElement | null;
      field?.focus();
      field?.scrollIntoView?.({ block: 'center' });
      return;
    }
    setInvalid('');
    setError('');
    setBusy(true);
    try {
      const res = await orderApi.create(parsed.data);
      if (!res.success) {
        setError(res.message || '订单未能提交，请稍后重试');
        return;
      }
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.products.all });
      if (res.data?.id) navigate('/order-success?orderId=' + res.data.id, { replace: true });
      else setUncertain(true);
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.favorites.all });
    } catch (reason) {
      if (reason && typeof reason === 'object' && 'response' in reason && reason.response) {
        const response = reason.response as { data?: { message?: string }; status?: number };
        if (response.status && response.status < 500) {
          setError(response.data?.message || '未能下单，请核对商品状态和联系信息');
          return;
        }
      }
      void appQueryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      setUncertain(true);
    } finally {
      setBusy(false);
    }
  };
  const update = (key: 'phone' | 'name', value: string) => {
    edited.current.add(key);
    setContact((now) => ({ ...now, [key]: value }));
    setInvalid('');
    setError('');
  };
  return (
    <div className="um-shell">
      <Navbar />
      <main className="page-width page-main narrow checkout-page">
        <Back
          goBack={!!productId && location.state?.fromProduct === productId}
          to={productId ? '/product/' + productId : '/market'}
        >
          {productId ? '返回商品' : '返回集市'}
        </Back>
        <PageHeading title="确认订单" subtitle="核对商品和联系方式，线下验货后再付款。" />
        {product.isLoading ? (
          <Notice title="正在核对商品" busy />
        ) : !item || product.isError ? (
          <Notice
            title="暂时无法确认商品"
            error
            retry={productId ? () => void product.refetch() : undefined}
          >
            请检查商品链接或稍后重试。
          </Notice>
        ) : item.status !== 'ON_SALE' || item.sellerId === user?.id ? (
          <Notice
            title={
              item.sellerId === user?.id ? '这是你发布的商品' : '商品' + productState(item.status)
            }
            action={
              <Link to="/market" className="action primary">
                返回集市
              </Link>
            }
          >
            当前无法下单。
          </Notice>
        ) : (
          <form className="checkout-layout" onSubmit={submit} noValidate>
            <div className="paper checkout-fields">
              <section>
                <h2>交易商品</h2>
                <Link className="purchase-line" to={'/product/' + item.id}>
                  <img
                    alt=""
                    src={item.images[0]?.url || PRODUCT_IMAGE_FALLBACK}
                    onError={handleProductImageError}
                  />
                  <div>
                    <h3>{item.title}</h3>
                    <span>
                      <MapPin size={15} />
                      {item.location || '校内'}
                    </span>
                    <span>
                      <img
                        src={getDisplayAvatar(item.seller, item.sellerId)}
                        alt=""
                        onError={handleAvatarError}
                      />
                      卖家 · {getUserDisplayName(item.seller)}
                    </span>
                  </div>
                  <b className="price">¥{item.price}</b>
                </Link>
              </section>
              <section>
                <h2>联系方式</h2>
                <p className="mb-4 text-sm text-ink-muted">
                  提交后，卖家可在订单和会话中查看。这里的修改只用于本单。
                </p>
                <div className="contact-grid">
                  <label>
                    <span className="field-label">联系人</span>
                    <input
                      className="um-input"
                      name="contactName"
                      autoComplete="name"
                      value={contact.name}
                      placeholder="填写姓名或称呼"
                      onChange={(e) => update('name', e.target.value)}
                      maxLength={50}
                      aria-invalid={invalid === 'contactName'}
                    />
                    {invalid === 'contactName' && <small role="alert">{error}</small>}
                  </label>
                  <label>
                    <span className="field-label">联系电话</span>
                    <input
                      className="um-input"
                      type="tel"
                      name="contactPhone"
                      autoComplete="tel"
                      inputMode="tel"
                      value={contact.phone}
                      onChange={(e) => update('phone', e.target.value)}
                      placeholder="输入 11 位手机号"
                      aria-invalid={invalid === 'contactPhone'}
                    />
                    {invalid === 'contactPhone' && <small role="alert">{error}</small>}
                  </label>
                </div>
              </section>
              <section>
                <h2>交接方式</h2>
                <div className="trade-options">
                  {(['pickup', 'delivery'] as const).map((key) => {
                    const Icon = key === 'pickup' ? Store : Truck;
                    return (
                      <label key={key}>
                        <input
                          type="radio"
                          name="method"
                          value={key}
                          checked={method === key}
                          onChange={() => {
                            setMethod(key);
                            setMeet('');
                          }}
                        />
                        <Icon size={22} />
                        <span>
                          <strong>{key === 'pickup' ? '线下自提' : '送货上门'}</strong>
                          <small>
                            {key === 'pickup' ? '到约定地点见面' : '先和卖家确认能否送达'}
                          </small>
                        </span>
                        <CheckCircle2 size={18} />
                      </label>
                    );
                  })}
                </div>
                <label>
                  <span className="field-label">交接地点</span>
                  <input
                    name="meetLocation"
                    className="um-input"
                    maxLength={100}
                    value={meet}
                    placeholder={place || '具体地点可稍后商量'}
                    onChange={(e) => setMeet(e.target.value)}
                  />
                </label>
                <p className="field-note">建议选择教学楼、食堂或图书馆等公共区域。</p>
              </section>
            </div>
            <aside className="paper sheet-pad order-summary">
              <h2 className="um-subtitle">核对金额</h2>
              <dl className="key-values">
                <div>
                  <dt>商品金额</dt>
                  <dd>¥{item.price}</dd>
                </div>
                <div>
                  <dt>交接方式</dt>
                  <dd>{method === 'pickup' ? '线下自提' : '送货上门'}</dd>
                </div>
                <div>
                  <dt>支付方式</dt>
                  <dd>线下当面支付</dd>
                </div>
              </dl>
              <div className="hint">
                <ShieldCheck size={18} />
                提交订单不会扣款，请当面检查商品后再付款。
              </div>
              {uncertain ? (
                <div className="hint warm mt-5 flex-col" ref={result} tabIndex={-1} role="alert">
                  暂时无法核实结果，请先查看订单，避免重复提交。
                  <Link to="/my-orders" className="text-action">
                    去我的订单核对
                  </Link>
                </div>
              ) : (
                <div className="checkout-submit">
                  {error && !invalid && (
                    <p role="alert" className="text-sm text-rose-700">
                      {error}
                    </p>
                  )}
                  <div>
                    <span>当面应付</span>
                    <strong className="price">¥{item.price}</strong>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || product.isFetching}
                    className="action primary big"
                  >
                    {busy ? '正在提交…' : '提交订单'}
                    <ArrowRight size={18} />
                  </button>
                </div>
              )}
            </aside>
          </form>
        )}
      </main>
    </div>
  );
}
