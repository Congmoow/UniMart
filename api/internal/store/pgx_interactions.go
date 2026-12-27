package store

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// OrderReport 是订单当事人提交的持久化反馈记录。
type OrderReport struct {
	ID         int64
	OrderID    int64
	OrderNo    string
	ReporterID int64
	Reason     string
	CreatedAt  time.Time
}

// GetChatSessionForUser 仅允许会话成员读取会话详情。
func (s *PgxStore) GetChatSessionForUser(ctx context.Context, userID, sessionID int64) (ChatSession, error) {
	session, err := s.sessionForUser(ctx, userID, sessionID)
	if err != nil {
		return ChatSession{}, err
	}
	sessions := []ChatSession{session}
	if err = s.hydrateChatSessions(ctx, userID, sessions); err != nil {
		return ChatSession{}, err
	}
	return sessions[0], nil
}

// StartOrderChatSession 从订单解析双方，避免卖家误建成买家视角的其他商品会话。
func (s *PgxStore) StartOrderChatSession(ctx context.Context, userID, orderID int64) (ChatSession, error) {
	var productID, buyerID, sellerID int64
	err := s.pool.QueryRow(ctx, `
		SELECT product_id, buyer_id, seller_id
		FROM orders
		WHERE id = $1`, orderID).Scan(&productID, &buyerID, &sellerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ChatSession{}, &DomainError{Status: 404, Message: "订单不存在"}
	}
	if err != nil {
		return ChatSession{}, err
	}
	if userID != buyerID && userID != sellerID {
		return ChatSession{}, &DomainError{Status: 403, Message: "无权联系此订单参与者"}
	}

	now := time.Now()
	session, err := scanChatSession(s.pool.QueryRow(ctx, `
		INSERT INTO chat_session (product_id, buyer_id, seller_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $4)
		ON CONFLICT (product_id, buyer_id, seller_id) DO UPDATE SET updated_at = EXCLUDED.updated_at
		RETURNING `+chatSessionColumns, productID, buyerID, sellerID, now))
	if err != nil {
		return ChatSession{}, err
	}
	return s.GetChatSessionForUser(ctx, userID, session.ID)
}

// CreateOrderReport 校验订单归属后持久化裁剪后的反馈。
func (s *PgxStore) CreateOrderReport(ctx context.Context, orderID, reporterID int64, reason string) (OrderReport, error) {
	reason = strings.TrimSpace(reason)
	if len(reason) == 0 || len([]rune(reason)) > 1000 {
		return OrderReport{}, &DomainError{Status: 400, Message: "反馈内容长度必须为 1 到 1000 个字符"}
	}
	var report OrderReport
	err := s.pool.QueryRow(ctx, `
		WITH inserted AS (
			INSERT INTO order_report (order_id, reporter_id, reason)
			SELECT id, $2, $3
			FROM orders
			WHERE id = $1 AND (buyer_id = $2 OR seller_id = $2)
			RETURNING id, order_id, reporter_id, reason, created_at
		)
		SELECT i.id, i.order_id, o.order_no, i.reporter_id, i.reason, i.created_at
		FROM inserted i
		JOIN orders o ON o.id = i.order_id`, orderID, reporterID, reason).
		Scan(&report.ID, &report.OrderID, &report.OrderNo, &report.ReporterID, &report.Reason, &report.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		var exists bool
		if checkErr := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM orders WHERE id = $1)`, orderID).Scan(&exists); checkErr != nil {
			return OrderReport{}, checkErr
		}
		if !exists {
			return OrderReport{}, &DomainError{Status: 404, Message: "订单不存在"}
		}
		return OrderReport{}, &DomainError{Status: 403, Message: "无权反馈此订单"}
	}
	if err != nil {
		return OrderReport{}, err
	}
	return report, nil
}

// ListOrderReports 按稳定顺序分页返回管理员可见的反馈记录。
func (s *PgxStore) ListOrderReports(ctx context.Context, keyword string, page, size int) ([]OrderReport, int64, error) {
	if page < 1 {
		page = 1
	}
	if size <= 0 || size > 100 {
		size = 20
	}
	keyword = strings.TrimSpace(keyword)
	pattern := "%" + keyword + "%"
	var total int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*)
		FROM order_report r
		JOIN orders o ON o.id = r.order_id
		WHERE $1 = '' OR o.order_no ILIKE $2`, keyword, pattern).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT r.id, r.order_id, o.order_no, r.reporter_id, r.reason, r.created_at
		FROM order_report r
		JOIN orders o ON o.id = r.order_id
		WHERE $1 = '' OR o.order_no ILIKE $2
		ORDER BY r.created_at DESC, r.id DESC
		LIMIT $3 OFFSET $4`, keyword, pattern, size, (page-1)*size)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	reports := make([]OrderReport, 0, size)
	for rows.Next() {
		var report OrderReport
		if err = rows.Scan(&report.ID, &report.OrderID, &report.OrderNo, &report.ReporterID, &report.Reason, &report.CreatedAt); err != nil {
			return nil, 0, err
		}
		reports = append(reports, report)
	}
	if err = rows.Err(); err != nil {
		return nil, 0, err
	}
	return reports, total, nil
}
