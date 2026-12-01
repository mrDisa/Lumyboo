package translation

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestTranslateAndCache(t *testing.T) {
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("langpair") != "en|ru" || len(r.URL.Query()) != 2 || r.Header.Get("Cookie") != "" {
			t.Error("unexpected provider data")
		}
		text := "бросить"
		if r.URL.Query().Get("q") == "She decided to give up smoking." {
			text = "Она решила бросить курить."
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"responseStatus": 200, "responseData": map[string]string{"translatedText": text}})
	}))
	defer server.Close()
	service := New()
	service.endpoint = server.URL
	in := Input{"give up", "She decided to give up smoking."}
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			out, err := service.Translate(context.Background(), in)
			if err != nil || out.Translation != "бросить" || out.SentenceTranslation != "Она решила бросить курить." || out.Provider != "mymemory-v1" {
				t.Errorf("%+v %v", out, err)
			}
		})
	}
	wg.Wait()
	if calls.Load() != 2 {
		t.Fatalf("cache missed: %d calls", calls.Load())
	}
	if service.used != len(in.Text)+len(in.Sentence) {
		t.Fatal("incorrect quota reservation")
	}
}
func TestProviderFailuresNeverReturnTranslations(t *testing.T) {
	for _, test := range []struct {
		name string
		code int
		body string
		want error
	}{
		{"quota", 200, `{"responseStatus":200,"quotaFinished":true,"responseData":{"translatedText":"quota exceeded"}}`, ErrLimit},
		{"rate", 429, `{}`, ErrLimit},
		{"status", 200, `{"responseStatus":403,"responseData":{"translatedText":"error message"}}`, ErrUnavailable},
		{"empty", 200, `{"responseStatus":200,"responseData":{"translatedText":" "}}`, ErrUnavailable},
		{"invalid", 200, `<html>error</html>`, ErrUnavailable},
		{"down", 503, `{}`, ErrUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(test.code)
				_, _ = w.Write([]byte(test.body))
			}))
			defer server.Close()
			service := New()
			service.endpoint = server.URL
			out, err := service.Translate(context.Background(), Input{"give up", "give up"})
			if !errors.Is(err, test.want) || out.Translation != "" || len(service.cache) != 0 {
				t.Fatalf("%+v %v", out, err)
			}
		})
	}
}
func TestLimitsAndCancellation(t *testing.T) {
	service := New()
	service.used = 4499
	service.period = time.Now()
	if _, err := service.Translate(context.Background(), Input{"hello", "hello"}); !errors.Is(err, ErrLimit) {
		t.Fatal(err)
	}
	service.used = 0
	service.lastRequest = time.Now()
	if _, err := service.Translate(context.Background(), Input{"hello", "hello"}); !errors.Is(err, ErrLimit) {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := service.Translate(ctx, Input{"hello", "hello"}); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if service.used != 0 {
		t.Fatal("cancelled request consumed quota")
	}
}
func TestValidateBeforeSending(t *testing.T) {
	service := New()
	for _, in := range []Input{{"", "hello"}, {"word", "different sentence"}, {"a", "a\nline"}, {"hello ", "hello "}, {"a", string(make([]byte, 501))}} {
		if _, err := service.Translate(context.Background(), in); !errors.Is(err, ErrInvalid) {
			t.Fatalf("accepted invalid input: %v", err)
		}
	}
	if service.used != 0 {
		t.Fatal("invalid request consumed quota")
	}
}

func TestEmptyPrimaryUsesOnlyExactLanguageMatch(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"responseStatus":200,"responseData":{"translatedText":""},"matches":[{"segment":"truthful","translation":"wrong","source":"en","target":"ru"},{"segment":"truth","translation":"wrong","source":"en","target":"de"},{"segment":"truth","translation":"правда","source":"en-GB","target":"ru-RU"}]}`))
	}))
	defer server.Close()
	service := New()
	service.endpoint = server.URL
	out, err := service.Translate(context.Background(), Input{"truth", "truth"})
	if err != nil || out.Translation != "правда" {
		t.Fatalf("%+v %v", out, err)
	}
}
