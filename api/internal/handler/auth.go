package handler

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/Congmoow/UniMart/api/internal/auth"
	"github.com/Congmoow/UniMart/api/internal/config"
	"github.com/Congmoow/UniMart/api/internal/contract"
	"github.com/Congmoow/UniMart/api/internal/store"
	"golang.org/x/crypto/bcrypt"
)

type contextKey string

const ClaimsKey contextKey = "claims"

var phonePattern = regexp.MustCompile(`^1[3-9][0-9]{9}$`)

type AuthHandler struct {
	store  store.Store
	auth   *auth.Manager
	config config.Config
}

func NewAuthHandler(s store.Store, manager *auth.Manager, cfg config.Config) *AuthHandler {
	return &AuthHandler{store: s, auth: manager, config: cfg}
}

type userResponse struct {
	ID        int64            `json:"id"`
	StudentID string           `json:"studentId"`
	Phone     string           `json:"phone,omitempty"`
	Role      string           `json:"role"`
	Avatar    string           `json:"avatar,omitempty"`
	CreatedAt time.Time        `json:"createdAt"`
	UpdatedAt time.Time        `json:"updatedAt"`
	Profile   *profileResponse `json:"profile,omitempty"`
}

type profileResponse struct {
	ID        int64  `json:"id"`
	UserID    int64  `json:"userId"`
	Name      string `json:"name"`
	StudentID string `json:"studentId,omitempty"`
	AvatarURL string `json:"avatarUrl,omitempty"`
	Campus    string `json:"campus,omitempty"`
	Major     string `json:"major,omitempty"`
	Grade     string `json:"grade,omitempty"`
	Bio       string `json:"bio,omitempty"`
	Credit    int    `json:"credit"`
}

func toUserResponse(user store.User, profile store.Profile) userResponse {
	createdAt := user.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now()
	}
	updatedAt := user.UpdatedAt
	if updatedAt.IsZero() {
		updatedAt = createdAt
	}
	return userResponse{
		ID:        user.ID,
		StudentID: user.StudentID,
		Phone:     user.Phone,
		Role:      user.Role,
		Avatar:    profile.AvatarURL,
		CreatedAt: createdAt,
		UpdatedAt: updatedAt,
		Profile: &profileResponse{
			ID:        profile.ID,
			UserID:    profile.UserID,
			Name:      profile.Name,
			StudentID: profile.StudentID,
			AvatarURL: profile.AvatarURL,
			Campus:    profile.Campus,
			Major:     profile.Major,
			Grade:     profile.Grade,
			Bio:       profile.Bio,
			Credit:    profile.Credit,
		},
	}
}

func userWithProfileMap(item *store.UserWithProfile, fallbackID int64) map[string]interface{} {
	if item == nil {
		now := time.Now()
		return map[string]interface{}{
			"id":        fallbackID,
			"studentId": "",
			"createdAt": now,
			"updatedAt": now,
		}
	}
	profile := store.Profile{UserID: item.User.ID, Name: item.User.StudentID, StudentID: item.User.StudentID, Credit: 700}
	if item.Profile != nil {
		profile = *item.Profile
	}
	res := toUserResponse(item.User, profile)
	out := map[string]interface{}{
		"id":        res.ID,
		"studentId": res.StudentID,
		"role":      res.Role,
		"createdAt": res.CreatedAt,
		"updatedAt": res.UpdatedAt,
		"profile":   res.Profile,
	}
	if res.Phone != "" {
		out["phone"] = res.Phone
	}
	if res.Avatar != "" {
		out["avatar"] = res.Avatar
	}
	return out
}

func (h *AuthHandler) setRefreshCookie(w http.ResponseWriter, token string) {
	cookie := &http.Cookie{
		Name:     "refreshToken",
		Value:    token,
		Path:     h.config.CookiePath,
		HttpOnly: true,
		Secure:   h.config.CookieSecure,
		SameSite: parseSameSite(h.config.CookieSameSite),
		Expires:  time.Now().Add(h.config.RefreshExpiry),
		Domain:   h.config.CookieDomain,
	}
	http.SetCookie(w, cookie)
}

