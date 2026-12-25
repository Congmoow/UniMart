-- Enforce referential integrity across core tables and add composite chat
-- indexes. Statements are written idempotently so databases adopted from the
-- legacy Prisma schema upgrade cleanly without constraint name collisions.

UPDATE "product"
SET "category_id" = NULL
WHERE "category_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "category" c WHERE c.id = "product"."category_id");

DELETE FROM "favorite" f
WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = f.user_id)
   OR NOT EXISTS (SELECT 1 FROM "product" p WHERE p.id = f.product_id);

DELETE FROM "refresh_session" rs
WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = rs.user_id);

DELETE FROM "user_profile" up
WHERE NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = up.user_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_profile_user_id_fkey') THEN
    ALTER TABLE "user_profile"
      ADD CONSTRAINT "user_profile_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refresh_session_user_id_fkey') THEN
    ALTER TABLE "refresh_session"
      ADD CONSTRAINT "refresh_session_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_seller_id_fkey') THEN
    ALTER TABLE "product"
      ADD CONSTRAINT "product_seller_id_fkey"
      FOREIGN KEY ("seller_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_category_id_fkey') THEN
    ALTER TABLE "product"
      ADD CONSTRAINT "product_category_id_fkey"
      FOREIGN KEY ("category_id") REFERENCES "category"("id")
      ON DELETE SET NULL ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_product_id_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "product"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_buyer_id_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_buyer_id_fkey"
      FOREIGN KEY ("buyer_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_seller_id_fkey') THEN
    ALTER TABLE "orders"
      ADD CONSTRAINT "orders_seller_id_fkey"
      FOREIGN KEY ("seller_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_session_product_id_fkey') THEN
    ALTER TABLE "chat_session"
      ADD CONSTRAINT "chat_session_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "product"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_session_buyer_id_fkey') THEN
    ALTER TABLE "chat_session"
      ADD CONSTRAINT "chat_session_buyer_id_fkey"
      FOREIGN KEY ("buyer_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_session_seller_id_fkey') THEN
    ALTER TABLE "chat_session"
      ADD CONSTRAINT "chat_session_seller_id_fkey"
      FOREIGN KEY ("seller_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_message_sender_id_fkey') THEN
    ALTER TABLE "chat_message"
      ADD CONSTRAINT "chat_message_sender_id_fkey"
      FOREIGN KEY ("sender_id") REFERENCES "user"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorite_user_id_fkey') THEN
    ALTER TABLE "favorite"
      ADD CONSTRAINT "favorite_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'favorite_product_id_fkey') THEN
    ALTER TABLE "favorite"
      ADD CONSTRAINT "favorite_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "product"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "idx_chat_message_session_created"
  ON "chat_message"("session_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "idx_chat_session_buyer_updated"
  ON "chat_session"("buyer_id", "updated_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_chat_session_seller_updated"
  ON "chat_session"("seller_id", "updated_at" DESC);
