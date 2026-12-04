CREATE TABLE membership_reservations (
    booking_id uuid PRIMARY KEY REFERENCES store_reservations(id) ON DELETE CASCADE,
    card_id uuid NOT NULL REFERENCES membership_cards(id),
    member_id uuid NOT NULL REFERENCES door_member_profiles(id),
    benefit_id uuid NOT NULL REFERENCES membership_benefits(id),
    amount numeric(14,2) NOT NULL CHECK (amount >= 0),
    state text NOT NULL DEFAULT 'held' CHECK (state IN ('held','settled','released','unverified')),
    settled_at timestamptz
);
CREATE INDEX membership_reservations_card ON membership_reservations(card_id,state);

CREATE TABLE membership_late_reviews (
    booking_id uuid PRIMARY KEY REFERENCES membership_reservations(booking_id),
    evidence text NOT NULL,
    submitted_by uuid NOT NULL,
    reviewed_by uuid,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    confirmed_at timestamptz,
    state text NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','approved','declined','settled','difference'))
);
