CREATE INDEX notifications_user_history_idx ON notifications (user_id, created_at DESC, id DESC);
CREATE INDEX notifications_history_idx ON notifications (created_at DESC, id DESC);
