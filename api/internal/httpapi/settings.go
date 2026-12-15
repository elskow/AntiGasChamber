package httpapi

import (
	"net/http"
	"strings"

	"github.com/unesa/agc/internal/settings"
)

func (s Server) getSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	respond(w, http.StatusOK, s.settings.Get())
}

func (s Server) updateSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	var req settings.Settings
	if !decode(w, r, &req) {
		return
	}
	req.APNSKeyPath = strings.TrimSpace(req.APNSKeyPath)
	req.APNSKeyID = strings.TrimSpace(req.APNSKeyID)
	req.APNSTeamID = strings.TrimSpace(req.APNSTeamID)
	req.APNSBundleID = strings.TrimSpace(req.APNSBundleID)
	req.FCMProjectID = strings.TrimSpace(req.FCMProjectID)
	fields := settings.Validate(req)
	if len(fields) > 0 {
		details := make([]fieldError, 0, len(fields))
		for _, field := range fields {
			details = append(details, fieldError{Field: field.Field, Message: field.Message})
		}
		failCode(w, r, http.StatusBadRequest, "validation_failed", "invalid settings", details...)
		return
	}
	if err := s.settings.Update(r.Context(), req); err != nil {
		internalError(w, r, err)
		return
	}
	respond(w, http.StatusOK, req)
}
