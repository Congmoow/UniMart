package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const orderColumns = `id, order_no, product_id, buyer_id, seller_id, price_snapshot::float8,
	status, COALESCE(meet_location, ''), meet_time, COALESCE(contact_name, ''),
	COALESCE(contact_phone, ''), COALESCE(remark, ''), created_at, updated_at`

func scanOrder(row pgx.Row) (Order, error) {
	var order Order
	err := row.Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.ContactName, &order.ContactPhone, &order.Remark,
		&order.CreatedAt, &order.UpdatedAt,
	)
	return order, err
}

// hydrateOrders batch-loads products and buyer/seller profiles for a slice of
// orders in constant SQL round trips, eliminating N+1 queries on order lists.
func (s *PgxStore) hydrateOrders(ctx context.Context, orders []Order) error {
	if len(orders) == 0 {
		return nil
	}
	productSet := make(map[int64]struct{}, len(orders))
	userSet := make(map[int64]struct{}, len(orders)*2)
	for _, order := range orders {
		if order.ProductID > 0 {
			productSet[order.ProductID] = struct{}{}
		}
		if order.BuyerID > 0 {
			userSet[order.BuyerID] = struct{}{}
		}
		if order.SellerID > 0 {
			userSet[order.SellerID] = struct{}{}
		}
	}

	productIDs := make([]int64, 0, len(productSet))
	for id := range productSet {
		productIDs = append(productIDs, id)
	}
	products, err := s.ListProductsByIDs(ctx, productIDs)
	if err != nil {
		return err
	}
	productByID := make(map[int64]Product, len(products))
	for _, p := range products {
		productByID[p.ID] = p
	}

	userIDs := make([]int64, 0, len(userSet))
	for id := range userSet {
		userIDs = append(userIDs, id)
	}
	usersByID, err := s.loadUsersWithProfiles(ctx, userIDs)
	if err != nil {
		return err
	}

	for i := range orders {
		if prod, ok := productByID[orders[i].ProductID]; ok {
			prodCopy := prod
			orders[i].Product = &prodCopy
		}
		if buyer, ok := usersByID[orders[i].BuyerID]; ok {
			orders[i].Buyer = buyer
		}
		if seller, ok := usersByID[orders[i].SellerID]; ok {
			orders[i].Seller = seller
		}
	}
	return nil
}

func normalizePage(page PageOptions, defaultLimit, maxLimit int) (int, int) {
	limit := page.Limit
	if limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}
	offset := page.Offset
	if offset < 0 {
		offset = 0
	}
	return limit, offset
}

func validateCreateOrderRequest(req contract.CreateOrderRequest) error {
	if req.ProductId <= 0 || utf8.RuneCountInString(strings.TrimSpace(req.MeetLocation)) == 0 || utf8.RuneCountInString(req.MeetLocation) > 100 {
		return &DomainError{Status: 400, Message: "交易地点长度必须为 1 到 100 个字符"}
	}
	if utf8.RuneCountInString(strings.TrimSpace(req.ContactName)) == 0 || utf8.RuneCountInString(req.ContactName) > 50 {
		return &DomainError{Status: 400, Message: "联系人长度必须为 1 到 50 个字符"}
	}
	if utf8.RuneCountInString(strings.TrimSpace(req.ContactPhone)) == 0 || utf8.RuneCountInString(req.ContactPhone) > 30 {
		return &DomainError{Status: 400, Message: "联系电话长度无效"}
	}
	if req.Remark != nil && utf8.RuneCountInString(*req.Remark) > 500 {
		return &DomainError{Status: 400, Message: "订单备注不能超过 500 个字符"}
	}
	return nil
}

func FormatOrderCreatedMessage(orderNo string, req contract.CreateOrderRequest) string {
	note := fmt.Sprintf("已下单（订单号 %s），联系人：%s（%s），交易地点：%s", orderNo, req.ContactName, req.ContactPhone, req.MeetLocation)
	if req.Remark != nil && strings.TrimSpace(*req.Remark) != "" {
		note += "，备注：" + strings.TrimSpace(*req.Remark)
	}
	return note
}

