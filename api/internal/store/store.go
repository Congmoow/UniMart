package store

import (
	"context"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
)

type User struct {
	ID           int64
	StudentID    string
	Phone        string
	PasswordHash string
	Role         string
	Enabled      bool
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

type Profile struct {
	ID        int64
	UserID    int64
	Name      string
	StudentID string
	AvatarURL string
	Campus    string
	Major     string
	Grade     string
	Bio       string
	Credit    int
}

type UserWithProfile struct {
	User    User
	Profile *Profile
}

type RefreshSession struct {
	ID        int64
	UserID    int64
	TokenHash string
	ExpiresAt time.Time
	RevokedAt *time.Time
}

type Product struct {
	ID            int64
	SellerID      int64
	Title         string
	Description   string
	CategoryID    *int64
	Category      *Category
	Price         float64
	OriginalPrice *float64
	Status        string
	Location      string
	ViewCount     int64
	CreatedAt     time.Time
	UpdatedAt     time.Time
	Images        []string
	Seller        *UserWithProfile
}

type Category struct {
	ID           int64
	Name         string
	ProductCount int64
}

type ProductFilter struct {
	Keyword    string
	CategoryID int64
	Location   string
	MinPrice   float64
	MaxPrice   float64
	Sort       string
	Page       int
	Size       int
}

type PageOptions struct {
	Limit  int
	Offset int
}

type MessageQueryOptions struct {
	BeforeID int64
	Limit    int
}

type AuthStore interface {
	CreateUser(ctx context.Context, studentID, phone, passwordHash, name string) (User, error)
	FindUserByStudentIDOrPhone(ctx context.Context, identifier string) (User, error)
	FindUserByID(ctx context.Context, id int64) (User, error)
	UpdatePassword(ctx context.Context, userID int64, passwordHash string, at time.Time) error
	FindProfile(ctx context.Context, userID int64) (Profile, error)

	CreateRefreshSession(ctx context.Context, userID int64, tokenHash, userAgent, ip string, expiresAt time.Time) error
	FindRefreshSession(ctx context.Context, tokenHash string) (RefreshSession, error)
	RotateRefreshSession(ctx context.Context, currentHash, nextHash, userAgent, ip string, expiresAt, now time.Time) error
	RevokeRefreshSession(ctx context.Context, tokenHash string, at time.Time) error
	RevokeAllRefreshSessions(ctx context.Context, userID int64, at time.Time) error
}

type ProductStore interface {
	ListProducts(ctx context.Context, filter ProductFilter) ([]Product, int64, error)
	ListProductsByIDs(ctx context.Context, ids []int64) ([]Product, error)
	GetProduct(ctx context.Context, id int64) (Product, error)
	CreateProduct(ctx context.Context, sellerID int64, req contract.CreateProductRequest) (int64, error)
	UpdateProduct(ctx context.Context, id, sellerID int64, req contract.UpdateProductRequest) error
	DeleteProduct(ctx context.Context, id, sellerID int64) error
	UpdateProductStatus(ctx context.Context, id, sellerID int64, status string) error
	IncreaseView(ctx context.Context, id int64) error
	ListCategories(ctx context.Context) ([]Category, error)
}

type UserStore interface {
	FindUserByID(ctx context.Context, id int64) (User, error)
	FindProfile(ctx context.Context, userID int64) (Profile, error)
	UpdateUserProfile(ctx context.Context, userID int64, name, studentID, phone, campus, major, grade, bio, avatarURL *string, studentIDFallback string) error
	CountUserProducts(ctx context.Context, userID int64) (int64, int64, error)
	ListUserProducts(ctx context.Context, userID int64, status string, page PageOptions) ([]Product, error)
}

type FavoriteStore interface {
	GetProduct(ctx context.Context, id int64) (Product, error)
	ListFavorites(ctx context.Context, userID int64, page PageOptions) ([]FavoriteItem, error)
	AddFavorite(ctx context.Context, userID, productID int64) (FavoriteItem, error)
	RemoveFavorite(ctx context.Context, userID, productID int64) error
	IsFavorited(ctx context.Context, userID, productID int64) (bool, error)
}

type OrderStore interface {
	FindUserByID(ctx context.Context, id int64) (User, error)
	FindProfile(ctx context.Context, userID int64) (Profile, error)
	GetProduct(ctx context.Context, id int64) (Product, error)
	CreateOrder(ctx context.Context, buyerID int64, req contract.CreateOrderRequest) (Order, error)
	GetOrder(ctx context.Context, orderID int64) (Order, error)
	ListOrdersByBuyer(ctx context.Context, buyerID int64, status string, page PageOptions) ([]Order, error)
	ListOrdersBySeller(ctx context.Context, sellerID int64, status string, page PageOptions) ([]Order, error)
	ShipOrder(ctx context.Context, userID, orderID int64) (Order, error)
	CompleteOrder(ctx context.Context, userID, orderID int64) (Order, error)
	CancelOrder(ctx context.Context, userID, orderID int64) (Order, error)
	StartChatSession(ctx context.Context, userID, productID int64) (ChatSession, error)
	SendChatMessage(ctx context.Context, userID, sessionID int64, content, msgType string) (ChatMessage, error)
}

type ChatStore interface {
	StartChatSession(ctx context.Context, userID, productID int64) (ChatSession, error)
	CheckChatSessionAccess(ctx context.Context, userID, sessionID int64) error
	ListChatSessions(ctx context.Context, userID int64, page PageOptions) ([]ChatSession, error)
	ListChatMessages(ctx context.Context, userID, sessionID int64, opts MessageQueryOptions) ([]ChatMessage, error)
	SendChatMessage(ctx context.Context, userID, sessionID int64, content, msgType string) (ChatMessage, error)
	MarkChatRead(ctx context.Context, userID, sessionID int64) error
	RecallChatMessage(ctx context.Context, userID, messageID int64) (ChatMessage, error)
}

type AdminStore interface {
	RevokeAllRefreshSessions(ctx context.Context, userID int64, at time.Time) error
	AdminStatistics(ctx context.Context) (AdminStats, error)
	AdminListUsers(ctx context.Context, keyword string, page, size int) ([]User, int64, error)
	AdminToggleUser(ctx context.Context, userID int64) (User, error)
	AdminListProducts(ctx context.Context, keyword string, page, size int) ([]Product, int64, error)
	AdminDeleteProduct(ctx context.Context, productID int64) error
	AdminListOrders(ctx context.Context, keyword string, page, size int) ([]Order, int64, error)
	AdminListCategories(ctx context.Context) ([]Category, error)
	AdminCreateCategory(ctx context.Context, name string) (Category, error)
	AdminDeleteCategory(ctx context.Context, categoryID int64) error
}

// Store composes all domain repositories implemented by PgxStore.
type Store interface {
	AuthStore
	ProductStore
	UserStore
	FavoriteStore
	OrderStore
	ChatStore
	AdminStore
}

type ChatSession struct {
	ID          int64
	ProductID   int64
	BuyerID     int64
	SellerID    int64
	CreatedAt   time.Time
	UpdatedAt   time.Time
	Product     *Product
	Buyer       *UserWithProfile
	Seller      *UserWithProfile
	LastMessage *ChatMessage
	UnreadCount int64
}

type ChatMessage struct {
	ID         int64
	SessionID  int64
	SenderID   int64
	Content    string
	Type       string
	IsRecalled bool
	IsRead     bool
	CreatedAt  time.Time
}

type OrderStatusCount struct {
	Status string `json:"status"`
	Count  int64  `json:"count"`
}

type SalesTrendPoint struct {
	Date   string  `json:"date"`
	Amount float64 `json:"amount"`
}

type UserGrowthPoint struct {
	Month    string `json:"month"`
	Users    int64  `json:"users"`
	NewUsers int64  `json:"newUsers"`
}

type AdminStats struct {
	TotalUsers              int64
	TotalProducts           int64
	TotalOrders             int64
	ActiveUsers             int64
	TodayUsers              int64
	TodayProducts           int64
	TodayOrders             int64
	OrderStatusDistribution []OrderStatusCount
	SalesTrend              []SalesTrendPoint
	UserGrowthTrend         []UserGrowthPoint
}

type Order struct {
	ID            int64
	OrderNo       string
	ProductID     int64
	BuyerID       int64
	SellerID      int64
	PriceSnapshot float64
	Status        string
	MeetLocation  string
	MeetTime      *time.Time
	ContactName   string
	ContactPhone  string
	Remark        string
	SystemMessage *ChatMessage
	CreatedAt     time.Time
	UpdatedAt     time.Time
	Product       *Product
	Buyer         *UserWithProfile
	Seller        *UserWithProfile
}

type DomainError struct {
	Status  int
	Message string
}

func (e *DomainError) Error() string { return e.Message }

type FavoriteItem struct {
	ID        int64
	UserID    int64
	ProductID int64
	CreatedAt time.Time
	Product   Product
}
