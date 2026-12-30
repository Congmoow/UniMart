import { useState } from 'react';
import { Modal } from './Surface';
import ListingEditor from './ListingEditor';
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

export default function EditProductModal({
  isOpen,
  product,
  categories,
  onClose,
  onSave,
}: EditProductModalProps) {
  const [busy, setBusy] = useState(false);
  if (!isOpen || !product) return null;
  return (
    <Modal title="编辑商品" wide locked={busy} onClose={onClose}>
      <ListingEditor
        key={product.id}
        initial={{
          title: product.title,
          description: product.description,
          price: product.price,
          originalPrice: product.originalPrice ?? null,
          categoryName: product.categoryName || product.category?.name || '',
          location: product.location || '',
          images: (product.images ?? [])
            .map((image) => (typeof image === 'string' ? image : image.url || ''))
            .filter(Boolean),
        }}
        categories={categories}
        onBusy={setBusy}
        onSave={async (data) => {
          await onSave(data);
          onClose();
        }}
        onCancel={onClose}
      />
    </Modal>
  );
}
