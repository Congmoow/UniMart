package store

import (
	"context"
	"fmt"
	"log"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/migrate"
	"github.com/Congmoow/UniMart/api/migrations"
	"github.com/jackc/pgx/v5/pgxpool"
)

func openIntegrationStore(t *testing.T) (*PgxStore, *pgxpool.Pool) {
	t.Helper()
	databaseURL := os.Getenv("TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping pgx integration tests")
	}

	ctx := context.Background()
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	t.Cleanup(pool.Close)

	runner := migrate.New(pool, migrations.Files, log.Printf)
	if err = runner.Run(ctx); err != nil {
		t.Fatalf("run migrations: %v", err)
	}

	_, err = pool.Exec(ctx, `
		TRUNCATE TABLE
			chat_message, chat_session, favorite, orders, product_image,
			product, refresh_session, user_profile, "user"
		RESTART IDENTITY CASCADE`)
	if err != nil {
		t.Fatalf("reset tables: %v", err)
	}
	return NewPgxStore(pool), pool
}

func TestPgxStoreEndToEndWorkflow(t *testing.T) {
	s, _ := openIntegrationStore(t)
	ctx := context.Background()

	seller, err := s.CreateUser(ctx, "20260001", "13800000001", "hash-seller", "Seller")
	if err != nil {
		t.Fatalf("create seller: %v", err)
	}
	buyer, err := s.CreateUser(ctx, "20260002", "13800000002", "hash-buyer", "Buyer")
	if err != nil {
		t.Fatalf("create buyer: %v", err)
	}
	if seller.CreatedAt.IsZero() {
		t.Fatal("expected CreatedAt on created user")
	}
	if _, err = s.FindUserByStudentIDOrPhone(ctx, "13800000001"); err != nil {
		t.Fatalf("find seller by phone: %v", err)
	}
	if err = s.UpdatePassword(ctx, buyer.ID, "new-hash", time.Now()); err != nil {
		t.Fatalf("update password: %v", err)
	}
	updatedBuyer, err := s.FindUserByID(ctx, buyer.ID)
	if err != nil || updatedBuyer.PasswordHash != "new-hash" {
		t.Fatalf("expected updated password hash, got %+v err=%v", updatedBuyer, err)
	}

	newName := "Buyer Updated"
	newPhone := "13900000002"
	newCampus := "下沙校区"
	newMajor := "软件工程"
	newGrade := "2024级"
	newBio := "诚信交易"
	if err = s.UpdateUserProfile(ctx, buyer.ID, &newName, nil, &newPhone, &newCampus, &newMajor, &newGrade, &newBio, nil, buyer.StudentID); err != nil {
		t.Fatalf("update profile: %v", err)
	}
	profile, err := s.FindProfile(ctx, buyer.ID)
	if err != nil || profile.Name != newName || profile.Campus != newCampus || profile.Major != newMajor || profile.Grade != newGrade || profile.Bio != newBio {
		t.Fatalf("unexpected profile: %+v err=%v", profile, err)
	}

	// Refresh session lifecycle + replay protection
	expires := time.Now().Add(time.Hour)
	if err = s.CreateRefreshSession(ctx, buyer.ID, "hash-1", "test-agent", "127.0.0.1", expires); err != nil {
		t.Fatalf("create refresh session: %v", err)
	}
	if err = s.RotateRefreshSession(ctx, "hash-1", "hash-2", "test-agent", "127.0.0.1", expires, time.Now()); err != nil {
		t.Fatalf("rotate refresh session: %v", err)
	}
	if err = s.RotateRefreshSession(ctx, "hash-1", "hash-replay", "test-agent", "127.0.0.1", expires, time.Now()); err == nil {
		t.Fatal("expected replayed refresh rotation to fail")
	}
	oldSession, err := s.FindRefreshSession(ctx, "hash-1")
	if err != nil || oldSession.RevokedAt == nil {
		t.Fatalf("expected rotated old session revoked, got %+v err=%v", oldSession, err)
	}
	if err = s.RevokeAllRefreshSessions(ctx, buyer.ID, time.Now()); err != nil {
		t.Fatalf("revoke all refresh sessions: %v", err)
	}

	// Product CRUD including images, categoryName update, seller hydration and location filter
	images := []string{"/uploads/products/1.jpg", "/uploads/products/2.jpg"}
	categoryName := "数码产品"
	productID, err := s.CreateProduct(ctx, seller.ID, contract.CreateProductRequest{
		Title:        "Mechanical Keyboard",
		Description:  "Tactile switches",
		Price:        299.5,
		CategoryName: &categoryName,
		Location:     "北门",
		Images:       &images,
	})
	if err != nil {
		t.Fatalf("create product: %v", err)
	}
	newImages := []string{"/uploads/products/updated.jpg"}
	newTitle := "Custom Keyboard"
	updatedCategory := "书籍教材"
	if err = s.UpdateProduct(ctx, productID, buyer.ID, contract.UpdateProductRequest{Title: &newTitle}); err == nil {
		t.Fatal("expected buyer update to be rejected")
	}
	if err = s.DeleteProduct(ctx, productID, buyer.ID); err == nil {
		t.Fatal("expected buyer delete to be rejected")
	}
	if err = s.UpdateProduct(ctx, productID, seller.ID, contract.UpdateProductRequest{
		Title:        &newTitle,
		CategoryName: &updatedCategory,
		Images:       &newImages,
	}); err != nil {
		t.Fatalf("update product: %v", err)
	}
	product, err := s.GetProduct(ctx, productID)
	if err != nil || product.Title != newTitle || len(product.Images) != 1 || product.Images[0] != newImages[0] {
		t.Fatalf("unexpected updated product: %+v err=%v", product, err)
	}
	if product.Category == nil || product.Category.Name != updatedCategory {
		t.Fatalf("expected updated category %s, got %+v", updatedCategory, product.Category)
	}
	if product.Seller == nil || product.Seller.User.StudentID != seller.StudentID || product.Seller.Profile == nil || product.Seller.Profile.Name != "Seller" {
		t.Fatalf("expected hydrated seller on product, got %+v", product.Seller)
	}
	// Restore categoryName for category count assertion below.
	if err = s.UpdateProduct(ctx, productID, seller.ID, contract.UpdateProductRequest{CategoryName: &categoryName}); err != nil {
		t.Fatalf("restore category: %v", err)
	}
	listed, total, err := s.ListProducts(ctx, ProductFilter{Keyword: "Custom", Location: "北门", Page: 0, Size: 10})
	if err != nil || total != 1 || len(listed) != 1 {
		t.Fatalf("unexpected filtered list: total=%d len=%d err=%v", total, len(listed), err)
	}
	if err = s.IncreaseView(ctx, productID); err != nil {
		t.Fatalf("increase view: %v", err)
	}

	// Favorites
	if _, err = s.AddFavorite(ctx, buyer.ID, productID); err != nil {
		t.Fatalf("add favorite: %v", err)
	}
	favorited, err := s.IsFavorited(ctx, buyer.ID, productID)
	if err != nil || !favorited {
		t.Fatalf("expected favorited=true, got %v err=%v", favorited, err)
	}
	if err = s.RemoveFavorite(ctx, buyer.ID, productID); err != nil {
		t.Fatalf("remove favorite: %v", err)
	}

	// Order state machine: create -> ship -> complete
	order, err := s.CreateOrder(ctx, buyer.ID, contract.CreateOrderRequest{
		ProductId:    int(productID),
		MeetLocation: "Library",
		ContactPhone: "13900000002",
		ContactName:  "Buyer",
	})
	if err != nil {
		t.Fatalf("create order: %v", err)
	}
	if _, err = s.ShipOrder(ctx, buyer.ID, order.ID); err == nil {
		t.Fatal("buyer should not be able to ship order")
	}
	if order, err = s.ShipOrder(ctx, seller.ID, order.ID); err != nil || order.Status != "SHIPPED" {
		t.Fatalf("ship order failed: %+v err=%v", order, err)
	}
	if order, err = s.CompleteOrder(ctx, buyer.ID, order.ID); err != nil || order.Status != "COMPLETED" {
		t.Fatalf("complete order failed: %+v err=%v", order, err)
	}
	soldProduct, err := s.GetProduct(ctx, productID)
	if err != nil || soldProduct.Status != "SOLD" {
		t.Fatalf("expected SOLD product after completion, got %+v err=%v", soldProduct, err)
	}

	// Chat session + message (TEXT & IMAGE) + hydration + mark read + recall
	session, err := s.StartChatSession(ctx, buyer.ID, productID)
	if err != nil {
		t.Fatalf("start chat session: %v", err)
	}
	msg, err := s.SendChatMessage(ctx, buyer.ID, session.ID, "Hello!", "TEXT")
	if err != nil || msg.Type != "TEXT" {
		t.Fatalf("send chat message: %+v err=%v", msg, err)
	}
	imgMsg, err := s.SendChatMessage(ctx, buyer.ID, session.ID, "/uploads/chat/sample.png", "IMAGE")
	if err != nil || imgMsg.Type != "IMAGE" {
		t.Fatalf("send image message: %+v err=%v", imgMsg, err)
	}
	sellerSessions, err := s.ListChatSessions(ctx, seller.ID, PageOptions{Limit: 20})
	if err != nil || len(sellerSessions) != 1 || sellerSessions[0].UnreadCount != 2 || sellerSessions[0].Product == nil || sellerSessions[0].Buyer == nil || sellerSessions[0].LastMessage == nil {
		t.Fatalf("expected hydrated chat session with unread=2, got %+v err=%v", sellerSessions, err)
	}
	earlierMessages, err := s.ListChatMessages(ctx, buyer.ID, session.ID, MessageQueryOptions{BeforeID: imgMsg.ID, Limit: 10})
	if err != nil || len(earlierMessages) != 1 || earlierMessages[0].ID != msg.ID {
		t.Fatalf("expected beforeId cursor pagination to return first message, got %+v err=%v", earlierMessages, err)
	}
	buyerOrders, err := s.ListOrdersByBuyer(ctx, buyer.ID, "COMPLETED", PageOptions{Limit: 10})
	if err != nil || len(buyerOrders) != 1 || buyerOrders[0].Product == nil || buyerOrders[0].Buyer == nil || buyerOrders[0].Seller == nil {
		t.Fatalf("expected batch-hydrated buyer orders, got %+v err=%v", buyerOrders, err)
	}
	if err = s.MarkChatRead(ctx, seller.ID, session.ID); err != nil {
		t.Fatalf("mark chat read: %v", err)
	}
	recalled, err := s.RecallChatMessage(ctx, buyer.ID, msg.ID)
	if err != nil || !recalled.IsRecalled {
		t.Fatalf("recall message failed: %+v err=%v", recalled, err)
	}

	// Admin queries (specifically verifies AdminListOrders keyword filter, AdminCategories productCount, and stats series)
	stats, err := s.AdminStatistics(ctx)
	if err != nil {
		t.Fatalf("admin statistics: %v", err)
	}
	if stats.TotalUsers != 2 || stats.TotalProducts != 1 || stats.TotalOrders != 1 {
		t.Fatalf("unexpected stats counters: %+v", stats)
	}
	if len(stats.SalesTrend) != 7 || len(stats.UserGrowthTrend) != 6 || len(stats.OrderStatusDistribution) != 1 {
		t.Fatalf("unexpected stats series: %+v", stats)
	}
	adminOrders, orderTotal, err := s.AdminListOrders(ctx, order.OrderNo, 1, 20)
	if err != nil || orderTotal != 1 || len(adminOrders) != 1 {
		t.Fatalf("admin list orders by keyword failed: total=%d len=%d err=%v", orderTotal, len(adminOrders), err)
	}
	noMatchOrders, noMatchTotal, err := s.AdminListOrders(ctx, "NONEXISTENT-ORD", 1, 20)
	if err != nil || noMatchTotal != 0 || len(noMatchOrders) != 0 {
		t.Fatalf("expected 0 orders for unmatched keyword, got total=%d len=%d err=%v", noMatchTotal, len(noMatchOrders), err)
	}
	adminUsers, userTotal, err := s.AdminListUsers(ctx, "", 1, 20)
	if err != nil || userTotal != 2 || len(adminUsers) != 2 || adminUsers[0].CreatedAt.IsZero() {
		t.Fatalf("admin list users failed: total=%d users=%+v err=%v", userTotal, adminUsers, err)
	}
	toggled, err := s.AdminToggleUser(ctx, buyer.ID)
	if err != nil || toggled.Enabled {
		t.Fatalf("admin toggle user failed: %+v err=%v", toggled, err)
	}
	cats, err := s.AdminListCategories(ctx)
	if err != nil {
		t.Fatalf("admin list categories failed: %v", err)
	}
	var foundCategory bool
	for _, cat := range cats {
		if cat.Name == categoryName && cat.ProductCount == 1 {
			foundCategory = true
		}
	}
	if !foundCategory {
		t.Fatalf("expected %s with productCount=1 in %+v", categoryName, cats)
	}

	// Soft-deleting a product with completed orders and chat sessions must succeed
	// without violating FK constraints and keep historical records intact.
	if err = s.AdminDeleteProduct(ctx, productID); err != nil {
		t.Fatalf("admin soft-delete product failed: %v", err)
	}
	deletedProduct, err := s.GetProduct(ctx, productID)
	if err != nil || deletedProduct.Status != "DELETED" {
		t.Fatalf("expected soft-deleted product row to remain with status=DELETED, got %+v err=%v", deletedProduct, err)
	}
	if historicalOrder, orderErr := s.GetOrder(ctx, order.ID); orderErr != nil || historicalOrder.ProductID != productID {
		t.Fatalf("expected historical order intact after product soft-delete, got %+v err=%v", historicalOrder, orderErr)
	}
}

