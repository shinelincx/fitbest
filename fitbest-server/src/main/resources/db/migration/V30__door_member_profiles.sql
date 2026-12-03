CREATE TABLE door_member_profiles (
    id uuid PRIMARY KEY,
    org_id uuid NOT NULL REFERENCES orgs(id),
    gym_id uuid NOT NULL REFERENCES gyms(id),
    name varchar(120) NOT NULL,
    user_id uuid REFERENCES users(id),
    card_no varchar(20),
    CONSTRAINT door_member_org_account UNIQUE (org_id, user_id),
    CONSTRAINT door_member_org_card UNIQUE (org_id, card_no)
);

CREATE INDEX door_member_gym_idx ON door_member_profiles(gym_id, name, id);
