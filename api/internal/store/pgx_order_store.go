package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/jackc/pgx/v5"
)

const orderColumns = `id, order_no, product_id, buyer_id, seller_id, price_snapshot::float8,
	status, COALESCE(meet_location, ''), meet_time, created_at, updated_at`

func scanOrder(row pgx.Row) (Order, error) {
	var order Order
	err := row.Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.CreatedAt, &order.UpdatedAt,
	)
	return order, err
}

func (s *PgxStore) CreateOrder(ctx context.Context, buyerID int64, req contract.CreateOrderRequest) (Order, error) {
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
		INSERT INTO orders (order_no, product_id, buyer_id, seller_id, price_snapshot, status, meet_location, meet_time, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7, $7, $7)
		RETURNING `+orderColumns,
		orderNo, req.ProductId, buyerID, sellerID, price, req.MeetLocation, now,
	).Scan(
		&order.ID, &order.OrderNo, &order.ProductID, &order.BuyerID, &order.SellerID,
		&order.PriceSnapshot, &order.Status, &order.MeetLocation, &order.MeetTime,
		&order.CreatedAt, &order.UpdatedAt,
	)
	if err != nil {
		return Order{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Order{}, err
	}
	return order, nil
}

func (s *PgxStore) GetOrder(ctx context.Context, orderID int64) (Order, error) {
	order, err := scanOrder(s.pool.QueryRow(ctx, `SELECT `+orderColumns+` FROM orders WHERE id = $1`, orderID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, &DomainError{Status: 404, Message: "订单不存在"}
	}
	return order, err
}

func (s *PgxStore) ListOrdersByBuyer(ctx context.Context, buyerID int64) ([]Order, error) {
	return s.listOrders(ctx, `SELECT `+orderColumns+` FROM orders WHERE buyer_id = $1 ORDER BY created_at DESC, id DESC`, buyerID)
}

func (s *PgxStore) ListOrdersBySeller(ctx context.Context, sellerID int64) ([]Order, error) {
	return s.listOrders(ctx, `SELECT `+orderColumns+` FROM orders WHERE seller_id = $1 ORDER BY created_at DESC, id DESC`, sellerID)
}

func (s *PgxStore) listOrders(ctx context.Context, query string, userID int64) ([]Order, error) {
	rows, err := s.pool.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	orders := []Order{}
	for rows.Next() {
		order, err := scanOrder(rows)
		if err != nil {
			return nil, err
		}
		orders = append(orders, order)
	}
	return orders, rows.Err()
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
		&order.CreatedAt, &order.UpdatedAt,
	)
	if err != nil {
		return Order{}, err
	}
	if updateProduct {
		if _, err = tx.Exec(ctx, `UPDATE product SET status = $1, updated_at = $2 WHERE id = $3`, productStatus, now, order.ProductID); err != nil {
			return Order{}, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return Order{}, err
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
