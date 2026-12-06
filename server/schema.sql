-- Ironnote tables (MariaDB / MySQL). Created automatically by the sync service.
CREATE TABLE IF NOT EXISTS ironnote_state (
  id TINYINT PRIMARY KEY,
  doc LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS exercises (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  body_part VARCHAR(40),
  category VARCHAR(40),
  is_custom TINYINT(1) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS workouts (
  id VARCHAR(80) PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME,
  duration_s INT,
  note TEXT,
  template_id VARCHAR(80),
  volume_kg DOUBLE,
  INDEX (started_at)
);

CREATE TABLE IF NOT EXISTS workout_sets (
  id VARCHAR(80) PRIMARY KEY,
  workout_id VARCHAR(80) NOT NULL,
  exercise_id VARCHAR(80) NOT NULL,
  exercise_order INT,
  set_order INT,
  set_number INT,
  kind VARCHAR(16),
  weight_kg DOUBLE,
  reps INT,
  distance_km DOUBLE,
  seconds INT,
  rpe DOUBLE,
  note TEXT,
  performed_at DATETIME,
  INDEX (workout_id),
  INDEX (exercise_id, performed_at)
);

CREATE TABLE IF NOT EXISTS measurements (
  id VARCHAR(80) PRIMARY KEY,
  measure VARCHAR(40) NOT NULL,
  value DOUBLE NOT NULL,
  measured_at DATETIME NOT NULL,
  INDEX (measure, measured_at)
);

-- Handy view for dashboards: one row per working set with names and estimated 1RM.
CREATE OR REPLACE VIEW v_sets AS
SELECT s.performed_at, w.name AS workout, e.name AS exercise, e.body_part, s.set_number, s.kind,
       s.weight_kg, s.reps, s.rpe,
       CASE WHEN s.reps = 1 THEN s.weight_kg WHEN s.reps > 1 THEN s.weight_kg * (1 + s.reps / 30) END AS e1rm_kg,
       s.weight_kg * s.reps AS volume_kg
FROM workout_sets s
JOIN workouts w ON w.id = s.workout_id
LEFT JOIN exercises e ON e.id = s.exercise_id;
