package objectstore

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

var ErrNotFound = errors.New("object not found")

type Options struct {
	Endpoint       string
	PublicEndpoint string
	PublicPrefix   string
	AccessKey      string
	SecretKey      string
	Bucket         string
	UseSSL         bool
	PublicUseSSL   bool
}

type Store struct {
	client       *minio.Client
	presign      *minio.Client
	publicPrefix string
	bucket       string
}

func New(endpoint, accessKey, secretKey, bucket string, useSSL bool) (*Store, error) {
	return NewWithOptions(Options{
		Endpoint:       endpoint,
		PublicEndpoint: endpoint,
		AccessKey:      accessKey,
		SecretKey:      secretKey,
		Bucket:         bucket,
		UseSSL:         useSSL,
		PublicUseSSL:   useSSL,
	})
}

func NewWithOptions(opts Options) (*Store, error) {
	if strings.TrimSpace(opts.Endpoint) == "" {
		return nil, nil
	}
	client, err := minio.New(opts.Endpoint, &minio.Options{
		Creds:        credentials.NewStaticV4(opts.AccessKey, opts.SecretKey, ""),
		Secure:       opts.UseSSL,
		Region:       "us-east-1",
		BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		return nil, fmt.Errorf("minio client: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	exists, err := client.BucketExists(ctx, opts.Bucket)
	if err != nil {
		return nil, fmt.Errorf("minio bucket check: %w", err)
	}
	if !exists {
		if err = client.MakeBucket(ctx, opts.Bucket, minio.MakeBucketOptions{}); err != nil {
			return nil, fmt.Errorf("minio create bucket: %w", err)
		}
	}

	presignClient := client
	if pub := strings.TrimSpace(opts.PublicEndpoint); pub != "" && pub != opts.Endpoint {
		presignClient, err = minio.New(pub, &minio.Options{
			Creds:        credentials.NewStaticV4(opts.AccessKey, opts.SecretKey, ""),
			Secure:       opts.PublicUseSSL,
			Region:       "us-east-1",
			BucketLookup: minio.BucketLookupPath,
		})
		if err != nil {
			return nil, fmt.Errorf("minio presign client: %w", err)
		}
	}

	return &Store{
		client:       client,
		presign:      presignClient,
		publicPrefix: strings.TrimRight(strings.TrimSpace(opts.PublicPrefix), "/"),
		bucket:       opts.Bucket,
	}, nil
}

func (s *Store) Put(ctx context.Context, key string, reader io.Reader, size int64, contentType string) error {
	_, err := s.client.PutObject(ctx, s.bucket, key, reader, size, minio.PutObjectOptions{ContentType: contentType})
	return err
}

func (s *Store) Get(ctx context.Context, key string) (*minio.Object, error) {
	return s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
}

// Open fetches an object and verifies it exists via Stat before returning the stream,
// mapping missing keys to ErrNotFound so HTTP handlers never emit empty 200 responses.
func (s *Store) Open(ctx context.Context, key string) (io.ReadCloser, string, int64, error) {
	object, err := s.client.GetObject(ctx, s.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, "", 0, err
	}
	info, statErr := object.Stat()
	if statErr != nil {
		_ = object.Close()
		resp := minio.ToErrorResponse(statErr)
		if resp.Code == "NoSuchKey" || resp.Code == "NoSuchBucket" || resp.StatusCode == http.StatusNotFound {
			return nil, "", 0, ErrNotFound
		}
		return nil, "", 0, statErr
	}
	return object, info.ContentType, info.Size, nil
}

func (s *Store) Exists(ctx context.Context, key string) (bool, error) {
	_, err := s.client.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		resp := minio.ToErrorResponse(err)
		if resp.Code == "NoSuchKey" || resp.StatusCode == 404 {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

func (s *Store) Delete(ctx context.Context, key string) error {
	return s.client.RemoveObject(ctx, s.bucket, key, minio.RemoveObjectOptions{})
}

func (s *Store) PresignPut(ctx context.Context, key string, expires time.Duration) (string, error) {
	signed, err := s.presign.PresignedPutObject(ctx, s.bucket, key, expires)
	if err != nil {
		return "", err
	}
	if s.publicPrefix != "" {
		signed = RewritePresignPrefix(signed, s.publicPrefix)
	}
	return signed.String(), nil
}

// RewritePresignPrefix prepends a reverse-proxy path prefix (for example /minio)
// while keeping the signed host, path after strip, and SigV4 query untouched.
func RewritePresignPrefix(signed *url.URL, prefix string) *url.URL {
	clone := *signed
	cleanPrefix := "/" + strings.Trim(strings.TrimSpace(prefix), "/")
	if cleanPrefix != "/" && !strings.HasPrefix(clone.Path, cleanPrefix+"/") {
		clone.Path = cleanPrefix + clone.Path
		if clone.RawPath != "" {
			clone.RawPath = cleanPrefix + clone.RawPath
		}
	}
	return &clone
}
