package handler

import (
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
)

func strPtrIfNonEmpty(value string) *string {
	if value == "" {
		return nil
	}
	v := value
	return &v
}

func strPtr(value string) *string {
	v := value
	return &v
}

func intPtr(value int) *int {
	v := value
	return &v
}

func int64Ptr(value int64) *int64 {
	v := value
	return &v
}

func float32Ptr(value float64) *float32 {
	v := float32(value)
	return &v
}

func timePtr(value time.Time) *time.Time {
	v := value
	return &v
}

func toContractProfile(profile store.Profile) *contract.UserProfile {
	return &contract.UserProfile{
		Id:        profile.ID,
		UserId:    profile.UserID,
		Name:      strPtr(profile.Name),
		StudentId: strPtrIfNonEmpty(profile.StudentID),
		AvatarUrl: strPtrIfNonEmpty(profile.AvatarURL),
		Campus:    strPtrIfNonEmpty(profile.Campus),
		Major:     strPtrIfNonEmpty(profile.Major),
		Grade:     strPtrIfNonEmpty(profile.Grade),
		Bio:       strPtrIfNonEmpty(profile.Bio),
		Credit:    intPtr(profile.Credit),
	}
}

func toContractUser(user store.User, profile store.Profile) contract.User {
	createdAt := user.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	updatedAt := user.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = createdAt
	}
	return contract.User{
		Id:        user.ID,
		StudentId: user.StudentID,
		Phone:     strPtrIfNonEmpty(user.Phone),
		Role:      strPtrIfNonEmpty(user.Role),
		Avatar:    strPtrIfNonEmpty(profile.AvatarURL),
		CreatedAt: createdAt,
		UpdatedAt: updatedAt,
		Profile:   toContractProfile(profile),
	}
}

func toContractUserFromLoaded(item *store.UserWithProfile, fallbackID int64) contract.User {
	if item == nil {
		now := time.Now()
		return contract.User{
			Id:        fallbackID,
			StudentId: "",
			CreatedAt: now,
			UpdatedAt: now,
		}
	}
	profile := store.Profile{UserID: item.User.ID, Name: item.User.StudentID, StudentID: item.User.StudentID, Credit: 700}
	if item.Profile != nil {
		profile = *item.Profile
	}
	return toContractUser(item.User, profile)
}

func toContractPublicUserProfile(user store.User, profile store.Profile, selling, sold int64) contract.PublicUserProfile {
	createdAt := user.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	updatedAt := user.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = createdAt
	}
	return contract.PublicUserProfile{
		Id:           user.ID,
		StudentId:    user.StudentID,
		Phone:        strPtr(user.Phone),
		Role:         strPtr(user.Role),
		Avatar:       strPtr(profile.AvatarURL),
		AvatarUrl:    strPtr(profile.AvatarURL),
		Name:         strPtr(profile.Name),
		Campus:       strPtr(profile.Campus),
		Major:        strPtr(profile.Major),
		Grade:        strPtr(profile.Grade),
		Bio:          strPtr(profile.Bio),
		Credit:       intPtr(profile.Credit),
		SellingCount: int64Ptr(selling),
		SoldCount:    int64Ptr(sold),
		CreatedAt:    createdAt,
		UpdatedAt:    updatedAt,
		JoinAt:       timePtr(createdAt),
		Profile:      toContractProfile(profile),
	}
}

func toContractProduct(product store.Product) contract.Product {
	images := make([]contract.ProductImage, 0, len(product.Images))
	for index, url := range product.Images {
		images = append(images, contract.ProductImage{
			Id:        int64(index + 1),
			ProductId: product.ID,
			Url:       url,
		})
	}
	var cat *contract.Category
	if product.Category != nil {
		cat = &contract.Category{
			Id:   product.Category.ID,
			Name: product.Category.Name,
		}
	}
	var origPrice *float32
	if product.OriginalPrice != nil {
		v := float32(*product.OriginalPrice)
		origPrice = &v
	}
	return contract.Product{
		Id:            product.ID,
		SellerId:      product.SellerID,
		Title:         product.Title,
		Description:   product.Description,
		CategoryId:    product.CategoryID,
		Category:      cat,
		Price:         float32(product.Price),
		OriginalPrice: origPrice,
		Status:        contract.ProductStatus(product.Status),
		Location:      strPtrIfNonEmpty(product.Location),
		ViewCount:     product.ViewCount,
		CreatedAt:     product.CreatedAt,
		UpdatedAt:     product.UpdatedAt,
		Images:        images,
		Seller:        toContractUserFromLoaded(product.Seller, product.SellerID),
	}
}

