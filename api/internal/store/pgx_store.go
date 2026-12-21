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
		INSERT INTO user (student_id, phone, password_hash, role, enabled, created_at, updated_at)
		VALUES ($1, $2, $3, 'USER', true, $4, $4)
		RETURNING id, student_id, COALESCE(phone, ''), password_hash, role, enabled`,
		studentID, nullableString(phone), passwordHash, now,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled)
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
		SELECT id, student_id, COALESCE(phone, ''), password_hash, role, enabled
		FROM user WHERE student_id = $1 OR phone = $2 LIMIT 1`,
		identifier, identifier,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

func (s *PgxStore) FindUserByID(ctx context.Context, id int64) (User, error) {
	var user User
	err := s.pool.QueryRow(ctx, `
		SELECT id, student_id, COALESCE(phone, ''), password_hash, role, enabled
		FROM user WHERE id = $1`, id,
	).Scan(&user.ID, &user.StudentID, &user.Phone, &user.PasswordHash, &user.Role, &user.Enabled)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNotFound
	}
	return user, err
}

func (s *PgxStore) UpdatePassword(ctx context.Context, userID int64, passwordHash string, at time.Time) error {
	_, err := s.pool.Exec(ctx, `UPDATE user SET password_hash = $1, updated_at = $2 WHERE id = $3`, passwordHash, at, userID)
	return err
}

func (s *PgxStore) FindProfile(ctx context.Context, userID int64) (Profile, error) {
	var profile Profile
	err := s.pool.QueryRow(ctx, `
		SELECT id, user_id, COALESCE(name, ''), COALESCE(student_id, ''), COALESCE(avatar_url, ''), credit
		FROM user_profile WHERE user_id = $1`, userID,
	).Scan(&profile.ID, &profile.UserID, &profile.Name, &profile.StudentID, &profile.AvatarURL, &profile.Credit)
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

	_, err = tx.Exec(ctx, `
		UPDATE refresh_session SET revoked_at = $1, replaced_by_token_hash = $2, updated_at = $1
		WHERE token_hash = $3 AND revoked_at IS NULL`,
		now, nextHash, currentHash,
	)
	if err != nil {
		return err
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

func (s *PgxStore) loadImages(ctx context.Context, products []Product) error {
	if len(products) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(products))
	byID := make(map[int64]int, len(products))
	for index, product := range products {
		ids = append(ids, product.ID)
		byID[product.ID] = index
	}

	rows, err := s.pool.Query(ctx, `
		SELECT product_id, url FROM product_image
		WHERE product_id = ANY($1::bigint[]) ORDER BY sort_order, id`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var productID int64
		var url string
		if err = rows.Scan(&productID, &url); err != nil {
			return err
		}
		if index, ok := byID[productID]; ok {
			products[index].Images = append(products[index].Images, url)
		}
	}
	return rows.Err()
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

func (s *PgxStore) UpdateProduct(ctx context.Context, id, sellerID int64, req contract.UpdateProductRequest) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE product SET
			title = COALESCE($1, title),
			description = COALESCE($2, description),
			category_id = COALESCE($3, category_id),
			price = COALESCE($4, price),
			original_price = COALESCE($5, original_price),
			location = COALESCE($6, location),
			updated_at = $7
		WHERE id = $8 AND seller_id = $9`,
		req.Title, req.Description, req.CategoryId, req.Price, req.OriginalPrice, req.Location, time.Now(), id, sellerID,
	)
	return err
}

func (s *PgxStore) DeleteProduct(ctx context.Context, id, sellerID int64) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM product WHERE id = $1 AND seller_id = $2`, id, sellerID)
	return err
}

func (s *PgxStore) UpdateProductStatus(ctx context.Context, id, sellerID int64, status string) error {
	_, err := s.pool.Exec(ctx, `
		UPDATE product SET status = $1, updated_at = $2
		WHERE id = $3 AND seller_id = $4 AND status IN ('ON_SALE','RESERVED','SOLD','DELETED')`,
		status, time.Now(), id, sellerID,
	)
	return err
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
