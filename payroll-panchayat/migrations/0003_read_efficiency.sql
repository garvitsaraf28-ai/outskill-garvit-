-- Indexes that keep the busiest queries index-only, so daily D1 "rows read"
-- stays far below the free allowance even after years of tickets.
CREATE INDEX IF NOT EXISTS ix_tickets_resolution_at ON tickets(resolution_communicated_at);
CREATE INDEX IF NOT EXISTS ix_feedback_created ON employee_feedback(created_at);
CREATE INDEX IF NOT EXISTS ix_notifications_created ON notifications(created_at);
CREATE INDEX IF NOT EXISTS ix_sessions_last_seen ON sessions(last_seen_at);
CREATE INDEX IF NOT EXISTS ix_rate_limits_window ON rate_limits(window_start);
