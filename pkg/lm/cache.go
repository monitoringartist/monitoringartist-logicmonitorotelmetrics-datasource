package lm

import (
	"container/list"
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

// SharedState is shared by every Client of one datasource instance.
type SharedState struct {
	sem     chan struct{}
	cache   *responseCache
	group   singleflight.Group
	limiter *rateLimiter
}

// NewSharedState creates a SharedState for a datasource instance.
func NewSharedState(cfg *Config) *SharedState {
	return &SharedState{
		sem:     make(chan struct{}, cfg.maxConcurrentRequests()),
		cache:   newResponseCache(cfg.cacheTTL(), cfg.cacheMaxEntries(), cfg.cacheMaxBytes()),
		limiter: newRateLimiter(),
	}
}

type sharedStateProvider interface {
	SharedState() *SharedState
}

// sharedStateFor returns the state provided by doer when bound to a datasource
// instance, or creates an isolated state otherwise.
func sharedStateFor(doer HTTPDoer, cfg *Config) *SharedState {
	if provider, ok := doer.(sharedStateProvider); ok {
		if state := provider.SharedState(); state != nil {
			return state
		}
	}
	return NewSharedState(cfg)
}

func (c *Client) acquire(ctx context.Context) error {
	select {
	case c.shared.sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *Client) release() {
	<-c.shared.sem
}

// cached serves path/payload responses from the shared TTL cache. Identical
// concurrent calls share one upstream call, and errors are never cached.
func (c *Client) cached(ctx context.Context, path string, payload interface{}, call func(context.Context) ([]byte, error)) ([]byte, error) {
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal request payload: %w", err)
	}
	key := c.cfg.Account + "\x00" + path + "\x00" + string(payloadBytes)

	if body, ok := c.shared.cache.get(key); ok {
		return body, nil
	}

	results := c.shared.group.DoChan(key, func() (interface{}, error) {
		body, err := c.withTimeout(context.WithoutCancel(ctx), call)
		if err != nil {
			return nil, err
		}
		c.shared.cache.add(key, body)
		return body, nil
	})

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case result := <-results:
		if result.Err != nil {
			return nil, result.Err
		}
		return result.Val.([]byte), nil
	}
}

type responseCache struct {
	mu         sync.Mutex
	ttl        time.Duration
	maxEntries int
	maxBytes   int64
	usedBytes  int64
	now        func() time.Time
	order      *list.List
	entries    map[string]*list.Element
}

type cacheEntry struct {
	key     string
	body    []byte
	size    int64
	expires time.Time
}

func newResponseCache(ttl time.Duration, maxEntries int, maxBytes int64) *responseCache {
	if maxBytes <= 0 {
		maxBytes = DefaultCacheMaxBytes
	}
	return &responseCache{
		ttl:        ttl,
		maxEntries: maxEntries,
		maxBytes:   maxBytes,
		now:        time.Now,
		order:      list.New(),
		entries:    map[string]*list.Element{},
	}
}

func cacheEntrySize(key string, body []byte) int64 {
	return int64(len(key) + len(body))
}

func (rc *responseCache) get(key string) ([]byte, bool) {
	rc.mu.Lock()
	defer rc.mu.Unlock()
	elem, ok := rc.entries[key]
	if !ok {
		return nil, false
	}
	entry := elem.Value.(*cacheEntry)
	if !rc.now().Before(entry.expires) {
		rc.removeElement(elem)
		return nil, false
	}
	rc.order.MoveToFront(elem)
	return entry.body, true
}

func (rc *responseCache) add(key string, body []byte) {
	rc.mu.Lock()
	defer rc.mu.Unlock()
	size := cacheEntrySize(key, body)
	if size > rc.maxBytes {
		if elem, ok := rc.entries[key]; ok {
			rc.removeElement(elem)
		}
		return
	}
	expires := rc.now().Add(rc.ttl)
	if elem, ok := rc.entries[key]; ok {
		entry := elem.Value.(*cacheEntry)
		rc.usedBytes += size - entry.size
		entry.body = body
		entry.size = size
		entry.expires = expires
		rc.order.MoveToFront(elem)
		rc.evictOverflow()
		return
	}
	rc.usedBytes += size
	rc.entries[key] = rc.order.PushFront(&cacheEntry{key: key, body: body, size: size, expires: expires})
	rc.evictOverflow()
}

func (rc *responseCache) evictOverflow() {
	for rc.order.Len() > 0 && (rc.order.Len() > rc.maxEntries || rc.usedBytes > rc.maxBytes) {
		rc.removeElement(rc.order.Back())
	}
}

func (rc *responseCache) removeElement(elem *list.Element) {
	if elem == nil {
		return
	}
	entry := elem.Value.(*cacheEntry)
	rc.order.Remove(elem)
	delete(rc.entries, entry.key)
	rc.usedBytes -= entry.size
}
