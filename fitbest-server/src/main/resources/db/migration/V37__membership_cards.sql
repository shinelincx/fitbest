CREATE TABLE membership_products (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id),
    name varchar(120) NOT NULL,
    price numeric(14,2) NOT NULL CHECK (price >= 0),
    duration_months integer CHECK (duration_months > 0),
    gym_ids uuid[] NOT NULL CHECK (cardinality(gym_ids) > 0),
    benefits jsonb NOT NULL CHECK (jsonb_typeof(benefits) = 'array' AND jsonb_array_length(benefits) > 0)
);

CREATE TABLE membership_cards (
    id uuid PRIMARY KEY,
    product_id uuid NOT NULL REFERENCES membership_products(id),
    member_id uuid NOT NULL REFERENCES door_member_profiles(id),
    org_id uuid NOT NULL REFERENCES orgs(id),
    gym_id uuid NOT NULL REFERENCES gyms(id),
    name varchar(120) NOT NULL,
    gym_ids uuid[] NOT NULL CHECK (cardinality(gym_ids) > 0),
    starts_on date NOT NULL,
    ends_on date CHECK (ends_on >= starts_on),
    state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','stopped','refunded')),
    pending_change boolean NOT NULL DEFAULT false
);
CREATE INDEX membership_cards_owner ON membership_cards(member_id);
CREATE INDEX membership_cards_expiry ON membership_cards(ends_on) WHERE state <> 'refunded';

CREATE TABLE membership_benefits (
    id uuid PRIMARY KEY,
    card_id uuid NOT NULL REFERENCES membership_cards(id),
    kind text NOT NULL CHECK (kind IN ('term','visit','stored','personal','group')),
    balance numeric(14,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    held numeric(14,2) NOT NULL DEFAULT 0 CHECK (held >= 0 AND held <= balance),
    UNIQUE(card_id,kind),
    CHECK (kind='stored' OR balance=trunc(balance)),
    CHECK (kind='stored' OR held=trunc(held))
);

CREATE TABLE membership_gym_prices (
    gym_id uuid PRIMARY KEY REFERENCES gyms(id),
    price numeric(14,2) NOT NULL CHECK (price > 0)
);

CREATE TABLE membership_entries (
    id uuid PRIMARY KEY,
    card_id uuid NOT NULL REFERENCES membership_cards(id),
    member_id uuid NOT NULL REFERENCES door_member_profiles(id),
    gym_id uuid NOT NULL REFERENCES gyms(id),
    kind text NOT NULL,
    benefit_id uuid REFERENCES membership_benefits(id),
    delta numeric(14,2) NOT NULL,
    remaining numeric(14,2) NOT NULL CHECK (remaining >= 0),
    details text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    actor_id uuid,
    operation_id uuid NOT NULL,
    UNIQUE(kind, operation_id)
);
CREATE INDEX membership_entries_owner ON membership_entries(member_id,created_at DESC);
