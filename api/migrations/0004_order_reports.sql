-- 持久化订单反馈，供用户和管理员后续查阅。
CREATE TABLE IF NOT EXISTS "order_report" (
  "id" BIGSERIAL NOT NULL,
  "order_id" BIGINT NOT NULL,
  "reporter_id" BIGINT NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_report_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_report_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "orders"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "order_report_reporter_id_fkey"
    FOREIGN KEY ("reporter_id") REFERENCES "user"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION,
  CONSTRAINT "order_report_reason_length_check"
    CHECK (char_length(btrim("reason")) BETWEEN 1 AND 1000)
);

CREATE INDEX IF NOT EXISTS "idx_order_report_order_created"
  ON "order_report"("order_id", "created_at" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "idx_order_report_created"
  ON "order_report"("created_at" DESC, "id" DESC);
