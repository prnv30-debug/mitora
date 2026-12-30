CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_required boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_secret text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_pending_expires_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_used_step bigint;
ALTER TABLE users ADD COLUMN IF NOT EXISTS weight_unit text NOT NULL DEFAULT 'kg' CHECK (weight_unit IN ('kg', 'lb'));

CREATE TABLE IF NOT EXISTS sessions_auth (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sessions_auth ADD COLUMN IF NOT EXISTS token_hash text;
ALTER TABLE sessions_auth ADD COLUMN IF NOT EXISTS user_agent text;
ALTER TABLE sessions_auth ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_auth_token_hash
  ON sessions_auth(token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_auth_user_active
  ON sessions_auth(user_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS auth_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('reset','verify')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, purpose);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens(expires_at);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);
CREATE INDEX IF NOT EXISTS idx_recovery_codes_unused
  ON recovery_codes(user_id) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS two_factor_challenges (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_user ON two_factor_challenges(user_id);
CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_expires ON two_factor_challenges(expires_at);

CREATE TABLE IF NOT EXISTS workspaces (
  id text PRIMARY KEY,
  name text NOT NULL,
  owner_id text NOT NULL REFERENCES users(id),
  invite_code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('coach','athlete')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS exercises (
  id text PRIMARY KEY,
  workspace_id text REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  primary_muscles jsonb NOT NULL,
  secondary_muscles jsonb NOT NULL,
  equipment text NOT NULL,
  is_builtin boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_exercises_builtin_name ON exercises (lower(name)) WHERE is_builtin;

CREATE TABLE IF NOT EXISTS mesocycles (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  weeks integer NOT NULL,
  goal text NOT NULL DEFAULT 'hypertrophy',
  created_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS days (
  id text PRIMARY KEY,
  mesocycle_id text NOT NULL REFERENCES mesocycles(id) ON DELETE CASCADE,
  name text NOT NULL,
  order_index integer NOT NULL
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id text PRIMARY KEY,
  day_id text NOT NULL REFERENCES days(id) ON DELETE CASCADE,
  exercise_id text NOT NULL REFERENCES exercises(id),
  order_index integer NOT NULL,
  sets integer NOT NULL,
  rep_min integer NOT NULL,
  rep_max integer NOT NULL,
  rir_by_week jsonb NOT NULL,
  load_kg double precision NOT NULL,
  step_kg double precision NOT NULL,
  rest_sec integer NOT NULL,
  notes text
);

CREATE TABLE IF NOT EXISTS assignments (
  id text PRIMARY KEY,
  mesocycle_id text NOT NULL REFERENCES mesocycles(id) ON DELETE CASCADE,
  athlete_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prescription_loads (
  assignment_id text NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  prescription_id text NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  load_kg double precision NOT NULL CHECK (load_kg >= 0 AND load_kg <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (assignment_id, prescription_id)
);
CREATE INDEX IF NOT EXISTS idx_prescription_loads_rx
  ON prescription_loads(prescription_id);

CREATE TABLE IF NOT EXISTS workout_sessions (
  id text PRIMARY KEY,
  assignment_id text REFERENCES assignments(id) ON DELETE CASCADE,
  athlete_id text NOT NULL REFERENCES users(id),
  mesocycle_id text REFERENCES mesocycles(id) ON DELETE CASCADE,
  week integer,
  day_id text REFERENCES days(id),
  date date NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','done','skipped')),
  note text,
  started_at timestamptz,
  finished_at timestamptz
);
ALTER TABLE workout_sessions ALTER COLUMN assignment_id DROP NOT NULL;
ALTER TABLE workout_sessions ALTER COLUMN mesocycle_id DROP NOT NULL;
ALTER TABLE workout_sessions ALTER COLUMN week DROP NOT NULL;
ALTER TABLE workout_sessions ALTER COLUMN day_id DROP NOT NULL;

CREATE TABLE IF NOT EXISTS session_exercises (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  exercise_id text NOT NULL REFERENCES exercises(id),
  order_index integer NOT NULL,
  UNIQUE (session_id, exercise_id)
);

CREATE TABLE IF NOT EXISTS set_logs (
  id text PRIMARY KEY,
  session_id text NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  prescription_id text REFERENCES prescriptions(id),
  session_exercise_id text REFERENCES session_exercises(id) ON DELETE CASCADE,
  exercise_id text NOT NULL REFERENCES exercises(id),
  set_index integer NOT NULL,
  weight_kg double precision NOT NULL,
  reps integer NOT NULL,
  rir integer NOT NULL,
  completed boolean NOT NULL DEFAULT true,
  pain text NOT NULL DEFAULT 'none',
  logged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, prescription_id, set_index)
);
ALTER TABLE set_logs ALTER COLUMN prescription_id DROP NOT NULL;
ALTER TABLE set_logs ADD COLUMN IF NOT EXISTS session_exercise_id text REFERENCES session_exercises(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS idx_setlogs_session_exercise_set ON set_logs(session_id, session_exercise_id, set_index);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_auth_user ON sessions_auth(user_id);
CREATE INDEX IF NOT EXISTS idx_days_meso ON days(mesocycle_id);
CREATE INDEX IF NOT EXISTS idx_rx_day ON prescriptions(day_id);
CREATE INDEX IF NOT EXISTS idx_assign_athlete ON assignments(athlete_id, active);
CREATE INDEX IF NOT EXISTS idx_ws_athlete_date ON workout_sessions(athlete_id, date);
CREATE INDEX IF NOT EXISTS idx_ws_assignment_slot
  ON workout_sessions(assignment_id, day_id, week, date);

-- Older builds could race and leave multiple live sessions for one athlete.
-- Keep the newest one live and retire the rest without deleting their set logs.
WITH duplicate_live_sessions AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY athlete_id
           ORDER BY started_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM workout_sessions
  WHERE status = 'in_progress'
)
UPDATE workout_sessions s
SET status = 'skipped', finished_at = COALESCE(s.finished_at, now())
FROM duplicate_live_sessions d
WHERE s.id = d.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ws_one_live_per_athlete
  ON workout_sessions(athlete_id) WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_session_exercises_session ON session_exercises(session_id, order_index);
CREATE INDEX IF NOT EXISTS idx_setlogs_session ON set_logs(session_id);
CREATE INDEX IF NOT EXISTS idx_setlogs_prescription ON set_logs(prescription_id);
CREATE INDEX IF NOT EXISTS idx_setlogs_session_exercise ON set_logs(session_exercise_id);
CREATE INDEX IF NOT EXISTS idx_sessions_auth_expires ON sessions_auth(expires_at);

-- Indexes for the hot read paths (dashboards, workout logging, rosters, plans).
CREATE INDEX IF NOT EXISTS idx_mesocycles_workspace ON mesocycles(workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_days_meso_order ON days(mesocycle_id, order_index);
CREATE INDEX IF NOT EXISTS idx_rx_day_order ON prescriptions(day_id, order_index);
CREATE INDEX IF NOT EXISTS idx_assign_meso_active ON assignments(mesocycle_id, active);
CREATE INDEX IF NOT EXISTS idx_ws_athlete_status_date ON workout_sessions(athlete_id, status, date);
CREATE INDEX IF NOT EXISTS idx_ws_athlete_done_date ON workout_sessions(athlete_id, date) WHERE status = 'done';
CREATE INDEX IF NOT EXISTS idx_ws_assign_week_status ON workout_sessions(assignment_id, week, status);
CREATE INDEX IF NOT EXISTS idx_setlogs_exercise_session ON set_logs(exercise_id, session_id) WHERE completed;
CREATE INDEX IF NOT EXISTS idx_setlogs_prescription_session ON set_logs(prescription_id, session_id) WHERE completed;

CREATE TABLE IF NOT EXISTS body_weights (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date date NOT NULL,
  weight_kg double precision NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, date)
);
CREATE INDEX IF NOT EXISTS idx_body_weights_user_date ON body_weights(user_id, date DESC);

CREATE TABLE IF NOT EXISTS exercise_notes (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exercise_id text NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, exercise_id)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);