func parseSameSite(value string) http.SameSite {
	switch strings.ToLower(value) {
	case "strict":
		return http.SameSiteStrictMode
	case "none":
		return http.SameSiteNoneMode
	default:
		return http.SameSiteLaxMode
	}
}

func (h *AuthHandler) clearRefreshCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     "refreshToken",
		Value:    "",
		Path:     h.config.CookiePath,
		HttpOnly: true,
		Secure:   h.config.CookieSecure,
		SameSite: parseSameSite(h.config.CookieSameSite),
		Domain:   h.config.CookieDomain,
		Expires:  time.Unix(0, 0),
		MaxAge:   -1,
	})
}

func readRefreshCookie(r *http.Request) string {
	cookie, err := r.Cookie("refreshToken")
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (h *AuthHandler) issueSession(w http.ResponseWriter, r *http.Request, user store.User) (string, error) {
	refreshToken, err := auth.GenerateRefreshToken()
	if err != nil {
		return "", err
	}
	expiresAt := time.Now().Add(h.config.RefreshExpiry)
	if err = h.store.CreateRefreshSession(
		r.Context(), user.ID, auth.HashRefreshToken(refreshToken), r.UserAgent(), r.RemoteAddr, expiresAt,
	); err != nil {
		return "", err
	}

	accessToken, err := h.auth.GenerateAccessToken(user.ID, user.StudentID, user.Phone, user.Role)
	if err != nil {
		return "", err
	}
	h.setRefreshCookie(w, refreshToken)
	return accessToken, nil
}

func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var req contract.RegisterRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.StudentId) < 8 || len(req.StudentId) > 20 || len(req.Password) < 6 || len(req.Password) > 100 {
		writeError(w, http.StatusBadRequest, "学号或密码格式不正确")
		return
	}
	if req.Phone != nil && !phonePattern.MatchString(*req.Phone) {
		writeError(w, http.StatusBadRequest, "手机号格式不正确")
		return
	}

	passwordHash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "密码处理失败")
		return
	}
	phone := ""
	if req.Phone != nil {
		phone = *req.Phone
	}
	name := ""
	if req.Name != nil {
		name = *req.Name
	}

	user, err := h.store.CreateUser(r.Context(), req.StudentId, phone, string(passwordHash), name)
	if err != nil {
		writeError(w, http.StatusBadRequest, "注册失败，学号或手机号可能已存在")
		return
	}
	profile, err := h.store.FindProfile(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取用户资料失败")
		return
	}

	token, err := h.issueSession(w, r, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建会话失败")
		return
	}
	writeJSON(w, http.StatusOK, "注册成功", map[string]interface{}{
		"token": token,
		"user":  toUserResponse(user, profile),
	})
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req contract.LoginRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	user, err := h.store.FindUserByStudentIDOrPhone(r.Context(), req.StudentId)
	if err != nil || !user.Enabled {
		writeError(w, http.StatusUnauthorized, "学号或密码错误")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.Password)) != nil {
		writeError(w, http.StatusUnauthorized, "学号或密码错误")
		return
	}

	profile, err := h.store.FindProfile(r.Context(), user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "读取用户资料失败")
		return
	}
	token, err := h.issueSession(w, r, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建会话失败")
		return
	}
	writeJSON(w, http.StatusOK, "登录成功", map[string]interface{}{
		"token": token,
		"user":  toUserResponse(user, profile),
	})
}

