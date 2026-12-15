-- +goose Up
ALTER TABLE devices ADD COLUMN r0_calibration REAL NOT NULL DEFAULT 0.98;
ALTER TABLE devices ADD COLUMN lpg_slope_m REAL NOT NULL DEFAULT -0.473;
ALTER TABLE devices ADD COLUMN lpg_intercept_b REAL NOT NULL DEFAULT 1.413;

-- +goose Down
ALTER TABLE devices DROP COLUMN r0_calibration;
ALTER TABLE devices DROP COLUMN lpg_slope_m;
ALTER TABLE devices DROP COLUMN lpg_intercept_b;
