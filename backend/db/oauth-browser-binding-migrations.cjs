'use strict';

const steps = [
  {
    name: 'add browser proof hash to OAuth state transactions',
    sql: 'ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS browser_nonce_hash CHAR(64)',
  },
  {
    name: 'create pending OAuth connection handoffs',
    sql: `CREATE TABLE IF NOT EXISTS oauth_pending_connections (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ticket_hash CHAR(64) NOT NULL UNIQUE,
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      browser_nonce_hash CHAR(64) NOT NULL,
      provider VARCHAR(32) NOT NULL CHECK (provider IN ('meta')),
      provider_user_id VARCHAR(128) NOT NULL,
      provider_user_name VARCHAR(255),
      access_token_ciphertext BYTEA NOT NULL,
      access_token_iv BYTEA NOT NULL,
      access_token_tag BYTEA NOT NULL,
      token_expires_at TIMESTAMPTZ,
      granted_scopes TEXT[] NOT NULL DEFAULT '{}',
      assets JSONB NOT NULL CHECK (jsonb_typeof(assets) = 'array'),
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'index pending OAuth connection expiry',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_pending_connections_expiry ON oauth_pending_connections(expires_at) WHERE consumed_at IS NULL',
  },
  {
    name: 'grant pending OAuth connections to runtime role',
    sql: `DO $handoff$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.oauth_pending_connections TO ecm_ai_runtime';
      END IF;
    END $handoff$`,
  },
];

module.exports = { steps };
