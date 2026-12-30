-- 保证一件商品最多有一笔进行中的交易，并保存订单履约联系信息。
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "contact_name" VARCHAR(100),
  ADD COLUMN IF NOT EXISTS "contact_phone" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "remark" TEXT;

DO $$
DECLARE
  duplicate_count BIGINT;
BEGIN
  SELECT COUNT(*) INTO duplicate_count
  FROM (
    SELECT product_id
    FROM "orders"
    WHERE status IN ('PENDING', 'SHIPPED')
    GROUP BY product_id
    HAVING COUNT(*) > 1
  ) duplicates;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION
      '无法建立进行中订单唯一约束：% 个商品存在重复活动订单，请先处理后重试迁移',
      duplicate_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "uk_orders_one_active_product"
  ON "orders"("product_id")
  WHERE "status" IN ('PENDING', 'SHIPPED');
