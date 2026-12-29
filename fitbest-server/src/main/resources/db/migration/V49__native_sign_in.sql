ALTER TYPE "IdentityType" ADD VALUE IF NOT EXISTS 'apple';
ALTER TYPE "IdentityType" ADD VALUE IF NOT EXISTS 'google';

-- Preserve the ownership check if a later Apple token omits the email.
CREATE TABLE pending_native_links (
    provider text NOT NULL,
    subject text NOT NULL,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (provider, subject)
);