func (s *PgxStore) CreateOrder(ctx context.Context, buyerID int64, req contract.CreateOrderRequest) (Order, error) {
	if err := validateCreateOrderRequest(req); err != nil {
		return Order{}, err
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Order{}, err
	}
	defer tx.Rollback(ctx)

	var sellerID int64
	var price float64
	var status string
	err = tx.QueryRow(ctx, `SELECT seller_id, price::float8, status FROM product WHERE id = $1 FOR UPDATE`, req.ProductId).
		Scan(&sellerID, &price, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, &DomainError{Status: 404, Message: "商品不存在"}
	}
	if err != nil {
		return Order{}, err
	}
	if status != "ON_SALE" {
		return Order{}, &DomainError{Status: 400, Message: "商品不可购买"}
	}
	if sellerID == buyerID {
		return Order{}, &DomainError{Status: 400, Message: "不能购买自己的商品"}
	}
	activeOrder, err := hasActiveOrder(ctx, tx, int64(req.ProductId))
	if err != nil {
		return Order{}, err
	}
	if activeOrder {
		return Order{}, &DomainError{Status: 409, Message: "商品已有进行中的订单"}
	}
	result, err := tx.Exec(ctx, `UPDATE product SET status = 'RESERVED', updated_at = $1 WHERE id = $2 AND status = 'ON_SALE'`, time.Now(), req.ProductId)
	if err != nil {
		return Order{}, err
	}
	if result.RowsAffected() != 1 {
		return Order{}, &DomainError{Status: 400, Message: "商品已被其他用户下单"}
	}

	now := time.Now()
	orderNo := fmt.Sprintf("ORD%d%04d", now.UnixMilli(), now.Nanosecond()%10000)
	var order Order
	err = tx.QueryRow(ctx, `
		INSERT INTO orders (order_no, product_id, buyer_id, seller_id, price_snapshot, status, meet_location, meet_time, contact_name, contact_phone, remark, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7, $8, $9, $10, $7, $7)
		RETURNING `+orderColumns,
		orderNo, req.ProductId, buyerID, sellerID, price, req.MeetLocation, now,
		req.ContactName, req.ContactPhone, req.Remark,
	).Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.ContactName, &order.ContactPhone, &order.Remark,
		&order.CreatedAt, &order.UpdatedAt,
	)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "uk_orders_one_active_product" {
			return Order{}, &DomainError{Status: 409, Message: "商品已有进行中的订单"}
		}
		return Order{}, err
	}
	content := FormatOrderCreatedMessage(order.OrderNo, req)
	var sessionID int64
	if err = tx.QueryRow(ctx, `
		INSERT INTO chat_session (product_id, buyer_id, seller_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $4)
		ON CONFLICT (product_id, buyer_id, seller_id) DO UPDATE SET updated_at = EXCLUDED.updated_at
		RETURNING id`, req.ProductId, buyerID, sellerID, now).Scan(&sessionID); err != nil {
		return Order{}, err
	}
	var message ChatMessage
	if err = tx.QueryRow(ctx, `
		INSERT INTO chat_message (session_id, sender_id, content, type, created_at)
		VALUES ($1, $2, $3, 'SYSTEM', $4)
		RETURNING id, session_id, sender_id, content, type, is_recalled, is_read, created_at`,
		sessionID, buyerID, content, now).Scan(
		&message.ID, &message.SessionID, &message.SenderID, &message.Content, &message.Type,
		&message.IsRecalled, &message.IsRead, &message.CreatedAt,
	); err != nil {
		return Order{}, err
	}
	order.SystemMessage = &message
	if err = tx.Commit(ctx); err != nil {
		return Order{}, err
	}
	hydrated := []Order{order}
	if hydrateErr := s.hydrateOrders(ctx, hydrated); hydrateErr == nil {
		return hydrated[0], nil
	}
	return order, nil
}

