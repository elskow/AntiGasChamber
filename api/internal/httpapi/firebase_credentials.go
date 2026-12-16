package httpapi

import (
	"io"
	"net/http"
	"strings"

	"github.com/unesa/agc/internal/credentials"
)

const maxFirebaseCredentialBytes = 64 << 10

func (s Server) firebaseServiceAccountStatus(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	respond(w, http.StatusOK, map[string]any{
		"configured": s.firebaseCredentials != nil && s.firebaseCredentials.Exists(),
	})
}

func (s Server) uploadFirebaseServiceAccount(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	if s.firebaseCredentials == nil {
		failCode(w, r, http.StatusServiceUnavailable, "credentials_unavailable", "credential storage is not configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxFirebaseCredentialBytes+2048)
	var data []byte
	if strings.HasPrefix(strings.ToLower(r.Header.Get("Content-Type")), "multipart/form-data") {
		if err := r.ParseMultipartForm(maxFirebaseCredentialBytes); err != nil {
			failCode(w, r, http.StatusBadRequest, "invalid_upload", "upload a Firebase service account JSON file up to 64 KiB")
			return
		}
		file, _, err := r.FormFile("file")
		if err != nil {
			failCode(w, r, http.StatusBadRequest, "invalid_upload", "choose a Firebase service account JSON file")
			return
		}
		defer file.Close()
		data, err = io.ReadAll(io.LimitReader(file, maxFirebaseCredentialBytes+1))
		if err != nil {
			failCode(w, r, http.StatusBadRequest, "invalid_upload", "could not read the uploaded file")
			return
		}
	} else {
		var err error
		data, err = io.ReadAll(io.LimitReader(r.Body, maxFirebaseCredentialBytes+1))
		if err != nil {
			failCode(w, r, http.StatusBadRequest, "invalid_upload", "could not read the request body")
			return
		}
	}
	if len(data) == 0 || len(data) > maxFirebaseCredentialBytes {
		failCode(w, r, http.StatusBadRequest, "invalid_upload", "service account JSON must be between 1 byte and 64 KiB")
		return
	}
	projectID, err := credentials.ParseFirebaseProjectID(data)
	if err != nil {
		failCode(w, r, http.StatusBadRequest, "invalid_service_account", err.Error())
		return
	}
	if err := s.firebaseCredentials.Save(data); err != nil {
		internalError(w, r, err)
		return
	}
	next := s.settings.Get()
	next.FCMProjectID = projectID
	if err := s.settings.Update(r.Context(), next); err != nil {
		internalError(w, r, err)
		return
	}
	respond(w, http.StatusOK, map[string]any{
		"configured": true,
		"projectId":  projectID,
	})
}

func (s Server) deleteFirebaseServiceAccount(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	if s.firebaseCredentials != nil {
		if err := s.firebaseCredentials.Remove(); err != nil {
			internalError(w, r, err)
			return
		}
	}
	respond(w, http.StatusOK, map[string]any{"configured": false})
}
