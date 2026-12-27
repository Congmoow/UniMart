# Frontend Architecture

> UniMart Frontend — React 18 SPA

---

## Table of Contents

- [Overview](#overview)
- [Layer Diagram](#layer-diagram)
- [Entry & Bootstrap](#entry--bootstrap)
- [Routing](#routing)
- [Authentication System](#authentication-system)
- [HTTP Layer](#http-layer)
- [API Module](#api-module)
- [Pages](#pages)
- [Components](#components)
- [Lib / Utilities](#lib--utilities)
- [Styling](#styling)
- [Build & Bundling](#build--bundling)
- [Key Design Decisions](#key-design-decisions)

---

## Overview

The frontend is a client-side React SPA bundled by Vite. All page transitions happen in the browser; the server only serves the static `index.html` plus assets. API communication uses a single Axios instance that transparently handles JWT access tokens and silent refresh.

---

## Layer Diagram

```
┌─────────────────────────────────────────────────────────┐
│                     Browser / DOM                        │
└────────────────────────┬────────────────────────────────┘
                         │
┌────────────────────────▼────────────────────────────────┐
│                  App.tsx  (Shell)                        │
│   ErrorBoundary + QueryClientProvider + GlobalNotifyHost │
│   Route guards: ProtectedRoute | AdminRoute              │
│   All pages are React.lazy() — code-split per route      │
└──────┬────────────────────────────────────────┬──────────┘
       │ pages/                                  │ components/
┌──────▼──────────┐                   ┌──────────▼──────────┐
│  Page Components │                   │  Shared UI Components│
│  (route-scoped)  │                   │  Navbar, ProductCard │
│  Home, Market,   │                   │  ErrorBoundary,      │
│  ProductDetail,  │                   │  GlobalNotifyHost,   │
│  Orders, Admin … │                   │  admin/* tabs …      │
└──────┬──────────┘                   └─────────────────────┘
       │ lib/  +  hooks/  +  api/
┌──────▼──────────────────────────────────────────────────┐
│  lib/queryClient.ts TanStack Query client + query keys   │
│  lib/notify.ts      Global Toast & Confirm event bus     │
│  lib/auth.ts        Module-level auth session singleton  │
│  lib/http.ts        Axios instance + 401 silent refresh  │
│  hooks/useChatSocket.ts WS single-use ticket + backoff   │
│  api/index.ts       Typed API request functions          │
│  @unimart/shared    OpenAPI DTOs + runtime Zod schemas   │
└──────┬──────────────────────────────────────────────────┘
       │ VITE_API_URL  (default /api  →  nginx proxy)
┌──────▼──────────────────────────────────────────────────┐
│               Backend REST API  (/api/*)                  │
└─────────────────────────────────────────────────────────┘
```

---

## Entry & Bootstrap

```
index.html
  └─ src/main.tsx          React root render
       └─ src/App.tsx      Router, lazy routes, auth restore
```

`App.tsx` calls `restoreAuthSession()` in a `useEffect` on first mount. This silently tries to refresh the access token via the `httpOnly` refresh cookie, then fetches `/auth/me` to hydrate the session state before any protected route renders.

---

## Routing

All routes are declared in `src/App.tsx` using **React Router v7**.

| Route            | Component       | Guard            |
| ---------------- | --------------- | ---------------- |
| `/`              | `Home`          | —                |
| `/login`         | `Login`         | —                |
| `/market`        | `Marketplace`   | —                |
| `/search`        | `SearchResults` | —                |
| `/product/:id`   | `ProductDetail` | —                |
| `/user/:id`      | `UserProfile`   | —                |
| `/publish`       | `Publish`       | `ProtectedRoute` |
| `/checkout/:id`  | `Checkout`      | `ProtectedRoute` |
| `/order-success` | `OrderSuccess`  | `ProtectedRoute` |
| `/order/:id`     | `OrderDetail`   | `ProtectedRoute` |
| `/my-products`   | `MyProducts`    | `ProtectedRoute` |
| `/my-orders`     | `MyOrders`      | `ProtectedRoute` |
| `/my-favorites`  | `MyFavorites`   | `ProtectedRoute` |
| `/chat`          | `Chat`          | `ProtectedRoute` |
| `/admin`         | `Admin`         | `AdminRoute`     |
| `*`              | `NotFound`      | —                |

**Route Guards:**

- `ProtectedRoute` — redirects to `/login` (preserving `from` state) when `status === 'unauthenticated'`; shows loading fallback while `status === 'loading'`
- `AdminRoute` — extends `ProtectedRoute`; additionally redirects to `/` if `user.role !== 'ADMIN'`

**Code Splitting:** Every page component is wrapped in `React.lazy()`. The shared `<Suspense>` boundary at the router root shows `AppFallback` during chunk loading.

`ScrollToTop` resets the scroll position to `(0, 0)` on every pathname change (skipped inside jsdom test environments).

---

## Authentication System

**File:** `src/lib/auth.ts`

The auth system is a **module-level singleton** — no Context, no Zustand, no Redux.

### State shape

```ts
interface AuthSessionState {
  status: 'loading' | 'authenticated' | 'unauthenticated';
  user: User | null;
}
```

### Token storage

| Token                           | Storage                            | Rationale                                         |
| ------------------------------- | ---------------------------------- | ------------------------------------------------- |
| Access token (JWT, short-lived) | Module-level variable (in-memory)  | Invisible to XSS; never written to `localStorage` |
| Refresh token (long-lived)      | `httpOnly` cookie (set by backend) | Invisible to JavaScript                           |

Any leftover tokens in `localStorage` from older app versions are cleared on startup.

### Session lifecycle

```
App mount
  └─ restoreAuthSession()
       ├─ no access token in memory?
       │    └─ POST /auth/refresh  (sends refresh cookie)
       │         ├─ success → store access token in memory
       │         └─ failure → status = 'unauthenticated'
       └─ GET /auth/me
            ├─ success → status = 'authenticated', user = payload
            └─ failure → status = 'unauthenticated'
```

### Reactive subscription

`useAuthSession()` wraps `useSyncExternalStore`, subscribing to a `Set<() => void>` of listeners that are notified on every `setSessionState()` call. Components re-render only when the session state changes.

### Public API

| Function                      | Purpose                                          |
| ----------------------------- | ------------------------------------------------ |
| `useAuthSession()`            | React hook — returns current session state       |
| `restoreAuthSession()`        | Called once on app mount to hydrate the session  |
| `setAuthSession(token, user)` | Called after successful login                    |
| `clearAuthState(reason?)`     | Called on logout or forced sign-out              |
| `updateAuthSessionUser(user)` | Called after profile edits                       |
| `logout()`                    | Calls `POST /auth/logout`, then `clearAuthState` |
| `isAuthenticated()`           | Sync predicate                                   |
| `isAdmin()`                   | Sync predicate                                   |
| `getCurrentUser()`            | Returns `user + token` or `null`                 |

---

## HTTP Layer

**File:** `src/lib/http.ts`

A thin wrapper around a single Axios instance. The module exposes a `request` object with typed `get / post / put / patch / delete / request` methods that unwrap `response.data` automatically.

### Axios instance configuration

| Option            | Value                                        |
| ----------------- | -------------------------------------------- |
| `baseURL`         | `VITE_API_URL` (trimmed) or `/api` (default) |
| `timeout`         | 10 000 ms                                    |
| `withCredentials` | `true` (sends refresh cookie)                |

### Request interceptor

Attaches `Authorization: Bearer <token>` from the in-memory access token. Skipped when `skipAuthToken: true` (e.g., for the refresh call itself).

### Response interceptor (401 handling)

```
Response 401 received
  ├─ config.skipAuthFailureHandler = true  → reject immediately
  ├─ config._retry = true                  → onUnauthorized() + reject
  └─ otherwise
       ├─ attempt refreshAccessTokenOnce()  (deduplicated — one in-flight at a time)
       │    ├─ success → retry original request with new token
       │    └─ failure → onUnauthorized() + reject
       └─ onUnauthorized() clears auth state
```

The deduplication guard (`refreshAccessTokenPromise`) ensures concurrent 401 responses trigger only one refresh call.

### Auth bridge

`configureHttpClientAuth()` (called from `lib/auth.ts`) injects three callbacks:

- `getAccessToken` — reads in-memory token
- `refreshAccessToken` — calls `POST /auth/refresh`
- `onUnauthorized` — calls `clearAuthState('unauthorized')`

This decouples the HTTP module from the auth module (no circular import).

---

## API Module

**File:** `src/api/index.ts`

Exports typed functions for every backend endpoint. Each function calls the `request` wrapper from `lib/http.ts` and returns the inner `data` payload typed against the corresponding DTO from `@unimart/shared`.

Examples:

```ts
getProducts(params); // GET /products
createOrder(productId); // POST /orders
uploadProductImage(file); // POST /upload/product
```

---

## Pages

Each file in `src/pages/` maps 1-to-1 with a route. Core server-state pages (`Home`, `ProductDetail`, `MyFavorites`, `MyOrders`) use **TanStack Query** (`useQuery` / `useMutation` + shared `queryKeys`) for caching, deduplication, and cache invalidation; `Admin` is split into modular tab components under `src/components/admin/`. Form flows (`Publish`, `Checkout`, `EditProductModal`, `EditProfileModal`) validate payloads with runtime Zod schemas from `@unimart/shared`.

| Page            | Responsibility                                                                                  |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `Home`          | Illustrated campus banner, compact category shortcuts, latest listings and Quick-Sell           |
| `Marketplace`   | Full product listing with flush-illustrated filter card, category & price-range controls        |
| `SearchResults` | Meilisearch query results with category/campus facets                                           |
| `ProductDetail` | Multi-image thumbnail gallery, share link, favorites, seller card, and checkout / chat CTA      |
| `Publish`       | Create new product listing with optional Quick-Sell title prefill and direct image upload       |
| `MyProducts`    | Seller's own listings with bounded pagination, inline edit/delete, and protected status toggles |
| `MyOrders`      | Buyer/seller order history with bounded pagination, status filtering, and cache refresh         |
| `MyFavorites`   | Account-scoped favorites with pagination and a list refresh after a successful removal          |
| `Checkout`      | Order confirmation, pickup/delivery selector, and Zod contact validation                        |
| `OrderSuccess`  | Post-purchase confirmation screen with order-scoped chat and order tracking                     |
| `OrderDetail`   | Single order detail, contact/remark snapshots, status Lottie animations, and persisted reports  |
| `UserProfile`   | Public/own user profile with on-sale & sold tabs and inline profile editing                     |
| `Chat`          | Responsive in-app realtime messaging with exact session loading and cursor history pagination   |
| `Login`         | Login and registration with a compact mobile header, `authApi` and shared Zod schemas           |
| `Admin`         | Light-workspace admin console — analytics dashboard and user/product/order/category tabs        |
| `NotFound`      | 404 fallback                                                                                    |

---

## Components

Shared UI components in `src/components/`:

| Component                  | Purpose                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `BrandLogo`                | Custom geometric `U + spark` SVG brand emblem shared across Navbar, Footer, Auth, Admin                |
| `Navbar`                   | Active route, desktop and mobile search, notifications, account menu and publishing                    |
| `Footer`                   | Shared 4-column campus footer with router-safe links (`useInRouterContext`)                            |
| `ProductCard`              | Responsive listing with account-scoped favorites and local product and avatar fallbacks                |
| `AuthModal`                | Split-screen login / register modal form with Storyset illustration & Zod validation                   |
| `EditProductModal`         | Modal form to edit an existing product                                                                 |
| `EditProfileModal`         | Modal form to update user profile                                                                      |
| `Hero`                     | Responsive campus illustration (`src/assets/campus-exchange.webp`) and direct market and publish links |
| `LazyLottie`               | Lazy-loaded Lottie wrapper with above-the-fold playback and IntersectionObserver sync                  |
| `Toast` / `ToastContainer` | Ephemeral notification messages                                                                        |
| `GlobalNotifyHost`         | App-level Toast & Confirm modal host (`lib/notify`)                                                    |
| `ErrorBoundary`            | Top-level render crash fallback with retry                                                             |
| `admin/*`                  | Light-workspace modular admin tabs (`Dashboard`, `Users`, `Products`, `Orders`, `Categories`)          |

---

## Lib / Utilities

| File                        | Exports                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `lib/queryClient.ts`        | Shared `QueryClient` instance and hierarchical `queryKeys` factory                 |
| `lib/notify.ts`             | Context-free pub/sub `notify.*` toasts and async `confirmAction()` dialog          |
| `lib/auth.ts`               | Auth session singleton (see [Authentication System](#authentication-system))       |
| `lib/http.ts`               | Axios wrapper (see [HTTP Layer](#http-layer))                                      |
| `hooks/useChatSocket.ts`    | Short-lived WS ticket handshake + exponential backoff reconnection                 |
| `lib/utils.ts`              | `cn()` — Tailwind class merge helper                                               |
| `lib/user-display.ts`       | Helpers for rendering user names and avatars                                       |
| `lib/image-fallback.ts`     | Inline SVG placeholder (`PRODUCT_IMAGE_FALLBACK`) and resilient `onError` fallback |
| `lib/product-categories.ts` | Static category list and label lookups                                             |
| `lib/profile-update.ts`     | Profile form submission helpers                                                    |

---

## Styling

- **Tailwind CSS 3 + Campus Blue Design Tokens** — semantic CSS variables (`canvas`, `surface`, `sand`, `ink`, `line`, `accent`, `campus`) configured in `tailwind.config.js` and `src/index.css` alongside reusable `.um-card`, `.um-input`, `.um-btn-*`, and `.editorial-grid` utilities
- **`tailwind-merge` + `clsx`** — conditional class composition via the `cn()` helper
- **`framer-motion`** — page transitions and micro-animations
- **`lottie-react` & Storyset SVGs** — JSON Lottie animations (lazy-loaded via `LazyLottie`) and campus vector illustrations under `src/assets/`

Global base styles and `rc-slider` theme overrides live in `src/index.css`.

---

## Build & Bundling

**Tool:** Vite 5

- **Development**: Vite dev server at `localhost:5173`, proxies `/api/*` to `localhost:8080` (configured in `vite.config.ts`)
- **Production**: `vite build` emits static assets to `dist/`; all pages are lazy-split into separate JS chunks
- **Type checking**: `tsc --noEmit` runs separately (not blocking the Vite build pipeline)
- **Docker**: The production image serves `dist/` via nginx; `/api`, `/uploads` and `/ws` are reverse-proxied to the Go API and realtime gateway containers

---

## Key Design Decisions

| Decision                                | Rationale                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| In-memory access token                  | Prevents XSS token theft; refresh token stays in `httpOnly` cookie                                                                         |
| `useSyncExternalStore` for auth         | No Context provider needed; avoids unnecessary re-renders from context propagation                                                         |
| Module-level auth singleton             | Simple, predictable, zero dependency on React render cycle for token management                                                            |
| Single Axios instance with interceptors | Centralizes auth attachment and retry logic; all API modules share one configuration                                                       |
| `React.lazy()` for all pages            | Keeps initial bundle small; each route chunk loads on demand                                                                               |
| No global state library                 | Auth state uses `useSyncExternalStore`; server cache uses TanStack Query (`@tanstack/react-query`) without Redux/Zustand overhead          |
| Single-use WebSocket tickets            | `useChatSocket` exchanges JWT for a 30 s Redis ticket (`POST /api/chat/ws-ticket`) so bearer tokens never appear in WS URLs or logs        |
| Account-scoped private cache            | Private query keys include the authenticated user ID and are cleared on logout, 401, or account change to avoid cross-account data display |
| Exact order conversations               | Order detail uses the order-scoped chat endpoint. A missing or unauthorized session leaves the conversation unselected.                    |
| Global Toast & Confirm bus              | `lib/notify.ts` + `GlobalNotifyHost` eliminate blocking `window.alert()` / `window.confirm()` calls without Context boilerplate            |
| Zod schemas from `@unimart/shared`      | Enforces identical data shapes at compile time and validates user forms at runtime before hitting the API                                  |
