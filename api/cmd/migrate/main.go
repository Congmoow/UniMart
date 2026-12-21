// Command migrate applies embedded SQL migrations and seeds reference data.
// It replaces the Prisma/bootstrap initialization that used to run in Node.
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Congmoow/UniMart/api/internal/migrate"
	"github.com/Congmoow/UniMart/api/migrations"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	log.SetFlags(log.LstdFlags | log.LUTC)

	databaseURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if databaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	waitSeconds, err := strconv.Atoi(strings.TrimSpace(os.Getenv("DATABASE_WAIT_SECONDS")))
	if err != nil || waitSeconds <= 0 {
		waitSeconds = 60
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := connect(ctx, databaseURL, time.Duration(waitSeconds)*time.Second)
	if err != nil {
		log.Fatalf("connect database: %v", err)
	}
	defer pool.Close()

	runner := migrate.New(pool, migrations.Files, log.Printf)
	if err = runner.Run(ctx); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	log.Print("database schema is ready")
}

func connect(ctx context.Context, databaseURL string, timeout time.Duration) (*pgxpool.Pool, error) {
	deadline := time.Now().Add(timeout)
	var lastErr error

	for {
		pool, err := pgxpool.New(ctx, databaseURL)
		if err != nil {
			lastErr = err
		} else {
			pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			lastErr = pool.Ping(pingCtx)
			cancel()
			if lastErr == nil {
				return pool, nil
			}
			pool.Close()
		}

		if time.Now().After(deadline) {
			return nil, fmt.Errorf("not reachable within %s: %w", timeout, lastErr)
		}
		log.Printf("waiting for database: %v", lastErr)
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}
