-- The Payroll Panchayat - schema v1 (Cloudflare D1 / SQLite)
-- Conventions: *_at = epoch milliseconds (UTC); *_on / date = 'YYYY-MM-DD' (IST);
-- money = INTEGER paise; ids = TEXT UUID for people and tickets.
PRAGMA foreign_keys = ON;

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,                       -- JSON
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);

CREATE TABLE locations (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (code GLOB '[A-Z][A-Z]*' AND length(code) BETWEEN 2 AND 5),
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE roles (
  key TEXT PRIMARY KEY,                      -- employee | hr | finance | admin
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE permissions (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL
);
CREATE TABLE role_permissions (
  role_key TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_key, permission_key)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE employee_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  employee_code TEXT UNIQUE COLLATE NOCASE,
  location_id INTEGER REFERENCES locations(id),
  department_id INTEGER REFERENCES departments(id),
  designation TEXT NOT NULL DEFAULT '',
  employment_status TEXT NOT NULL DEFAULT 'active' CHECK (employment_status IN ('active', 'exited')),
  exit_date TEXT,
  updated_at INTEGER NOT NULL
);

-- A role, optionally limited to one location (hr scope). NULL location = all locations.
CREATE TABLE user_roles (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_key TEXT NOT NULL REFERENCES roles(key),
  location_id INTEGER REFERENCES locations(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX ux_user_roles ON user_roles(user_id, role_key, ifnull(location_id, 0));

-- Server-side sessions. Only a SHA-256 of the cookie value is stored.
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'employee' CHECK (kind IN ('employee', 'former')),
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX ix_sessions_user ON sessions(user_id);
CREATE INDEX ix_sessions_expiry ON sessions(expires_at);

CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  next_path TEXT NOT NULL DEFAULT '/',
  mode TEXT NOT NULL DEFAULT 'employee',
  created_at INTEGER NOT NULL
);

-- Former employees (Full & Final only): access granted by HR to an exact personal
-- Google address, for a limited time. No anonymous access to settlement records.
CREATE TABLE external_access_grants (
  id INTEGER PRIMARY KEY,
  employee_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  personal_email TEXT NOT NULL COLLATE NOCASE,
  expires_on TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX ix_grants_email ON external_access_grants(personal_email);

CREATE TABLE payroll_cycles (
  payroll_month TEXT PRIMARY KEY CHECK (payroll_month GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  cycle_start TEXT NOT NULL,
  cycle_end TEXT NOT NULL,
  salary_credit_date TEXT,
  employees_processed INTEGER,              -- headcount processed; needed for the payroll error rate
  notes TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE campaigns (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                 -- PPC-YYYYMM
  name TEXT NOT NULL,
  payroll_month TEXT NOT NULL,
  opens_on TEXT NOT NULL,
  closes_on TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','under_review','session_scheduled','completed','archived')),
  location_id INTEGER REFERENCES locations(id),
  announcement TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE campaign_hr_reps (
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id, user_id)
);

CREATE TABLE ticket_categories (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  default_priority TEXT NOT NULL DEFAULT 'P3' CHECK (default_priority IN ('P1','P2','P3','P4')),
  is_fnf INTEGER NOT NULL DEFAULT 0,         -- the only category former employees may use
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100
);
CREATE TABLE ticket_subcategories (
  id INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES ticket_categories(id),
  name TEXT NOT NULL,
  default_priority TEXT NOT NULL DEFAULT 'P3' CHECK (default_priority IN ('P1','P2','P3','P4')),
  asks_unpaid INTEGER NOT NULL DEFAULT 0,    -- show "Is salary completely unpaid?"
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 100,
  UNIQUE (category_id, name)
);

-- Atomic per (payroll month, location) counters for ticket IDs. Never decremented.
CREATE TABLE ticket_sequences (
  payroll_month TEXT NOT NULL,
  location_code TEXT NOT NULL,
  last_value INTEGER NOT NULL,
  PRIMARY KEY (payroll_month, location_code)
);

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,                       -- internal UUID; URLs use this, never the code alone
  ticket_code TEXT NOT NULL UNIQUE,          -- PP-YYYYMM-LOC-NNNN, immutable
  idempotency_key TEXT NOT NULL,
  employee_user_id TEXT NOT NULL REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  -- snapshot at submission (the ticket keeps what was true then)
  employee_name TEXT NOT NULL,
  employee_email TEXT NOT NULL,
  employee_code TEXT NOT NULL,
  designation TEXT NOT NULL DEFAULT '',
  location_id INTEGER NOT NULL REFERENCES locations(id),
  location_code TEXT NOT NULL,               -- as used in the ticket code
  department_id INTEGER REFERENCES departments(id),
  payroll_month TEXT NOT NULL,               -- as used in the ticket code
  campaign_id INTEGER REFERENCES campaigns(id),
  category_id INTEGER NOT NULL REFERENCES ticket_categories(id),
  subcategory_id INTEGER NOT NULL REFERENCES ticket_subcategories(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  expected_amount_paise INTEGER,
  actual_amount_paise INTEGER,
  previously_reported INTEGER NOT NULL DEFAULT 0,
  previous_ticket_id TEXT REFERENCES tickets(id),
  salary_unpaid INTEGER,
  preferred_resolution TEXT NOT NULL,
  preferred_contact_time TEXT NOT NULL DEFAULT '',
  -- workflow
  status TEXT NOT NULL DEFAULT 'submitted',
  priority TEXT NOT NULL CHECK (priority IN ('P1','P2','P3','P4')),
  priority_suggested TEXT NOT NULL,
  priority_reason TEXT NOT NULL DEFAULT '',
  assigned_owner_id TEXT REFERENCES users(id),
  assigned_team TEXT NOT NULL DEFAULT 'hr' CHECK (assigned_team IN ('hr','finance')),
  finance_involved INTEGER NOT NULL DEFAULT 0,
  payroll_validation_status TEXT NOT NULL DEFAULT 'not_started',
  finance_validation_status TEXT NOT NULL DEFAULT 'not_started',
  expected_resolution_date TEXT,
  approving_authority TEXT NOT NULL DEFAULT '',
  duplicate_of_ticket_id TEXT REFERENCES tickets(id),
  escalation_level INTEGER NOT NULL DEFAULT 0,
  -- SLA clocks
  sla_ack_due_at INTEGER NOT NULL,
  sla_resolution_due_at INTEGER NOT NULL,
  sla_paused_at INTEGER,
  sla_paused_minutes INTEGER NOT NULL DEFAULT 0,
  acknowledged_at INTEGER,
  resolution_communicated_at INTEGER,
  resolved_at INTEGER,
  closed_at INTEGER,
  reopened_count INTEGER NOT NULL DEFAULT 0,
  employee_confirmation TEXT CHECK (employee_confirmation IN ('accepted','disputed')),
  first_response_at INTEGER,
  version INTEGER NOT NULL DEFAULT 0,        -- optimistic locking
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (created_by, idempotency_key)
);
CREATE INDEX ix_tickets_employee ON tickets(employee_user_id, created_at DESC);
CREATE INDEX ix_tickets_status ON tickets(status, priority);
CREATE INDEX ix_tickets_owner ON tickets(assigned_owner_id, status);
CREATE INDEX ix_tickets_location ON tickets(location_id, status);
CREATE INDEX ix_tickets_month ON tickets(payroll_month, location_id);
CREATE INDEX ix_tickets_campaign ON tickets(campaign_id);
CREATE INDEX ix_tickets_created ON tickets(created_at);
CREATE INDEX ix_tickets_finance ON tickets(finance_involved, status);

CREATE TABLE ticket_assignments (
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  assigned_to TEXT REFERENCES users(id),
  team TEXT NOT NULL,
  assigned_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_assignments_ticket ON ticket_assignments(ticket_id);

CREATE TABLE ticket_comments (
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id),
  author_role TEXT NOT NULL,                 -- employee | hr | finance | admin | system
  visibility TEXT NOT NULL CHECK (visibility IN ('employee','internal')),
  kind TEXT NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment','info_request','resolution','system')),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_comments_ticket ON ticket_comments(ticket_id, created_at);

CREATE TABLE ticket_status_history (
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_history_ticket ON ticket_status_history(ticket_id, created_at);

-- Metadata only. Attachments stay off until a secure, approved store and scanning exist.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  storage_key TEXT NOT NULL,
  scan_status TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clean','rejected')),
  created_at INTEGER NOT NULL
);

CREATE TABLE sla_policies (
  priority TEXT PRIMARY KEY CHECK (priority IN ('P1','P2','P3','P4')),
  label TEXT NOT NULL,
  example TEXT NOT NULL DEFAULT '',
  ack_value INTEGER NOT NULL,
  ack_unit TEXT NOT NULL CHECK (ack_unit IN ('hours','days')),
  resolution_value INTEGER NOT NULL,
  resolution_unit TEXT NOT NULL CHECK (resolution_unit IN ('hours','days')),
  updated_at INTEGER NOT NULL
);

CREATE TABLE sla_events (
  id INTEGER PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                        -- pause | resume | priority_override | escalation | breach
  event_key TEXT,                            -- de-duplicates automatic events
  reason TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  actor_id TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_sla_events_ticket ON sla_events(ticket_id, created_at);
CREATE UNIQUE INDEX ux_sla_events_key ON sla_events(ticket_id, event_key) WHERE event_key IS NOT NULL;

CREATE TABLE escalation_rules (
  id INTEGER PRIMARY KEY,
  trigger TEXT NOT NULL CHECK (trigger IN ('ack_breach','resolution_at_risk','resolution_breach','resolution_breach_1d')),
  priority TEXT CHECK (priority IN ('P1','P2','P3','P4')),
  notify_role TEXT NOT NULL CHECK (notify_role IN ('owner','hr','admin')),
  level INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE routing_rules (
  id INTEGER PRIMARY KEY,
  location_id INTEGER REFERENCES locations(id),
  category_id INTEGER REFERENCES ticket_categories(id),
  priority TEXT CHECK (priority IN ('P1','P2','P3','P4')),
  assignee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team TEXT NOT NULL DEFAULT 'hr' CHECK (team IN ('hr','finance')),
  created_at INTEGER NOT NULL
);

CREATE TABLE holidays (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  name TEXT NOT NULL,
  location_id INTEGER REFERENCES locations(id)   -- NULL = all locations
);
CREATE UNIQUE INDEX ux_holidays ON holidays(date, ifnull(location_id, 0));

CREATE TABLE financial_adjustments (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  discrepancy_paise INTEGER,
  approved_correction_paise INTEGER,
  adjustment_payroll_month TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (payment_status IN ('pending_approval','approved','scheduled','paid','not_required','cancelled')),
  committed_date TEXT,
  actual_correction_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at INTEGER NOT NULL
);
CREATE INDEX ix_adjustments_status ON financial_adjustments(payment_status);

CREATE TABLE root_cause_records (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  confirmed_error INTEGER NOT NULL DEFAULT 0,
  preventable INTEGER,
  corrective_action TEXT NOT NULL DEFAULT '',
  preventive_action TEXT NOT NULL DEFAULT '',
  action_owner TEXT NOT NULL DEFAULT '',
  target_date TEXT,
  created_by TEXT REFERENCES users(id),
  updated_at INTEGER NOT NULL
);
CREATE INDEX ix_rca_category ON root_cause_records(category);

CREATE TABLE appointment_sessions (
  id INTEGER PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  location_id INTEGER REFERENCES locations(id),
  mode TEXT NOT NULL CHECK (mode IN ('in_person','virtual')),
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  slot_minutes INTEGER NOT NULL CHECK (slot_minutes IN (10,15,20,30)),
  max_appointments INTEGER,
  hr_rep_id TEXT REFERENCES users(id),
  meeting_link TEXT NOT NULL DEFAULT '',
  venue TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_sessions_campaign ON appointment_sessions(campaign_id, date);

CREATE TABLE appointment_slots (
  id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES appointment_sessions(id) ON DELETE CASCADE,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  UNIQUE (session_id, starts_at)
);

CREATE TABLE appointment_bookings (
  id INTEGER PRIMARY KEY,
  slot_id INTEGER NOT NULL REFERENCES appointment_slots(id) ON DELETE CASCADE,
  session_id INTEGER NOT NULL REFERENCES appointment_sessions(id) ON DELETE CASCADE,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  employee_user_id TEXT NOT NULL REFERENCES users(id),
  ticket_id TEXT REFERENCES tickets(id),
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','cancelled','completed','no_show')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- No double booking, enforced by the database: one live booking per slot,
-- one live booking per employee per campaign.
CREATE UNIQUE INDEX ux_booking_slot ON appointment_bookings(slot_id) WHERE status = 'booked';
CREATE UNIQUE INDEX ux_booking_employee ON appointment_bookings(employee_user_id, campaign_id) WHERE status = 'booked';

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ticket_id TEXT REFERENCES tickets(id) ON DELETE CASCADE,
  title TEXT NOT NULL,                       -- never salary amounts or descriptions
  link TEXT NOT NULL DEFAULT '',
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_notifications_user ON notifications(user_id, read_at, created_at DESC);

CREATE TABLE employee_feedback (
  ticket_id TEXT PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  employee_user_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  resolved_satisfactorily INTEGER,
  timely INTEGER,
  clear_communication INTEGER,
  comments TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE TABLE kb_articles (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,                        -- Markdown
  category_id INTEGER REFERENCES ticket_categories(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  sort_order INTEGER NOT NULL DEFAULT 100,
  updated_by TEXT REFERENCES users(id),
  updated_at INTEGER NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at INTEGER
);

CREATE TABLE saved_views (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  query TEXT NOT NULL,                       -- JSON of filter params
  created_at INTEGER NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  actor_id TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',        -- JSON; never free-text payroll descriptions
  created_at INTEGER NOT NULL
);
CREATE INDEX ix_audit_created ON audit_logs(created_at DESC);
CREATE INDEX ix_audit_entity ON audit_logs(entity_type, entity_id);
CREATE INDEX ix_audit_actor ON audit_logs(actor_id, created_at DESC);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
