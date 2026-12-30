import { useState } from 'react';
import type { AdminProductListItem } from '@unimart/shared';
import { adminApi } from '../../api';
import { handleProductImageError, PRODUCT_IMAGE_FALLBACK } from '../../lib/image-fallback';
import { productState } from '../../lib/product-display';
import { Modal } from '../Surface';
import {
  AdminBlock,
  AdminDialog,
  date,
  formatCurrency,
  unwrap,
  useAdminPage,
  type AdminToast,
} from './shared';

function pictures(product: AdminProductListItem) {
  return product.images?.length ? product.images : [product.imageUrl || PRODUCT_IMAGE_FALLBACK];
}

export function AdminProductsTab({
  toast,
  searchKeyword,
}: {
  toast: AdminToast;
  searchKeyword: string;
}) {
  const { query, pagination, previous } = useAdminPage(
    'products',
    searchKeyword,
    adminApi.getAllProducts,
  );
  const [detail, showDetail] = useState<AdminProductListItem | null>(null);
  const [target, setTarget] = useState<AdminProductListItem | null>(null);
  return (
    <>
      <AdminBlock
        title={query.data ? `共 ${query.data.total} 件商品` : '商品列表'}
        query={query}
        empty={query.data?.total === 0}
        emptyTitle={searchKeyword ? '没找到匹配的商品' : '还没有商品'}
      >
        {(data) => (
          <>
            <table className="admin-table" aria-label="商品列表">
              <thead>
                <tr>
                  <th>商品</th>
                  <th>卖家</th>
                  <th>标价</th>
                  <th>状态</th>
                  <th>浏览量</th>
                  <th>发布时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <button className="admin-product" onClick={() => showDetail(p)}>
                        <img src={pictures(p)[0]} onError={handleProductImageError} alt="" />
                        <span>
                          <strong>{p.title}</strong>
                          <small>商品 #{p.id}</small>
                        </span>
                      </button>
                    </td>
                    <td data-label="卖家">#{p.sellerId}</td>
                    <td data-label="标价">
                      <strong>{formatCurrency(p.price)}</strong>
                    </td>
                    <td data-label="状态">
                      <span className="admin-tag" data-status={p.status}>
                        {productState(p.status)}
                      </span>
                    </td>
                    <td data-label="浏览量">{p.viewCount} 次</td>
                    <td data-label="发布时间">{date(p.createdAt)}</td>
                    <td>
                      {p.status === 'RESERVED' ? (
                        <span className="admin-protected">交易中</span>
                      ) : (
                        <button className="action danger small" onClick={() => setTarget(p)}>
                          删除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pagination}
          </>
        )}
      </AdminBlock>
      {detail && (
        <Modal wide title="商品信息" onClose={() => showDetail(null)}>
          <div className="admin-prompt">
            <h3 className="um-subtitle">{detail.title}</h3>
            <p>
              商品 #{detail.id} · 卖家 #{detail.sellerId} · {productState(detail.status)} ·{' '}
              {formatCurrency(detail.price)}
            </p>
            <p className="whitespace-pre-wrap">{detail.description || '未填写描述'}</p>
            <div className="admin-photos">
              {pictures(detail).map((src, i) => (
                <img
                  key={i}
                  alt={'商品图 ' + (i + 1)}
                  src={src}
                  onError={handleProductImageError}
                />
              ))}
            </div>
          </div>
        </Modal>
      )}
      {target && (
        <AdminDialog
          title="删除商品"
          danger
          submitLabel="确认删除"
          onClose={() => setTarget(null)}
          onSubmit={async () => {
            await unwrap(adminApi.deleteProduct(target.id));
            if (query.data?.products.length === 1) previous();
            toast.success('商品已删除');
          }}
        >
          <p>
            <strong>{target.title}</strong> · 商品 #{target.id}
          </p>
          <p>删除后将从集市和搜索结果中移除，无法在后台撤销。</p>
        </AdminDialog>
      )}
    </>
  );
}
