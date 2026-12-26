'use strict';

const steps = [
  {
    name: 'create oauth_states',
    sql: `CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash CHAR(64) PRIMARY KEY,
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      provider VARCHAR(32) NOT NULL CHECK (provider IN ('meta')),
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'index oauth_states expiry',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_states_expiry ON oauth_states(expires_at)',
  },
  {
    name: 'create oauth_connections',
    sql: `CREATE TABLE IF NOT EXISTS oauth_connections (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      provider VARCHAR(32) NOT NULL CHECK (provider IN ('meta')),
      provider_user_id VARCHAR(128) NOT NULL,
      provider_user_name VARCHAR(255),
      access_token_ciphertext BYTEA NOT NULL,
      access_token_iv BYTEA NOT NULL,
      access_token_tag BYTEA NOT NULL,
      token_expires_at TIMESTAMPTZ,
      granted_scopes TEXT[] NOT NULL DEFAULT '{}',
      status VARCHAR(24) NOT NULL DEFAULT 'connected'
        CHECK (status IN ('connected', 'reauthorization_required', 'disconnected')),
      connected_by_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
      connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (brand_id, provider, provider_user_id),
      UNIQUE (id, brand_id)
    )`,
  },
  {
    name: 'index oauth_connections tenant provider',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_connections_brand_provider ON oauth_connections(brand_id, provider, status)',
  },
  {
    name: 'create oauth_assets',
    sql: `CREATE TABLE IF NOT EXISTS oauth_assets (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      connection_id UUID NOT NULL,
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      provider_asset_id VARCHAR(128) NOT NULL,
      asset_type VARCHAR(48) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      selected BOOLEAN NOT NULL DEFAULT FALSE,
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT oauth_assets_connection_brand_fk
        FOREIGN KEY (connection_id, brand_id)
        REFERENCES oauth_connections(id, brand_id) ON DELETE CASCADE,
      UNIQUE (connection_id, provider_asset_id)
    )`,
  },
  {
    name: 'index oauth_assets tenant selection',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_assets_brand_selected ON oauth_assets(brand_id, selected) WHERE selected = TRUE',
  },
  {
    name: 'create oauth_audit_events',
    sql: `CREATE TABLE IF NOT EXISTS oauth_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
      provider VARCHAR(32) NOT NULL CHECK (provider IN ('meta')),
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      metadata JSONB NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'index oauth audit tenant chronology',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_audit_brand_created ON oauth_audit_events(brand_id, created_at DESC)',
  },
  {
    name: 'grant OAuth table access to the configured runtime role',
    sql: `DO $ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
          public.oauth_states, public.oauth_connections, public.oauth_assets, public.oauth_audit_events
          TO ecm_ai_runtime';
      END IF;
    END $`,
  },
  {
    name: 'create oauth updated_at trigger',
    sql: `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'oauth_connections_updated_at'
          AND tgrelid = 'public.oauth_connections'::regclass
      ) THEN
        CREATE TRIGGER oauth_connections_updated_at
          BEFORE UPDATE ON oauth_connections
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      END IF;
    END $$`,
  },
];

module.exports = { steps };
