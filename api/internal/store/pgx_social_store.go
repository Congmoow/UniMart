package store

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const chatSessionColumns = `id, product_id, buyer_id, seller_id, created_at, updated_at`
const chatMessageColumns = `id, session_id, sender_id, content, type, is_recalled, is_read, created_at`

func scanChatSession(row pgx.Row) (ChatSession, error) {
	var session ChatSession
	err := row.Scan(&session.ID, &session.ProductID, &session.BuyerID, &session.SellerID, &session.CreatedAt, &session.UpdatedAt)
	return session, err
}

func scanChatMessage(row pgx.Row) (ChatMessage, error) {
	var message ChatMessage
	err := row.Scan(&message.ID, &message.SessionID, &message.SenderID, &message.Content, &message.Type, &message.IsRecalled, &message.IsRead, &message.CreatedAt)
	return message, err
}

func (s *PgxStore) hydrateChatSessions(ctx context.Context, viewerID int64, sessions []ChatSession) error {
	if len(sessions) == 0 {
		return nil
	}
	sessionIDs := make([]int64, 0, len(sessions))
	productSet := make(map[int64]struct{}, len(sessions))
	userSet := make(map[int64]struct{}, len(sessions)*2)
	for _, sess := range sessions {
		sessionIDs = append(sessionIDs, sess.ID)
		productSet[sess.ProductID] = struct{}{}
		userSet[sess.BuyerID] = struct{}{}
		userSet[sess.SellerID] = struct{}{}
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

	lastMsgBySession := make(map[int64]ChatMessage, len(sessions))
	lastRows, err := s.pool.Query(ctx, `
		SELECT DISTINCT ON (session_id) `+chatMessageColumns+`
		FROM chat_message
		WHERE session_id = ANY($1::bigint[])
		ORDER BY session_id, created_at DESC, id DESC`, sessionIDs)
	if err != nil {
		return err
	}
	for lastRows.Next() {
		msg, scanErr := scanChatMessage(lastRows)
		if scanErr != nil {
			lastRows.Close()
			return scanErr
		}
		lastMsgBySession[msg.SessionID] = msg
	}
	lastRows.Close()
	if err = lastRows.Err(); err != nil {
		return err
	}

	unreadBySession := make(map[int64]int64, len(sessions))
	unreadRows, err := s.pool.Query(ctx, `
		SELECT session_id, COUNT(*)
		FROM chat_message
		WHERE session_id = ANY($1::bigint[]) AND sender_id <> $2 AND is_read = false AND is_recalled = false
		GROUP BY session_id`, sessionIDs, viewerID)
	if err != nil {
		return err
	}
	for unreadRows.Next() {
		var sessID, cnt int64
		if scanErr := unreadRows.Scan(&sessID, &cnt); scanErr != nil {
			unreadRows.Close()
			return scanErr
		}
		unreadBySession[sessID] = cnt
	}
	unreadRows.Close()
	if err = unreadRows.Err(); err != nil {
		return err
	}

	for index := range sessions {
		sess := &sessions[index]
		if prod, ok := productByID[sess.ProductID]; ok {
			prodCopy := prod
			sess.Product = &prodCopy
		}
		if buyer, ok := usersByID[sess.BuyerID]; ok {
			sess.Buyer = buyer
		}
		if seller, ok := usersByID[sess.SellerID]; ok {
			sess.Seller = seller
		}
		if msg, ok := lastMsgBySession[sess.ID]; ok {
			msgCopy := msg
			sess.LastMessage = &msgCopy
		}
		sess.UnreadCount = unreadBySession[sess.ID]
	}
	return nil
}

func (s *PgxStore) StartChatSession(ctx context.Context, userID, productID int64) (ChatSession, error) {
	product, err := s.GetProduct(ctx, productID)
	if err != nil || product.Status == "DELETED" {
		return ChatSession{}, &DomainError{Status: 404, Message: "商品不存在"}
	}
	if product.SellerID == userID {
		return ChatSession{}, &DomainError{Status: 400, Message: "不能与自己发起会话"}
	}
	now := time.Now()
	session, err := scanChatSession(s.pool.QueryRow(ctx, `
		INSERT INTO chat_session (product_id, buyer_id, seller_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $4)
		ON CONFLICT (product_id, buyer_id, seller_id) DO UPDATE SET updated_at = $4
		RETURNING `+chatSessionColumns, productID, userID, product.SellerID, now))
	if err != nil {
		return ChatSession{}, err
	}
	sessions := []ChatSession{session}
	if hydrateErr := s.hydrateChatSessions(ctx, userID, sessions); hydrateErr != nil {
		return session, nil
	}
	return sessions[0], nil
}

func (s *PgxStore) ListChatSessions(ctx context.Context, userID int64, page PageOptions) ([]ChatSession, error) {
	limit, offset := normalizePage(page, 50, 100)
	rows, err := s.pool.Query(ctx, `
		SELECT `+chatSessionColumns+` FROM chat_session
		WHERE buyer_id = $1 OR seller_id = $1
		ORDER BY updated_at DESC, id DESC LIMIT $2 OFFSET $3`, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	sessions := []ChatSession{}
	for rows.Next() {
		session, scanErr := scanChatSession(rows)
		if scanErr != nil {
			rows.Close()
			return nil, scanErr
		}
		sessions = append(sessions, session)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = s.hydrateChatSessions(ctx, userID, sessions); err != nil {
		return nil, err
	}
	return sessions, nil
}

func (s *PgxStore) sessionForUser(ctx context.Context, userID, sessionID int64) (ChatSession, error) {
	session, err := scanChatSession(s.pool.QueryRow(ctx, `SELECT `+chatSessionColumns+` FROM chat_session WHERE id = $1`, sessionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return ChatSession{}, &DomainError{Status: 404, Message: "会话不存在"}
	}
	if err != nil {
		return ChatSession{}, err
	}
	if session.BuyerID != userID && session.SellerID != userID {
		return ChatSession{}, &DomainError{Status: 403, Message: "无权访问此会话"}
	}
	return session, nil
}

func (s *PgxStore) CheckChatSessionAccess(ctx context.Context, userID, sessionID int64) error {
	_, err := s.sessionForUser(ctx, userID, sessionID)
	return err
}

func (s *PgxStore) ListChatMessages(ctx context.Context, userID, sessionID int64, opts MessageQueryOptions) ([]ChatMessage, error) {
	if _, err := s.sessionForUser(ctx, userID, sessionID); err != nil {
		return nil, err
	}
	limit := opts.Limit
	if limit <= 0 {
		limit = 200
	}
	if limit > 500 {
		limit = 500
	}
	var (
		rows pgx.Rows
		err  error
	)
	if opts.BeforeID > 0 {
		rows, err = s.pool.Query(ctx, `
			SELECT `+chatMessageColumns+` FROM (
				SELECT `+chatMessageColumns+` FROM chat_message
				WHERE session_id = $1 AND id < $2
				ORDER BY id DESC LIMIT $3
			) sub ORDER BY created_at ASC, id ASC`, sessionID, opts.BeforeID, limit)
	} else {
		rows, err = s.pool.Query(ctx, `
			SELECT `+chatMessageColumns+` FROM (
				SELECT `+chatMessageColumns+` FROM chat_message
				WHERE session_id = $1
				ORDER BY created_at DESC, id DESC LIMIT $2
			) sub ORDER BY created_at ASC, id ASC`, sessionID, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	messages := []ChatMessage{}
	for rows.Next() {
		message, err := scanChatMessage(rows)
		if err != nil {
			return nil, err
		}
		messages = append(messages, message)
	}
	return messages, rows.Err()
}

func (s *PgxStore) SendChatMessage(ctx context.Context, userID, sessionID int64, content, msgType string) (ChatMessage, error) {
	if _, err := s.sessionForUser(ctx, userID, sessionID); err != nil {
		return ChatMessage{}, err
	}
	normalizedType := strings.ToUpper(strings.TrimSpace(msgType))
	if normalizedType == "" {
		normalizedType = "TEXT"
	}
	switch normalizedType {
	case "TEXT", "IMAGE", "SYSTEM":
	default:
		return ChatMessage{}, &DomainError{Status: 400, Message: "不支持的消息类型"}
	}
	now := time.Now()
	message, err := scanChatMessage(s.pool.QueryRow(ctx, `
		INSERT INTO chat_message (session_id, sender_id, content, type, created_at)
		VALUES ($1, $2, $3, $4, $5) RETURNING `+chatMessageColumns, sessionID, userID, content, normalizedType, now))
	if err != nil {
		return ChatMessage{}, err
	}
	_, _ = s.pool.Exec(ctx, `UPDATE chat_session SET updated_at = $1 WHERE id = $2`, now, sessionID)
	return message, nil
}

func (s *PgxStore) MarkChatRead(ctx context.Context, userID, sessionID int64) error {
	if _, err := s.sessionForUser(ctx, userID, sessionID); err != nil {
		return err
	}
	_, err := s.pool.Exec(ctx, `UPDATE chat_message SET is_read = true WHERE session_id = $1 AND sender_id <> $2`, sessionID, userID)
	return err
}

func (s *PgxStore) RecallChatMessage(ctx context.Context, userID, messageID int64) (ChatMessage, error) {
	message, err := scanChatMessage(s.pool.QueryRow(ctx, `
		UPDATE chat_message SET is_recalled = true WHERE id = $1 AND sender_id = $2 RETURNING `+chatMessageColumns, messageID, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return ChatMessage{}, &DomainError{Status: 403, Message: "无权撤回此消息"}
	}
	return message, err
}

func (s *PgxStore) AdminStatistics(ctx context.Context) (AdminStats, error) {
	stats := AdminStats{
		OrderStatusDistribution: []OrderStatusCount{},
		SalesTrend:              []SalesTrendPoint{},
		UserGrowthTrend:         []UserGrowthPoint{},
	}
	start := time.Now().UTC().Truncate(24 * time.Hour)
	err := s.pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM "user"),
			(SELECT COUNT(*) FROM product WHERE status <> 'DELETED'),
			(SELECT COUNT(*) FROM orders),
			(SELECT COUNT(*) FROM "user" WHERE enabled = true),
			(SELECT COUNT(*) FROM "user" WHERE created_at >= $1),
			(SELECT COUNT(*) FROM product WHERE status <> 'DELETED' AND created_at >= $1),
			(SELECT COUNT(*) FROM orders WHERE created_at >= $1)`, start,
	).Scan(&stats.TotalUsers, &stats.TotalProducts, &stats.TotalOrders, &stats.ActiveUsers, &stats.TodayUsers, &stats.TodayProducts, &stats.TodayOrders)
	if err != nil {
		return stats, err
	}

	statusRows, err := s.pool.Query(ctx, `SELECT status, COUNT(*) FROM orders GROUP BY status ORDER BY status`)
	if err != nil {
		return stats, err
	}
	for statusRows.Next() {
		var item OrderStatusCount
		if scanErr := statusRows.Scan(&item.Status, &item.Count); scanErr != nil {
			statusRows.Close()
			return stats, scanErr
		}
		stats.OrderStatusDistribution = append(stats.OrderStatusDistribution, item)
	}
	statusRows.Close()
	if err = statusRows.Err(); err != nil {
		return stats, err
	}

	salesStart := start.AddDate(0, 0, -6)
	salesRows, err := s.pool.Query(ctx, `
		SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COALESCE(SUM(price_snapshot)::float8, 0)
		FROM orders
		WHERE created_at >= $1 AND status <> 'CANCELLED'
		GROUP BY day
		ORDER BY day`, salesStart)
	if err != nil {
		return stats, err
	}
	salesByDay := make(map[string]float64)
	for salesRows.Next() {
		var day string
		var amount float64
		if scanErr := salesRows.Scan(&day, &amount); scanErr != nil {
			salesRows.Close()
			return stats, scanErr
		}
		salesByDay[day] = amount
	}
	salesRows.Close()
	if err = salesRows.Err(); err != nil {
		return stats, err
	}
	for offset := 0; offset < 7; offset++ {
		day := salesStart.AddDate(0, 0, offset).Format("2006-01-02")
		stats.SalesTrend = append(stats.SalesTrend, SalesTrendPoint{Date: day, Amount: salesByDay[day]})
	}

	monthStart := time.Date(start.Year(), start.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -5, 0)
	var cumulative int64
	if err = s.pool.QueryRow(ctx, `SELECT COUNT(*) FROM "user" WHERE created_at < $1`, monthStart).Scan(&cumulative); err != nil {
		return stats, err
	}
	userRows, err := s.pool.Query(ctx, `
		SELECT TO_CHAR(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, COUNT(*)
		FROM "user"
		WHERE created_at >= $1
		GROUP BY month
		ORDER BY month`, monthStart)
	if err != nil {
		return stats, err
	}
	newByMonth := make(map[string]int64)
	for userRows.Next() {
		var month string
		var count int64
		if scanErr := userRows.Scan(&month, &count); scanErr != nil {
			userRows.Close()
			return stats, scanErr
		}
		newByMonth[month] = count
	}
	userRows.Close()
	if err = userRows.Err(); err != nil {
		return stats, err
	}
	for offset := 0; offset < 6; offset++ {
		month := monthStart.AddDate(0, offset, 0).Format("2006-01")
		added := newByMonth[month]
		cumulative += added
		stats.UserGrowthTrend = append(stats.UserGrowthTrend, UserGrowthPoint{
			Month:    month,
			Users:    cumulative,
			NewUsers: added,
		})
	}
	return stats, nil
}

func (s *PgxStore) AdminListUsers(ctx context.Context, keyword string, page, size int) ([]User, int64, error) {
	pattern := "%" + keyword + "%"
	var total int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM "user" WHERE $1 = '' OR student_id ILIKE $2 OR phone ILIKE $2`, keyword, pattern).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT id, student_id, COALESCE(phone, ''), password_hash, role, enabled, created_at, updated_at FROM "user"
		WHERE $1 = '' OR student_id ILIKE $2 OR phone ILIKE $2
		ORDER BY id DESC LIMIT $3 OFFSET $4`, keyword, pattern, size, (page-1)*size)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	users := []User{}
	for rows.Next() {
		var user User
		if err := rows.Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled, &user.CreatedAt, &user.UpdatedAt); err != nil {
			return nil, 0, err
		}
		users = append(users, user)
	}
	return users, total, rows.Err()
}

func (s *PgxStore) AdminToggleUser(ctx context.Context, userID int64) (User, error) {
	var user User
	err := s.pool.QueryRow(ctx, `
		UPDATE "user" SET enabled = NOT enabled, updated_at = $2 WHERE id = $1 AND role <> 'ADMIN'
		RETURNING id, student_id, COALESCE(phone, ''), password_hash, role, enabled, created_at, updated_at`, userID, time.Now(),
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled, &user.CreatedAt, &user.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, &DomainError{Status: 400, Message: "用户不存在或不能禁用管理员"}
	}
	return user, err
}

func (s *PgxStore) AdminListProducts(ctx context.Context, keyword string, page, size int) ([]Product, int64, error) {
	pattern := "%" + keyword + "%"
	var total int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM product WHERE status <> 'DELETED' AND ($1 = '' OR title ILIKE $2 OR description ILIKE $2)`, keyword, pattern).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT `+productColumns+` FROM product
		WHERE status <> 'DELETED' AND ($1 = '' OR title ILIKE $2 OR description ILIKE $2)
		ORDER BY created_at DESC LIMIT $3 OFFSET $4`, keyword, pattern, size, (page-1)*size)
	if err != nil {
		return nil, 0, err
	}
	products := []Product{}
	for rows.Next() {
		product, err := scanProduct(rows)
		if err != nil {
			rows.Close()
			return nil, 0, err
		}
		products = append(products, product)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	_ = s.loadImages(ctx, products)
	return products, total, nil
}

func (s *PgxStore) AdminDeleteProduct(ctx context.Context, productID int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var status string
	err = tx.QueryRow(ctx, `SELECT status FROM product WHERE id = $1 FOR UPDATE`, productID).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return &DomainError{Status: 404, Message: "商品不存在"}
	}
	if err != nil {
		return err
	}
	activeOrder, err := hasActiveOrder(ctx, tx, productID)
	if err != nil {
		return err
	}
	if activeOrder {
		return &DomainError{Status: 400, Message: "交易中的商品不能删除"}
	}
	if _, err = tx.Exec(ctx, `UPDATE product SET status = 'DELETED', updated_at = $1 WHERE id = $2`, time.Now(), productID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM favorite WHERE product_id = $1`, productID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) AdminListOrders(ctx context.Context, keyword string, page, size int) ([]Order, int64, error) {
	pattern := "%" + keyword + "%"
	var total int64
	if err := s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM orders WHERE $1 = '' OR order_no ILIKE $2`, keyword, pattern).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.pool.Query(ctx, `
		SELECT `+orderColumns+` FROM orders
		WHERE $1 = '' OR order_no ILIKE $2
		ORDER BY created_at DESC, id DESC LIMIT $3 OFFSET $4`, keyword, pattern, size, (page-1)*size)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	result := []Order{}
	for rows.Next() {
		order, err := scanOrder(rows)
		if err != nil {
			return nil, 0, err
		}
		result = append(result, order)
	}
	return result, total, rows.Err()
}

func (s *PgxStore) AdminListCategories(ctx context.Context) ([]Category, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT c.id, c.name, COUNT(p.id) FILTER (WHERE p.status <> 'DELETED')
		FROM category c
		LEFT JOIN product p ON p.category_id = c.id
		GROUP BY c.id, c.name
		ORDER BY c.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	categories := []Category{}
	for rows.Next() {
		var category Category
		if err = rows.Scan(&category.ID, &category.Name, &category.ProductCount); err != nil {
			return nil, err
		}
		categories = append(categories, category)
	}
	return categories, rows.Err()
}

func (s *PgxStore) AdminCreateCategory(ctx context.Context, name string) (Category, error) {
	var category Category
	err := s.pool.QueryRow(ctx, `
		INSERT INTO category (name) VALUES ($1)
		ON CONFLICT (name) DO NOTHING RETURNING id, name`, name).Scan(&category.ID, &category.Name)
	if errors.Is(err, pgx.ErrNoRows) {
		return Category{}, &DomainError{Status: 400, Message: "分类名称已存在"}
	}
	return category, err
}

func (s *PgxStore) AdminDeleteCategory(ctx context.Context, categoryID int64) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM category WHERE id = $1`, categoryID)
	return err
}
