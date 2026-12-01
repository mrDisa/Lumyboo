package httpapi

import (
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"lumyboo/services/api/internal/translation"
)

func mountTranslation(r chi.Router, options AuthOptions) {
	handler := func(w http.ResponseWriter, req *http.Request) {
		if options.Translation == nil {
			failure(w, req, 503, "translation_disabled", "Перевод сейчас недоступен. Фразу можно сохранить без перевода.")
			return
		}
		if options.TranslationOrigin == "" || req.Header.Get("Origin") != options.TranslationOrigin {
			failure(w, req, 403, "invalid_origin", "Открой перевод из приложения.")
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", options.TranslationOrigin)
		w.Header().Set("Access-Control-Expose-Headers", "Retry-After")
		w.Header().Set("Vary", "Origin")
		if req.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "POST")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		var in translation.Input
		if decodeJSONLimit(w, req, &in, 2048) != nil || !translation.Valid(in) {
			failure(w, req, 400, "invalid_translation", "Выбери короткую фразу и предложение до 500 байт.")
			return
		}
		out, err := options.Translation.Translate(req.Context(), in)
		if errors.Is(err, translation.ErrLimit) {
			w.Header().Set("Retry-After", "60")
			failure(w, req, 429, "translation_limit", "Лимит переводов исчерпан. Попробуй позже.")
			return
		}
		if err != nil {
			failure(w, req, 503, "translation_unavailable", "Не удалось получить перевод. Попробуй ещё раз.")
			return
		}
		respond(w, 200, out)
	}
	r.Post("/api/v1/translation", handler)
	r.Options("/api/v1/translation", handler)
}
