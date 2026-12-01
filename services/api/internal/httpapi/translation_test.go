package httpapi

import (
	"net/http/httptest"
	"strings"
	"testing"

	"lumyboo/services/api/internal/translation"
)

func TestTranslationBoundary(t *testing.T) {
	for _, test := range []struct {
		name, origin, body string
		enabled            bool
		want               int
	}{
		{"disabled", "http://127.0.0.1:5173", `{"text":"hello","sentence":"hello"}`, false, 503},
		{"origin", "https://wrong.example", `{"text":"hello","sentence":"hello"}`, true, 403},
		{"missing-origin", "", `{"text":"hello","sentence":"hello"}`, true, 403},
		{"extra-field", "http://127.0.0.1:5173", `{"text":"hello","sentence":"hello","accountId":"private"}`, true, 400},
		{"invalid-context", "http://127.0.0.1:5173", `{"text":"hello","sentence":"world"}`, true, 400},
		{"large-body", "http://127.0.0.1:5173", strings.Repeat("a", 2049), true, 400},
	} {
		t.Run(test.name, func(t *testing.T) {
			options := AuthOptions{TranslationOrigin: "http://127.0.0.1:5173"}
			if test.enabled {
				options.Translation = translation.New()
			}
			req := httptest.NewRequest("POST", "/api/v1/translation", strings.NewReader(test.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Origin", test.origin)
			out := httptest.NewRecorder()
			New(nil, options).ServeHTTP(out, req)
			if out.Code != test.want {
				t.Fatalf("%d: %s", out.Code, out.Body)
			}
		})
	}
}

func TestTranslationCORSDoesNotAllowCredentialsOrOtherOrigins(t *testing.T) {
	options := AuthOptions{Translation: translation.New(), TranslationOrigin: "https://mrdisa.github.io"}
	for _, origin := range []string{"https://mrdisa.github.io", "https://wrong.example"} {
		req := httptest.NewRequest("OPTIONS", "/api/v1/translation", nil)
		req.Header.Set("Origin", origin)
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		out := httptest.NewRecorder()
		New(nil, options).ServeHTTP(out, req)
		if origin == options.TranslationOrigin {
			if out.Code != 204 || out.Header().Get("Access-Control-Allow-Origin") != origin || out.Header().Get("Access-Control-Allow-Headers") != "Content-Type" {
				t.Fatalf("%d %+v", out.Code, out.Header())
			}
		} else if out.Code != 403 || out.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal("foreign origin allowed")
		}
		if out.Header().Get("Access-Control-Allow-Credentials") != "" {
			t.Fatal("unexpected account credentials")
		}
	}
}
