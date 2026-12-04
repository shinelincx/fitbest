CREATE TABLE membership_card_changes (
    id uuid PRIMARY KEY,
    card_id uuid NOT NULL REFERENCES membership_cards(id),
    member_id uuid NOT NULL REFERENCES door_member_profiles(id),
    kind text NOT NULL CHECK (kind IN ('stop','resume','extend','transfer','refund')),
    reason varchar(400) NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
    requested_by uuid NOT NULL REFERENCES admin_users(id),
    requested_at timestamptz NOT NULL DEFAULT now(),
    target_member_id uuid REFERENCES door_member_profiles(id),
    old_ends_on date,
    new_ends_on date,
    reviewed_by uuid REFERENCES admin_users(id),
    reviewed_at timestamptz,
    approved_amount numeric(14,2) CHECK (approved_amount >= 0),
    actual_amount numeric(14,2) CHECK (actual_amount >= 0),
    refund_receipt varchar(400),
    refunded_at timestamptz,
    refunded_by uuid REFERENCES admin_users(id)
);
CREATE UNIQUE INDEX membership_card_change_pending ON membership_card_changes(card_id) WHERE state='pending';
CREATE INDEX membership_card_change_history ON membership_card_changes(card_id,requested_at DESC);
