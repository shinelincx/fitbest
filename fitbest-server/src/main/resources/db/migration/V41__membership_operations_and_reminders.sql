ALTER TABLE membership_cards ADD COLUMN sale_price numeric(14,2) CHECK (sale_price >= 0);
ALTER TABLE membership_entries
    ADD COLUMN course_name varchar(160),
    ADD COLUMN attended_at timestamptz;

CREATE TABLE membership_operations (
    id uuid PRIMARY KEY,
    actor_id uuid NOT NULL,
    gym_id uuid NOT NULL REFERENCES gyms(id),
    kind text NOT NULL,
    payload jsonb NOT NULL,
    result_id uuid NOT NULL
);

CREATE TABLE membership_expiry_reminders (
    card_id uuid NOT NULL REFERENCES membership_cards(id),
    ends_on date NOT NULL,
    node_days integer NOT NULL CHECK (node_days IN (30,15,7)),
    member_id uuid NOT NULL REFERENCES door_member_profiles(id),
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    PRIMARY KEY (card_id, ends_on, node_days)
);
