ALTER TABLE door_access_requests ADD COLUMN oss_key text;
ALTER TABLE door_access_requests ADD COLUMN fetch_until timestamptz;
ALTER TABLE door_access_members ADD COLUMN face_blocked boolean NOT NULL DEFAULT false;
ALTER TABLE store_reservations ADD COLUMN partial_notice_at timestamptz;

CREATE UNIQUE INDEX door_access_current_face_idx ON door_access_requests(user_id)
    WHERE kind='face' AND state='approved' AND oss_key IS NOT NULL;

CREATE TABLE door_access_photo_cleanup (
    object_key text PRIMARY KEY,
    next_attempt timestamptz NOT NULL DEFAULT now()
);
