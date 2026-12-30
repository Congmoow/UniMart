package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("not found")

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func hasActiveOrder(ctx context.Context, query rowQuerier, productID int64) (bool, error) {
	var active bool
	err := query.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM orders
			WHERE product_id = $1 AND status IN ('PENDING', 'SHIPPED')
		)`, productID).Scan(&active)
	return active, err
}

type PgxStore struct {
	pool *pgxpool.Pool
}

func NewPgxStore(pool *pgxpool.Pool) *PgxStore {
	return &PgxStore{pool: pool}
}

func nullableString(value string) interface{} {
	if value == "" {
		return nil
	}
	return value
}

func (s *PgxStore) CreateUser(ctx context.Context, studentID, phone, passwordHash, name string) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)

	now := time.Now()
	var user User
	err = tx.QueryRow(ctx, `
		INSERT INTO "user" (student_id, phone, password_hash, role, enabled, created_at, updated_at)
		VALUES ($1, $2, $3, 'USER', true, $4, $4)
		RETURNING id, student_id, COALESCE(phone, ''), password_hash, role, enabled, created_at, updated_at`,
		studentID, nullableString(phone), passwordHash, now,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled, &user.CreatedAt, &user.UpdatedAt)
	if err != nil {
		return User{}, err
	}

	profileName := name
	if profileName == "" {
		profileName = studentID
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO user_profile (user_id, name, student_id, credit, created_at, updated_at)
		VALUES ($1, $2, $3, 700, $4, $4)`,
		user.ID, profileName, studentID, now,
	)
	if err != nil {
		return User{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return User{}, err
	}
	return user, nil
}

func (s *PgxStore) FindUserByStudentIDOrPhone(ctx context.Context, identifier string) (User, error) {
	var user User
	err := s.pool.QueryRow(ctx, `
		SELECT id, student_id, COALESCE(phone, ''), password_hash, role, enabled, created_at, updated_at
		FROM "user" WHERE student_id = $1 OR phone = $2 LIMIT 1`,
		identifier, identifier,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled, &user.CreatedAt, &user.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

func (s *PgxStore) FindUserByID(ctx context.Context, id int64) (User, error) {
	var user User
	err := s.pool.QueryRow(ctx, `
		SELECT id, student_id, COALESCE(phone, ''), password_hash, role, enabled, created_at, updated_at
		FROM "user" WHERE id = $1`, id,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled, &user.CreatedAt, &user.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

func (s *PgxStore) UpdatePassword(ctx context.Context, userID int64, passwordHash string, at time.Time) error {
	_, err := s.pool.Exec(ctx, `UPDATE "user" SET password_hash = $1, updated_at = $2 WHERE id = $3`, passwordHash, at, userID)
	return err
}

func (s *PgxStore) FindProfile(ctx context.Context, userID int64) (Profile, error) {
	var profile Profile
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, COALESCE(name, ''), COALESCE(student_id, ''), COALESCE(avatar_url, ''),
			COALESCE(campus, ''), COALESCE(major, ''), COALESCE(grade, ''), COALESCE(bio, ''), credit
		FROM user_profile WHERE user_id = $1`, userID,
	).Scan(
		&profile.ID, &profile.UserID, &profile.Name, &profile.StudentID, &profile.AvatarURL,
		&profile.Campus, &profile.Major, &profile.Grade, &profile.Bio, &profile.Credit,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Profile{}, ErrNotFound
	}
	return profile, err
}

func (s *PgxStore) CreateRefreshSession(ctx context.Context, userID int64, tokenHash, userAgent, ip string, expiresAt time.Time) error {
	now := time.Now()
	_, err := s.pool.Exec(ctx, `
		INSERT INTO refresh_session (user_id, token_hash, user_agent, ip_address, expires_at, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $6)`,
		userID, tokenHash, nullableString(userAgent), nullableString(ip), expiresAt, now,
	)
	return err
}

func (s *PgxStore) FindRefreshSession(ctx context.Context, tokenHash string) (RefreshSession, error) {
	var session RefreshSession
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, token_hash, expires_at, revoked_at
		FROM refresh_session WHERE token_hash = $1`, tokenHash,
	).Scan(&session.ID, &session.UserID, &session.TokenHash, &session.ExpiresAt, &session.RevokedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return RefreshSession{}, ErrNotFound
	}
	return session, err
}

func (s *PgxStore) RotateRefreshSession(ctx context.Context, currentHash, nextHash, userAgent, ip string, expiresAt, now time.Time) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `
		UPDATE refresh_session SET revoked_at = $1, replaced_by_token_hash = $2, updated_at = $1
		WHERE token_hash = $3 AND revoked_at IS NULL AND expires_at > $1`,
		now, nextHash, currentHash,
	)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return &DomainError{Status: 401, Message: "refresh token 无效或已过期"}
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO refresh_session (user_id, token_hash, user_agent, ip_address, expires_at, created_at, updated_at)
		SELECT user_id, $1, $2, $3, $4, $5, $5 FROM refresh_session WHERE token_hash = $6`,
		nextHash, nullableString(userAgent), nullableString(ip), expiresAt, now, currentHash,
	)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) RevokeRefreshSession(ctx context.Context, tokenHash string, at time.Time) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE refresh_session SET revoked_at = $1, updated_at = $1
		WHERE token_hash = $2 AND revoked_at IS NULL`, at, tokenHash)
	return err
}

