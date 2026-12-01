// Package translation contains the opt-in, anonymous MyMemory adapter.
package translation

import (
	"context"
	"encoding/json"
	"errors"
	"html"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

var ErrLimit = errors.New("translation quota reached")
var ErrUnavailable = errors.New("translation unavailable")
var ErrInvalid = errors.New("invalid translation input")

type Input struct {
	Text     string `json:"text"`
	Sentence string `json:"sentence"`
}
type Result struct {
	Text                string `json:"text"`
	Sentence            string `json:"sentence"`
	Translation         string `json:"translation"`
	SentenceTranslation string `json:"sentenceTranslation"`
	Provider            string `json:"provider"`
}
type cached struct {
	result  Result
	expires time.Time
}
type Service struct {
	client      *http.Client
	endpoint    string
	mu          sync.Mutex
	cache       map[Input]cached
	used        int
	period      time.Time
	lastRequest time.Time
}

func New() *Service {
	return &Service{client: &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, endpoint: "https://api.mymemory.translated.net/get", cache: make(map[Input]cached)}
}
func Valid(in Input) bool {
	return utf8.ValidString(in.Text) && utf8.ValidString(in.Sentence) && strings.TrimSpace(in.Text) == in.Text && strings.TrimSpace(in.Sentence) == in.Sentence && in.Text != "" && len(in.Text) <= 500 && utf8.RuneCountInString(in.Text) <= 160 && len(in.Sentence) <= 500 && strings.Contains(in.Sentence, in.Text) && !strings.ContainsAny(in.Sentence, "\r\n\x00")
}
func (s *Service) Translate(ctx context.Context, in Input) (Result, error) {
	if !Valid(in) {
		return Result{}, ErrInvalid
	}
	// Serialize this small free tier. Identical concurrent requests reuse the
	// successful snapshot, and quota reservations include failed upstream calls.
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	now := time.Now()
	if entry, ok := s.cache[in]; ok && now.Before(entry.expires) {
		return entry.result, nil
	}
	if s.period.IsZero() || now.Sub(s.period) >= 24*time.Hour {
		s.period = now
		s.used = 0
	}
	cost := utf8.RuneCountInString(in.Text)
	if in.Text != in.Sentence {
		cost += utf8.RuneCountInString(in.Sentence)
	}
	if s.used+cost > 4500 || now.Sub(s.lastRequest) < time.Second {
		return Result{}, ErrLimit
	}
	s.used += cost
	s.lastRequest = now
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	phrase, err := s.lookup(ctx, in.Text)
	if err != nil {
		return Result{}, err
	}
	sentence := phrase
	if in.Text != in.Sentence {
		sentence, err = s.lookup(ctx, in.Sentence)
		if err != nil {
			return Result{}, err
		}
	}
	out := Result{Text: in.Text, Sentence: in.Sentence, Translation: phrase, SentenceTranslation: sentence, Provider: "mymemory-v1"}
	if len(s.cache) >= 128 {
		for key := range s.cache {
			delete(s.cache, key)
			break
		}
	}
	s.cache[in] = cached{out, time.Now().Add(24 * time.Hour)}
	return out, nil
}
func (s *Service) lookup(ctx context.Context, text string) (string, error) {
	q := url.Values{"q": {text}, "langpair": {"en|ru"}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return "", ErrUnavailable
	}
	response, err := s.client.Do(req)
	if err != nil {
		return "", ErrUnavailable
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		return "", ErrLimit
	}
	if response.StatusCode != http.StatusOK {
		return "", ErrUnavailable
	}
	var body struct {
		Data struct {
			Text string `json:"translatedText"`
		} `json:"responseData"`
		Status  int  `json:"responseStatus"`
		Quota   bool `json:"quotaFinished"`
		Matches []struct {
			Segment     string `json:"segment"`
			Translation string `json:"translation"`
			Source      string `json:"source"`
			Target      string `json:"target"`
		} `json:"matches"`
	}
	decoder := json.NewDecoder(io.LimitReader(response.Body, 64*1024))
	if decoder.Decode(&body) != nil {
		return "", ErrUnavailable
	}
	if body.Quota || body.Status == 429 {
		return "", ErrLimit
	}
	translated := strings.TrimSpace(html.UnescapeString(body.Data.Text))
	if translated == "" && body.Status == 200 {
		for _, match := range body.Matches {
			if strings.EqualFold(match.Segment, text) && (match.Source == "en" || strings.HasPrefix(match.Source, "en-")) && (match.Target == "ru" || strings.HasPrefix(match.Target, "ru-")) {
				translated = strings.TrimSpace(html.UnescapeString(match.Translation))
				if translated != "" {
					break
				}
			}
		}
	}
	if body.Status != 200 || translated == "" || len(translated) > 4000 {
		return "", ErrUnavailable
	}
	return translated, nil
}
