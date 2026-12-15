package httpapi

import (
	"math"
	"net/http"

	"github.com/unesa/agc/internal/store"
)

func (s Server) deleteDevice(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	deviceID := r.PathValue("deviceID")
	deleted, err := s.store.DeleteDevice(r.Context(), deviceID)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if !deleted {
		failCode(w, r, http.StatusNotFound, "device_not_found", "device not found")
		return
	}
	s.reportDeviceConfig(deviceID, false)
	respond(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (s Server) rotateDevice(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	deviceID := r.PathValue("deviceID")
	exists, err := s.store.DeviceExists(r.Context(), deviceID)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if !exists {
		failCode(w, r, http.StatusNotFound, "device_not_found", "device not found")
		return
	}
	secret, err := s.store.RotateDeviceSecret(r.Context(), deviceID)
	if err != nil {
		if store.NotFound(err) {
			failCode(w, r, http.StatusNotFound, "device_not_found", "device not found")
			return
		}
		internalError(w, r, err)
		return
	}
	s.reportDeviceConfig(deviceID, true)
	respond(w, http.StatusOK, map[string]any{
		"deviceId": deviceID,
		"secret":   secret,
		"mqtt":     s.mqttInfo(deviceID),
	})
}

func (s Server) updateCalibration(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireUser(w, r); !ok {
		return
	}
	deviceID := r.PathValue("deviceID")
	var req struct {
		R0        float64 `json:"r0"`
		Slope     float64 `json:"slope"`
		Intercept float64 `json:"intercept"`
	}
	if !decode(w, r, &req) {
		return
	}
	var details []fieldError
	if math.IsNaN(req.R0) || math.IsInf(req.R0, 0) || req.R0 <= 0 {
		details = append(details, fieldError{Field: "r0", Message: "must be greater than 0"})
	}
	if math.IsNaN(req.Slope) || math.IsInf(req.Slope, 0) || req.Slope >= 0 {
		details = append(details, fieldError{Field: "slope", Message: "must be less than 0"})
	}
	if math.IsNaN(req.Intercept) || math.IsInf(req.Intercept, 0) {
		details = append(details, fieldError{Field: "intercept", Message: "must be a finite number"})
	}
	if len(details) > 0 {
		failCode(w, r, http.StatusBadRequest, "validation_failed", "calibration values are invalid", details...)
		return
	}
	updated, err := s.store.SetDeviceCalibration(r.Context(), deviceID, req.R0, req.Slope, req.Intercept)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if !updated {
		failCode(w, r, http.StatusNotFound, "device_not_found", "device not found")
		return
	}
	s.reportDeviceConfig(deviceID, true)
	respond(w, http.StatusOK, map[string]any{
		"deviceId":  deviceID,
		"r0":        req.R0,
		"slope":     req.Slope,
		"intercept": req.Intercept,
	})
}