func TestPgxStorePreventsConcurrentOversell(t *testing.T) {
	s, _ := openIntegrationStore(t)
	ctx := context.Background()

	seller, err := s.CreateUser(ctx, "20261001", "13811110001", "hash", "Seller")
	if err != nil {
		t.Fatalf("create seller: %v", err)
	}
	b1, err := s.CreateUser(ctx, "20261002", "13811110002", "hash", "Buyer1")
	if err != nil {
		t.Fatalf("create buyer1: %v", err)
	}
	b2, err := s.CreateUser(ctx, "20261003", "13811110003", "hash", "Buyer2")
	if err != nil {
		t.Fatalf("create buyer2: %v", err)
	}

	productID, err := s.CreateProduct(ctx, seller.ID, contract.CreateProductRequest{
		Title:       "Single Item",
		Description: "Only one available",
		Price:       100,
		Location:    "南门",
	})
	if err != nil {
		t.Fatalf("create product: %v", err)
	}

	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for _, buyerID := range []int64{b1.ID, b2.ID} {
		wg.Add(1)
		go func(id int64) {
			defer wg.Done()
			_, createErr := s.CreateOrder(ctx, id, contract.CreateOrderRequest{
				ProductId:    int(productID),
				MeetLocation: "南门",
				ContactPhone: fmt.Sprintf("1390000000%d", id),
				ContactName:  "Buyer",
			})
			errs <- createErr
		}(buyerID)
	}
	wg.Wait()
	close(errs)

	successes := 0
	for createErr := range errs {
		if createErr == nil {
			successes++
		}
	}
	if successes != 1 {
		t.Fatalf("expected exactly 1 order to succeed, got %d", successes)
	}
}