func (s *PgxStore) RevokeAllRefreshSessions(ctx context.Context, userID int64, at time.Time) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE refresh_session SET revoked_at = $1, updated_at = $1
		WHERE user_id = $2 AND revoked_at IS NULL`, at, userID)
	return err
}

func scanProduct(rows pgx.Rows) (Product, error) {
	var product Product
	err := rows.Scan(
		&product.ID, &product.SellerID, &product.Title, &product.Description, &product.CategoryID,
		&product.Price, &product.OriginalPrice, &product.Status, &product.Location, &product.ViewCount,
		&product.CreatedAt, &product.UpdatedAt,
	)
	return product, err
}

const productColumns = `id, seller_id, title, description, category_id, price::float8,
	original_price::float8, status, COALESCE(location, ''), view_count, created_at, updated_at`

func (s *PgxStore) loadUsersWithProfiles(ctx context.Context, userIDs []int64) (map[int64]*UserWithProfile, error) {
	result := make(map[int64]*UserWithProfile, len(userIDs))
	if len(userIDs) == 0 {
		return result, nil
	}
	rows, err := s.pool.Query(ctx, `
		SELECT u.id, u.student_id, COALESCE(u.phone, ''), u.role, u.enabled, u.created_at, u.updated_at,
			p.id, COALESCE(p.name, ''), COALESCE(p.student_id, ''), COALESCE(p.avatar_url, ''),
			COALESCE(p.campus, ''), COALESCE(p.major, ''), COALESCE(p.grade, ''), COALESCE(p.bio, ''),
			COALESCE(p.credit, 700)
		FROM "user" u
		LEFT JOIN user_profile p ON p.user_id = u.id
		WHERE u.id = ANY($1::bigint[])`, userIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var u User
		var profileID *int64
		var p Profile
		if err = rows.Scan(
			&u.ID, &u.StudentID, &u.Phone, &u.Role, &u.Enabled, &u.CreatedAt, &u.UpdatedAt,
			&profileID, &p.Name, &p.StudentID, &p.AvatarURL,
			&p.Campus, &p.Major, &p.Grade, &p.Bio, &p.Credit,
		); err != nil {
			return nil, err
		}
		item := &UserWithProfile{User: u}
		if profileID != nil {
			p.ID = *profileID
			p.UserID = u.ID
			profileCopy := p
			item.Profile = &profileCopy
		}
		result[u.ID] = item
	}
	return result, rows.Err()
}

func (s *PgxStore) loadImages(ctx context.Context, products []Product) error {
	if len(products) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(products))
	byID := make(map[int64]int, len(products))
	sellerSet := make(map[int64]struct{}, len(products))
	categorySet := make(map[int64]struct{}, len(products))
	for index, product := range products {
		ids = append(ids, product.ID)
		byID[product.ID] = index
		if product.SellerID > 0 {
			sellerSet[product.SellerID] = struct{}{}
		}
		if product.CategoryID != nil && *product.CategoryID > 0 {
			categorySet[*product.CategoryID] = struct{}{}
		}
	}

	rows, err := s.pool.Query(ctx, `
		SELECT product_id, url FROM product_image
		WHERE product_id = ANY($1::bigint[]) ORDER BY sort_order, id`, ids)
	if err != nil {
		return err
	}
	for rows.Next() {
		var productID int64
		var url string
		if err = rows.Scan(&productID, &url); err != nil {
			rows.Close()
			return err
		}
		if index, ok := byID[productID]; ok {
			products[index].Images = append(products[index].Images, url)
		}
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return err
	}

	if len(categorySet) > 0 {
		catIDs := make([]int64, 0, len(categorySet))
		for id := range categorySet {
			catIDs = append(catIDs, id)
		}
		catRows, catErr := s.pool.Query(ctx, `SELECT id, name FROM category WHERE id = ANY($1::bigint[])`, catIDs)
		if catErr != nil {
			return catErr
		}
		catByID := make(map[int64]Category, len(catIDs))
		for catRows.Next() {
			var cat Category
			if scanErr := catRows.Scan(&cat.ID, &cat.Name); scanErr != nil {
				catRows.Close()
				return scanErr
			}
			catByID[cat.ID] = cat
		}
		catRows.Close()
		if catErr = catRows.Err(); catErr != nil {
			return catErr
		}
		for index := range products {
			if products[index].CategoryID != nil {
				if cat, ok := catByID[*products[index].CategoryID]; ok {
					catCopy := cat
					products[index].Category = &catCopy
				}
			}
		}
	}

	if len(sellerSet) > 0 {
		sellerIDs := make([]int64, 0, len(sellerSet))
		for id := range sellerSet {
			sellerIDs = append(sellerIDs, id)
		}
		sellers, sellerErr := s.loadUsersWithProfiles(ctx, sellerIDs)
		if sellerErr != nil {
			return sellerErr
		}
		for index := range products {
			if seller, ok := sellers[products[index].SellerID]; ok {
				products[index].Seller = seller
			}
		}
	}
	return nil
}

func (s *PgxStore) ListProducts(ctx context.Context, filter ProductFilter) ([]Product, int64, error) {
	conditions := []string{"status = 'ON_SALE'"}
	args := []interface{}{}

	if filter.Keyword != "" {
		args = append(args, "%"+filter.Keyword+"%")
		conditions = append(conditions, fmt.Sprintf("(title ILIKE $%d OR description ILIKE $%d)", len(args), len(args)))
	}
	if filter.CategoryID > 0 {
		args = append(args, filter.CategoryID)
		conditions = append(conditions, fmt.Sprintf("category_id = $%d", len(args)))
	}
	if filter.Location != "" {
		args = append(args, filter.Location)
		conditions = append(conditions, fmt.Sprintf("location = $%d", len(args)))
	}
	if filter.MinPrice > 0 {
		args = append(args, filter.MinPrice)
		conditions = append(conditions, fmt.Sprintf("price >= $%d", len(args)))
	}
	if filter.MaxPrice > 0 {
		args = append(args, filter.MaxPrice)
		conditions = append(conditions, fmt.Sprintf("price <= $%d", len(args)))
	}

	where := strings.Join(conditions, " AND ")
	var total int64
	if err := s.pool.QueryRow(ctx, "SELECT COUNT(*) FROM product WHERE "+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	orderBy := "created_at DESC"
	switch filter.Sort {
	case "priceAsc":
		orderBy = "price ASC"
	case "priceDesc":
		orderBy = "price DESC"
	case "viewDesc":
		orderBy = "view_count DESC"
	}
	orderBy += ", id DESC"

	args = append(args, filter.Size, filter.Page*filter.Size)
	rows, err := s.pool.Query(ctx,
		fmt.Sprintf("SELECT %s FROM product WHERE %s ORDER BY %s LIMIT $%d OFFSET $%d",
			productColumns, where, orderBy, len(args)-1, len(args)), args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	products := []Product{}
	for rows.Next() {
		product, err := scanProduct(rows)
		if err != nil {
			return nil, 0, err
		}
		products = append(products, product)
	}
	if err = rows.Err(); err != nil {
		return nil, 0, err
	}
	if err = s.loadImages(ctx, products); err != nil {
		return nil, 0, err
	}
	return products, total, nil
}

func (s *PgxStore) GetProduct(ctx context.Context, id int64) (Product, error) {
	var product Product
	err := s.pool.QueryRow(ctx, "SELECT "+productColumns+" FROM product WHERE id = $1", id).Scan(
		&product.ID, &product.SellerID, &product.Title, &product.Description, &product.CategoryID,
		&product.Price, &product.OriginalPrice, &product.Status, &product.Location, &product.ViewCount,
		&product.CreatedAt, &product.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Product{}, ErrNotFound
	}
	if err != nil {
		return Product{}, err
	}
	products := []Product{product}
	if err = s.loadImages(ctx, products); err != nil {
		return Product{}, err
	}
	return products[0], nil
}

func (s *PgxStore) CreateProduct(ctx context.Context, sellerID int64, req contract.CreateProductRequest) (int64, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	categoryID := req.CategoryId
	if categoryID == nil && req.CategoryName != nil && *req.CategoryName != "" {
		_, err = tx.Exec(ctx, `INSERT INTO category (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, *req.CategoryName)
		if err != nil {
			return 0, err
		}
		var id int
		if err = tx.QueryRow(ctx, `SELECT id::int FROM category WHERE name = $1`, *req.CategoryName).Scan(&id); err != nil {
			return 0, err
		}
		categoryID = &id
	}

	now := time.Now()
	var productID int64
	err = tx.QueryRow(ctx, `
		INSERT INTO product (seller_id, title, description, category_id, price, original_price, location, status, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'ON_SALE', $8, $8)
		RETURNING id`,
		sellerID, req.Title, req.Description, categoryID, req.Price, req.OriginalPrice, req.Location, now,
	).Scan(&productID)
	if err != nil {
		return 0, err
	}

	if req.Images != nil {
		for index, url := range *req.Images {
			if _, err = tx.Exec(ctx, `
				INSERT INTO product_image (product_id, url, sort_order) VALUES ($1, $2, $3)`,
				productID, url, index,
			); err != nil {
				return 0, err
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	return productID, nil
}

func checkProductOwner(ctx context.Context, queryRow func(context.Context, string, ...any) pgx.Row, id, sellerID int64, forbiddenMessage string) error {
	var ownerID int64
	err := queryRow(ctx, `SELECT seller_id FROM product WHERE id = $1`, id).Scan(&ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return &DomainError{Status: 404, Message: "商品不存在"}
	}
	if err != nil {
		return err
	}
	if ownerID != sellerID {
		return &DomainError{Status: 403, Message: forbiddenMessage}
	}
	return nil
}

func (s *PgxStore) UpdateProduct(ctx context.Context, id, sellerID int64, req contract.UpdateProductRequest) error {
	if req.Price != nil && *req.Price <= 0 {
		return &DomainError{Status: 400, Message: "价格必须大于 0"}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err = checkProductOwner(ctx, tx.QueryRow, id, sellerID, "无权修改此商品"); err != nil {
		return err
	}

	categoryID := req.CategoryId
	if categoryID == nil && req.CategoryName != nil && strings.TrimSpace(*req.CategoryName) != "" {
		categoryName := strings.TrimSpace(*req.CategoryName)
		if _, err = tx.Exec(ctx, `INSERT INTO category (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`, categoryName); err != nil {
			return err
		}
		var resolvedID int
		if err = tx.QueryRow(ctx, `SELECT id::int FROM category WHERE name = $1`, categoryName).Scan(&resolvedID); err != nil {
			return err
		}
		categoryID = &resolvedID
	}

	_, err = tx.Exec(ctx, `
		UPDATE product SET
			title = COALESCE($1, title),
			description = COALESCE($2, description),
			category_id = COALESCE($3, category_id),
			price = COALESCE($4, price),
			original_price = COALESCE($5, original_price),
			location = COALESCE($6, location),
			updated_at = $7
		WHERE id = $8 AND seller_id = $9`,
		req.Title, req.Description, categoryID, req.Price, req.OriginalPrice, req.Location, time.Now(), id, sellerID,
	)
	if err != nil {
		return err
	}
	if req.Images != nil {
		if _, err = tx.Exec(ctx, `DELETE FROM product_image WHERE product_id = $1`, id); err != nil {
			return err
		}
		for index, url := range *req.Images {
			if _, err = tx.Exec(ctx, `INSERT INTO product_image (product_id, url, sort_order) VALUES ($1, $2, $3)`, id, url, index); err != nil {
				return err
			}
		}
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) DeleteProduct(ctx context.Context, id, sellerID int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var ownerID int64
	var status string
	err = tx.QueryRow(ctx, `SELECT seller_id, status FROM product WHERE id = $1 FOR UPDATE`, id).Scan(&ownerID, &status)
	if errors.Is(err, pgx.ErrNoRows) || status == "DELETED" {
		return &DomainError{Status: 404, Message: "商品不存在"}
	}
	if err != nil {
		return err
	}
	if ownerID != sellerID {
		return &DomainError{Status: 403, Message: "无权删除此商品"}
	}
	activeOrder, err := hasActiveOrder(ctx, tx, id)
	if err != nil {
		return err
	}
	if activeOrder {
		return &DomainError{Status: 400, Message: "交易中的商品不能删除"}
	}
	if _, err = tx.Exec(ctx, `UPDATE product SET status = 'DELETED', updated_at = $1 WHERE id = $2 AND seller_id = $3`, time.Now(), id, sellerID); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM favorite WHERE product_id = $1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) UpdateProductStatus(ctx context.Context, id, sellerID int64, status string) error {
	switch status {
	case "ON_SALE", "RESERVED", "SOLD", "DELETED":
	default:
		return &DomainError{Status: 400, Message: "无效的商品状态"}
	}
	if status == "RESERVED" || status == "DELETED" {
		return &DomainError{Status: 400, Message: "RESERVED 和 DELETED 只能由订单或删除流程设置"}
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	var ownerID int64
	var currentStatus string
	if err = tx.QueryRow(ctx, `SELECT seller_id, status FROM product WHERE id = $1 FOR UPDATE`, id).
		Scan(&ownerID, &currentStatus); errors.Is(err, pgx.ErrNoRows) {
		return &DomainError{Status: 404, Message: "商品不存在"}
	} else if err != nil {
		return err
	}
	if ownerID != sellerID {
		return &DomainError{Status: 403, Message: "无权修改此商品"}
	}
	if currentStatus != "ON_SALE" && currentStatus != "SOLD" {
		return &DomainError{Status: 400, Message: "当前商品状态不允许手动切换"}
	}
	activeOrder, err := hasActiveOrder(ctx, tx, id)
	if err != nil {
		return err
	}
	if activeOrder {
		if status == "ON_SALE" {
			return &DomainError{Status: 409, Message: "商品仍有进行中的订单，不能重新上架"}
		}
		return &DomainError{Status: 409, Message: "商品仍有进行中的订单，不能手动标记已售"}
	}
	if _, err = tx.Exec(ctx, `
		UPDATE product SET status = $1, updated_at = $2
		WHERE id = $3 AND seller_id = $4 AND status = $5`,
		status, time.Now(), id, sellerID, currentStatus); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) IncreaseView(ctx context.Context, id int64) error {
	_, err := s.pool.Exec(ctx, `UPDATE product SET view_count = view_count + 1 WHERE id = $1`, id)
	return err
}

func (s *PgxStore) ListCategories(ctx context.Context) ([]Category, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name FROM category ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	categories := []Category{}
	for rows.Next() {
		var category Category
		if err = rows.Scan(&category.ID, &category.Name); err != nil {
			return nil, err
		}
		categories = append(categories, category)
	}
	return categories, rows.Err()
}

func (s *PgxStore) UpdateUserProfile(ctx context.Context, userID int64, name, studentID, phone, campus, major, grade, bio, avatarURL *string, studentIDFallback string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	now := time.Now()
	if phone != nil {
		if _, err = tx.Exec(ctx, `UPDATE "user" SET phone = $1, updated_at = $2 WHERE id = $3`, nullableString(*phone), now, userID); err != nil {
			return err
		}
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO user_profile (user_id, name, student_id, campus, major, grade, bio, avatar_url, credit, created_at, updated_at)
		VALUES ($1, $2, COALESCE($3, $4), $5, $6, $7, $8, $9, 700, $10, $10)
		ON CONFLICT (user_id) DO UPDATE SET
			name = COALESCE($2, user_profile.name),
			student_id = COALESCE($3, user_profile.student_id),
			campus = COALESCE($5, user_profile.campus),
			major = COALESCE($6, user_profile.major),
			grade = COALESCE($7, user_profile.grade),
			bio = COALESCE($8, user_profile.bio),
			avatar_url = COALESCE($9, user_profile.avatar_url),
			updated_at = $10`,
		userID, name, studentID, studentIDFallback, campus, major, grade, bio, avatarURL, now,
	)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *PgxStore) CountUserProducts(ctx context.Context, userID int64) (int64, int64, error) {
	var selling, sold int64
	err := s.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE status = 'ON_SALE'),
			COUNT(*) FILTER (WHERE status = 'SOLD')
		FROM product WHERE seller_id = $1`, userID,
	).Scan(&selling, &sold)
	return selling, sold, err
}

func (s *PgxStore) ListUserProducts(ctx context.Context, userID int64, status string, page PageOptions) ([]Product, error) {
	limit, offset := normalizePage(page, 100, 200)
	args := []interface{}{userID}
	query := "SELECT " + productColumns + " FROM product WHERE seller_id = $1 AND status <> 'DELETED'"
	if status != "" && status != "ALL" {
		args = append(args, status)
		query += fmt.Sprintf(" AND status = $%d", len(args))
	}
	args = append(args, limit, offset)
	query += fmt.Sprintf(" ORDER BY created_at DESC, id DESC LIMIT $%d OFFSET $%d", len(args)-1, len(args))
	rows, err := s.pool.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	products := []Product{}
	for rows.Next() {
		product, err := scanProduct(rows)
		if err != nil {
			return nil, err
		}
		products = append(products, product)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = s.loadImages(ctx, products); err != nil {
		return nil, err
	}
	return products, nil
}

func (s *PgxStore) ListFavorites(ctx context.Context, userID int64, page PageOptions) ([]FavoriteItem, error) {
	limit, offset := normalizePage(page, 50, 100)
	rows, err := s.pool.Query(ctx, `
		SELECT f.id, f.user_id, f.product_id, f.created_at,
			p.id, p.seller_id, p.title, p.description, p.category_id, p.price::float8,
			p.original_price::float8, p.status, COALESCE(p.location, ''), p.view_count, p.created_at, p.updated_at
		FROM favorite f JOIN product p ON p.id = f.product_id
		WHERE f.user_id = $1 AND p.status <> 'DELETED'
		ORDER BY f.created_at DESC, f.id DESC LIMIT $2 OFFSET $3`, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []FavoriteItem{}
	products := []Product{}
	for rows.Next() {
		var item FavoriteItem
		var product Product
		if err = rows.Scan(
			&item.ID, &item.UserID, &item.ProductID, &item.CreatedAt,
			&product.ID, &product.SellerID, &product.Title, &product.Description, &product.CategoryID,
			&product.Price, &product.OriginalPrice, &product.Status, &product.Location, &product.ViewCount,
			&product.CreatedAt, &product.UpdatedAt,
		); err != nil {
			return nil, err
		}
		item.Product = product
		items = append(items, item)
		products = append(products, product)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = s.loadImages(ctx, products); err != nil {
		return nil, err
	}
	for index := range items {
		items[index].Product = products[index]
	}
	return items, nil
}

func (s *PgxStore) AddFavorite(ctx context.Context, userID, productID int64) (FavoriteItem, error) {
	now := time.Now()
	_, err := s.pool.Exec(ctx, `
		INSERT INTO favorite (user_id, product_id, created_at) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, product_id) DO NOTHING`, userID, productID, now)
	if err != nil {
		return FavoriteItem{}, err
	}
	product, err := s.GetProduct(ctx, productID)
	if err != nil {
		return FavoriteItem{}, err
	}
	var item FavoriteItem
	if err = s.pool.QueryRow(ctx, `
		SELECT id, user_id, product_id, created_at FROM favorite WHERE user_id = $1 AND product_id = $2`,
		userID, productID,
	).Scan(&item.ID, &item.UserID, &item.ProductID, &item.CreatedAt); err != nil {
		return FavoriteItem{}, err
	}
	item.Product = product
	return item, nil
}

func (s *PgxStore) RemoveFavorite(ctx context.Context, userID, productID int64) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM favorite WHERE user_id = $1 AND product_id = $2`, userID, productID)
	return err
}

func (s *PgxStore) IsFavorited(ctx context.Context, userID, productID int64) (bool, error) {
	var exists bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS(SELECT 1 FROM favorite WHERE user_id = $1 AND product_id = $2)`, userID, productID,
	).Scan(&exists)
	return exists, err
}

func (s *PgxStore) ListProductsByIDs(ctx context.Context, ids []int64) ([]Product, error) {
	if len(ids) == 0 {
		return []Product{}, nil
	}
	rows, err := s.pool.Query(ctx, "SELECT "+productColumns+" FROM product WHERE id = ANY($1::bigint[])", ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	products := []Product{}
	for rows.Next() {
		product, err := scanProduct(rows)
		if err != nil {
			return nil, err
		}
		products = append(products, product)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	if err = s.loadImages(ctx, products); err != nil {
		return nil, err
	}
	return products, nil
}