func (s *PgxStore) GetOrder(ctx context.Context, orderID int64) (Order, error) {
	order, err := scanOrder(s.pool.QueryRow(ctx, `SELECT `+orderColumns+` FROM orders WHERE id = $1`, orderID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, &DomainError{Status: 404, Message: "订单不存在"}
	}
	if err != nil {
		return Order{}, err
	}
	hydrated := []Order{order}
	if err = s.hydrateOrders(ctx, hydrated); err != nil {
		return Order{}, err
	}
	return hydrated[0], nil
}

func (s *PgxStore) ListOrdersByBuyer(ctx context.Context, buyerID int64, status string, page PageOptions) ([]Order, error) {
	return s.listOrders(ctx, "buyer_id", buyerID, status, page)
}

func (s *PgxStore) ListOrdersBySeller(ctx context.Context, sellerID int64, status string, page PageOptions) ([]Order, error) {
	return s.listOrders(ctx, "seller_id", sellerID, status, page)
}

func (s *PgxStore) listOrders(ctx context.Context, roleColumn string, userID int64, status string, page PageOptions) ([]Order, error) {
	limit, offset := normalizePage(page, 50, 100)
	args := []interface{}{userID}
	query := "SELECT " + orderColumns + " FROM orders WHERE " + roleColumn + " = $1"
	normalizedStatus := strings.ToUpper(strings.TrimSpace(status))
	if normalizedStatus != "" && normalizedStatus != "ALL" {
		args = append(args, normalizedStatus)
		query += fmt.Sprintf(" AND status = $%d", len(args))
	}
	args = append(args, limit, offset)
	query += fmt.Sprintf(" ORDER BY created_at DESC, id DESC LIMIT $%d OFFSET $%d", len(args)-1, len(args))

	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	orders := []Order{}
	for rows.Next() {
		order, scanErr := scanOrder(rows)
		if scanErr != nil {
			rows.Close()
			return nil, scanErr
		}
		orders = append(orders, order)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = s.hydrateOrders(ctx, orders); err != nil {
		return nil, err
	}
	return orders, nil
}

func (s *PgxStore) transitionOrder(ctx context.Context, userID, orderID int64, allowedStatuses []string, nextStatus string, requireSeller, requireBuyer, updateProduct bool, productStatus string) (Order, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Order{}, err
	}
	defer tx.Rollback(ctx)

	var order Order
	err = tx.QueryRow(ctx, `SELECT `+orderColumns+` FROM orders WHERE id = $1 FOR UPDATE`, orderID).Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.ContactName, &order.ContactPhone, &order.Remark,
		&order.CreatedAt, &order.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, &DomainError{Status: 404, Message: "订单不存在"}
	}
	if err != nil {
		return Order{}, err
	}
	if requireSeller && order.SellerID != userID {
		return Order{}, &DomainError{Status: 403, Message: "无权操作此订单"}
	}
	if requireBuyer && order.BuyerID != userID {
		return Order{}, &DomainError{Status: 403, Message: "无权操作此订单，仅买家可确认收货"}
	}
	if !requireSeller && !requireBuyer && order.BuyerID != userID && order.SellerID != userID {
		return Order{}, &DomainError{Status: 403, Message: "无权操作此订单"}
	}
	if !contains(allowedStatuses, order.Status) {
		return Order{}, &DomainError{Status: 400, Message: "当前订单状态不允许此操作"}
	}

	now := time.Now()
	err = tx.QueryRow(ctx, `UPDATE orders SET status = $1, updated_at = $2 WHERE id = $3 RETURNING `+orderColumns, nextStatus, now, orderID).Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.ContactName, &order.ContactPhone, &order.Remark,
		&order.CreatedAt, &order.UpdatedAt,
	)
	if err != nil {
		return Order{}, err
	}
	if updateProduct {
		var currentProductStatus string
		if err = tx.QueryRow(ctx, `SELECT status FROM product WHERE id = $1 FOR UPDATE`, order.ProductID).Scan(&currentProductStatus); err != nil {
			return Order{}, err
		}
		if currentProductStatus != "DELETED" {
			if _, err = tx.Exec(ctx, `UPDATE product SET status = $1, updated_at = $2 WHERE id = $3`, productStatus, now, order.ProductID); err != nil {
				return Order{}, err
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Order{}, err
	}
	hydrated := []Order{order}
	if hydrateErr := s.hydrateOrders(ctx, hydrated); hydrateErr == nil {
		return hydrated[0], nil
	}
	return order, nil
}

func contains(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

func (s *PgxStore) ShipOrder(ctx context.Context, userID, orderID int64) (Order, error) {
	return s.transitionOrder(ctx, userID, orderID, []string{"PENDING"}, "SHIPPED", true, false, false, "")
}

func (s *PgxStore) CompleteOrder(ctx context.Context, userID, orderID int64) (Order, error) {
	return s.transitionOrder(ctx, userID, orderID, []string{"SHIPPED"}, "COMPLETED", false, true, true, "SOLD")
}

func (s *PgxStore) CancelOrder(ctx context.Context, userID, orderID int64) (Order, error) {
	return s.transitionOrder(ctx, userID, orderID, []string{"PENDING", "SHIPPED"}, "CANCELLED", false, false, true, "ON_SALE")
}