func (h *AuthHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	refreshToken := readRefreshCookie(r)
	if refreshToken == "" {
		writeError(w, http.StatusUnauthorized, "未提供 refresh token")
		return
	}
	currentHash := auth.HashRefreshToken(refreshToken)
	session, err := h.store.FindRefreshSession(r.Context(), currentHash)
	if err != nil || session.RevokedAt != nil || session.ExpiresAt.Before(time.Now()) {
		writeError(w, http.StatusUnauthorized, "refresh token 无效或已过期")
		return
	}
	user, err := h.store.FindUserByID(r.Context(), session.UserID)
	if err != nil || !user.Enabled {
		writeError(w, http.StatusUnauthorized, "用户不存在或已被禁用")
		return
	}

	nextToken, err := auth.GenerateRefreshToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建会话失败")
		return
	}
	nextHash := auth.HashRefreshToken(nextToken)
	now := time.Now()
	if err = h.store.RotateRefreshSession(
		r.Context(), currentHash, nextHash, r.UserAgent(), r.RemoteAddr, now.Add(h.config.RefreshExpiry), now,
	); err != nil {
		var domainErr *store.DomainError
		if errors.As(err, &domainErr) {
			writeError(w, domainErr.Status, domainErr.Message)
			return
		}
		writeError(w, http.StatusInternalServerError, "刷新会话失败")
		return
	}

	accessToken, err := h.auth.GenerateAccessToken(user.ID, user.StudentID, user.Phone, user.Role)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "创建令牌失败")
		return
	}
	h.setRefreshCookie(w, nextToken)
	writeJSON(w, http.StatusOK, "", map[string]string{"token": accessToken})
}

func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if claims, ok := r.Context().Value(ClaimsKey).(*auth.Claims); ok {
		h.auth.RevokeAccessToken(r.Context(), claims)
	}
	if refreshToken := readRefreshCookie(r); refreshToken != "" {
		_ = h.store.RevokeRefreshSession(r.Context(), auth.HashRefreshToken(refreshToken), time.Now())
	}
	h.clearRefreshCookie(w)
	writeJSON(w, http.StatusOK, "退出成功", nil)
}

func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	claims, ok := r.Context().Value(ClaimsKey).(*auth.Claims)
	if !ok {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	user, err := h.store.FindUserByID(r.Context(), claims.ID)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "用户不存在")
		return
	}
	profile, err := h.store.FindProfile(r.Context(), user.ID)
	if err != nil {
		profile = store.Profile{UserID: user.ID, Name: user.StudentID, StudentID: user.StudentID, Credit: 700}
	}
	writeJSON(w, http.StatusOK, "", toUserResponse(user, profile))
}

func (h *AuthHandler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	claims, ok := r.Context().Value(ClaimsKey).(*auth.Claims)
	if !ok {
		writeError(w, http.StatusUnauthorized, "未提供认证令牌")
		return
	}
	var req contract.ResetPasswordRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.NewPassword) < 6 || len(req.NewPassword) > 100 {
		writeError(w, http.StatusBadRequest, "新密码长度必须在 6 到 100 位之间")
		return
	}
	user, err := h.store.FindUserByID(r.Context(), claims.ID)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "用户不存在")
		return
	}
	if bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(req.OldPassword)) != nil {
		writeError(w, http.StatusBadRequest, "旧密码错误")
		return
	}
	passwordHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "密码处理失败")
		return
	}
	now := time.Now()
	if err = h.store.UpdatePassword(r.Context(), user.ID, string(passwordHash), now); err != nil {
		writeError(w, http.StatusInternalServerError, "修改密码失败")
		return
	}
	_ = h.store.RevokeAllRefreshSessions(r.Context(), user.ID, now)
	h.auth.RevokeAccessToken(r.Context(), claims)
	h.auth.RevokeUserTokensBefore(r.Context(), user.ID, now)
	writeJSON(w, http.StatusOK, "密码修改成功", nil)
}

func ClaimsFromContext(ctx context.Context) *auth.Claims {
	claims, _ := ctx.Value(ClaimsKey).(*auth.Claims)
	return claims
}