func toContractOrder(order store.Order) contract.Order {
	return contract.Order{
		Id:            order.ID,
		OrderNo:       order.OrderNo,
		ProductId:     order.ProductID,
		BuyerId:       order.BuyerID,
		SellerId:      order.SellerID,
		PriceSnapshot: float32(order.PriceSnapshot),
		Status:        contract.OrderStatus(order.Status),
		MeetLocation:  strPtr(order.MeetLocation),
		MeetTime:      order.MeetTime,
		CreatedAt:     order.CreatedAt,
		UpdatedAt:     order.UpdatedAt,
	}
}

func toContractChatMessage(message store.ChatMessage, recalledAt *time.Time) contract.ChatMessage {
	return contract.ChatMessage{
		Id:         message.ID,
		SessionId:  message.SessionID,
		SenderId:   message.SenderID,
		Content:    message.Content,
		Type:       contract.ChatMessageType(message.Type),
		IsRecalled: message.IsRecalled,
		IsRead:     message.IsRead,
		CreatedAt:  message.CreatedAt,
		RecalledAt: recalledAt,
	}
}

func toContractChatSession(session store.ChatSession, viewerID int64) contract.ChatSession {
	unread := int(session.UnreadCount)
	lastTime := session.UpdatedAt
	out := contract.ChatSession{
		Id:          session.ID,
		ProductId:   session.ProductID,
		BuyerId:     session.BuyerID,
		SellerId:    session.SellerID,
		CreatedAt:   session.CreatedAt,
		UpdatedAt:   session.UpdatedAt,
		UnreadCount: &unread,
		LastTime:    &lastTime,
	}

	partnerID := session.SellerID
	partnerUser := session.Seller
	if viewerID == session.SellerID {
		partnerID = session.BuyerID
		partnerUser = session.Buyer
	}
	if partnerID > 0 {
		out.PartnerId = int64Ptr(partnerID)
	}
	if name, avatar := displayNameFromUser(partnerUser); name != "" || avatar != "" {
		out.PartnerName = strPtrIfNonEmpty(name)
		out.PartnerAvatar = strPtrIfNonEmpty(avatar)
	}
	if session.Buyer != nil {
		buyer := toContractUserFromLoaded(session.Buyer, session.BuyerID)
		out.Buyer = &buyer
	}
	if session.Seller != nil {
		seller := toContractUserFromLoaded(session.Seller, session.SellerID)
		out.Seller = &seller
	}
	if session.Product != nil {
		prod := toContractProduct(*session.Product)
		out.Product = &prod
		out.ProductTitle = strPtr(session.Product.Title)
		out.ProductPrice = float32Ptr(session.Product.Price)
		if len(session.Product.Images) > 0 {
			out.ProductThumbnail = strPtr(session.Product.Images[0])
		}
	}
	if session.LastMessage != nil {
		msg := toContractChatMessage(*session.LastMessage, nil)
		out.LastMessage = &msg
		msgTime := session.LastMessage.CreatedAt
		out.LastTime = &msgTime
	}
	return out
}

func toContractFavorite(item store.FavoriteItem) contract.FavoriteItem {
	return contract.FavoriteItem{
		Id:        item.ID,
		UserId:    item.UserID,
		ProductId: item.ProductID,
		CreatedAt: item.CreatedAt,
		Product:   toContractProduct(item.Product),
	}
}

func toContractFacets(facets map[string]map[string]int64) *contract.ProductFacets {
	if facets == nil {
		return nil
	}
	out := &contract.ProductFacets{}
	if cats, ok := facets["categoryId"]; ok {
		out.CategoryId = &cats
	}
	if locs, ok := facets["location"]; ok {
		out.Location = &locs
	}
	return out
}

func displayNameFromUser(u *store.UserWithProfile) (string, string) {
	if u == nil {
		return "", ""
	}
	if u.Profile != nil {
		name := strings.TrimSpace(u.Profile.Name)
		if name != "" {
			return name, u.Profile.AvatarURL
		}
		return u.User.StudentID, u.Profile.AvatarURL
	}
	return u.User.StudentID, ""
}
