'use strict';

const steps = [
  {
    name: 'create agency workspaces',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_workspaces (
      agency_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      name VARCHAR(255) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'suspended', 'closed')),
      created_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_brand_id),
      UNIQUE (agency_id, owner_brand_id)
    )`,
  },
  {
    name: 'create agency-owned Meta connections',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_connections (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      provider VARCHAR(16) NOT NULL DEFAULT 'meta' CHECK (provider = 'meta'),
      provider_user_id VARCHAR(128) NOT NULL,
      provider_user_name VARCHAR(255),
      access_token_ciphertext BYTEA NOT NULL,
      access_token_iv BYTEA NOT NULL,
      access_token_tag BYTEA NOT NULL,
      token_expires_at TIMESTAMPTZ,
      granted_scopes TEXT[] NOT NULL DEFAULT '{}',
      status VARCHAR(24) NOT NULL DEFAULT 'connected'
        CHECK (status IN ('connected', 'reauthorization_required', 'disconnected')),
      connected_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (agency_id, provider, provider_user_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create one-time agency Meta OAuth states',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_oauth_states (
      state_hash CHAR(64) PRIMARY KEY,
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      owner_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
      browser_nonce_hash CHAR(64) NOT NULL,
      provider VARCHAR(16) NOT NULL DEFAULT 'meta' CHECK (provider = 'meta'),
      consumed_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (state_hash ~ '^[a-f0-9]{64}
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_ad_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      business_id VARCHAR(128) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      ownership_verified_at TIMESTAMPTZ NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (connection_id, agency_id)
        REFERENCES public.agency_meta_connections(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_id, provider_asset_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create client assignments for agency-owned ad accounts',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_ad_account_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      agency_ad_account_id UUID NOT NULL,
      client_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'revoked')),
      assigned_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (agency_ad_account_id, agency_id)
        REFERENCES public.agency_meta_ad_accounts(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_ad_account_id, client_brand_id)
    )`,
  },
  {
    name: 'prevent one agency ad account from serving multiple active clients',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_ad_account_one_active_client
      ON public.agency_ad_account_assignments(agency_ad_account_id)
      WHERE status = 'active'`,
  },
  {
    name: 'index agency client assignments',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_assignments_client_status
      ON public.agency_ad_account_assignments(client_brand_id, status)`,
  },
  {
    name: 'create agency Meta audit events',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      client_brand_id UUID REFERENCES public.brands(brand_id) ON DELETE SET NULL,
      ad_account_id UUID REFERENCES public.agency_meta_ad_accounts(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'grant agency Meta tables to runtime role',
    sql: `DO $agency$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agency_workspaces, public.agency_meta_connections, public.agency_meta_ad_accounts, public.agency_ad_account_assignments, public.agency_meta_audit_events, public.agency_meta_oauth_states, public.agency_meta_oauth_pending TO ecm_ai_runtime';
      END IF;
    END $agency$`,
  },
];

module.exports = { steps };
),
      CHECK (browser_nonce_hash ~ '^[a-f0-9]{64}
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_ad_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      business_id VARCHAR(128) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      ownership_verified_at TIMESTAMPTZ NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (connection_id, agency_id)
        REFERENCES public.agency_meta_connections(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_id, provider_asset_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create client assignments for agency-owned ad accounts',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_ad_account_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      agency_ad_account_id UUID NOT NULL,
      client_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'revoked')),
      assigned_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (agency_ad_account_id, agency_id)
        REFERENCES public.agency_meta_ad_accounts(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_ad_account_id, client_brand_id)
    )`,
  },
  {
    name: 'prevent one agency ad account from serving multiple active clients',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_ad_account_one_active_client
      ON public.agency_ad_account_assignments(agency_ad_account_id)
      WHERE status = 'active'`,
  },
  {
    name: 'index agency client assignments',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_assignments_client_status
      ON public.agency_ad_account_assignments(client_brand_id, status)`,
  },
  {
    name: 'create agency Meta audit events',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      client_brand_id UUID REFERENCES public.brands(brand_id) ON DELETE SET NULL,
      ad_account_id UUID REFERENCES public.agency_meta_ad_accounts(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'grant agency Meta tables to runtime role',
    sql: `DO $agency$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agency_workspaces, public.agency_meta_connections, public.agency_meta_ad_accounts, public.agency_ad_account_assignments, public.agency_meta_audit_events TO ecm_ai_runtime';
      END IF;
    END $agency$`,
  },
];

module.exports = { steps };
),
      UNIQUE (agency_id, state_hash)
    )`,
  },
  {
    name: 'index active agency Meta OAuth states',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_meta_oauth_states_expiry
      ON public.agency_meta_oauth_states(expires_at)
      WHERE consumed_at IS NULL`,
  },
  {
    name: 'create short-lived agency Meta OAuth pending credentials',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_oauth_pending (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      ticket_hash CHAR(64) NOT NULL UNIQUE,
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      owner_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
      browser_nonce_hash CHAR(64) NOT NULL,
      provider_user_id VARCHAR(128) NOT NULL,
      provider_user_name VARCHAR(255),
      access_token_ciphertext BYTEA NOT NULL,
      access_token_iv BYTEA NOT NULL,
      access_token_tag BYTEA NOT NULL,
      token_expires_at TIMESTAMPTZ,
      granted_scopes TEXT[] NOT NULL DEFAULT '{}',
      assets JSONB NOT NULL DEFAULT '[]'::jsonb,
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (ticket_hash ~ '^[a-f0-9]{64}
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_ad_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      business_id VARCHAR(128) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      ownership_verified_at TIMESTAMPTZ NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (connection_id, agency_id)
        REFERENCES public.agency_meta_connections(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_id, provider_asset_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create client assignments for agency-owned ad accounts',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_ad_account_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      agency_ad_account_id UUID NOT NULL,
      client_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'revoked')),
      assigned_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (agency_ad_account_id, agency_id)
        REFERENCES public.agency_meta_ad_accounts(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_ad_account_id, client_brand_id)
    )`,
  },
  {
    name: 'prevent one agency ad account from serving multiple active clients',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_ad_account_one_active_client
      ON public.agency_ad_account_assignments(agency_ad_account_id)
      WHERE status = 'active'`,
  },
  {
    name: 'index agency client assignments',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_assignments_client_status
      ON public.agency_ad_account_assignments(client_brand_id, status)`,
  },
  {
    name: 'create agency Meta audit events',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      client_brand_id UUID REFERENCES public.brands(brand_id) ON DELETE SET NULL,
      ad_account_id UUID REFERENCES public.agency_meta_ad_accounts(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'grant agency Meta tables to runtime role',
    sql: `DO $agency$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agency_workspaces, public.agency_meta_connections, public.agency_meta_ad_accounts, public.agency_ad_account_assignments, public.agency_meta_audit_events TO ecm_ai_runtime';
      END IF;
    END $agency$`,
  },
];

module.exports = { steps };
),
      CHECK (browser_nonce_hash ~ '^[a-f0-9]{64}
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_ad_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      business_id VARCHAR(128) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      ownership_verified_at TIMESTAMPTZ NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (connection_id, agency_id)
        REFERENCES public.agency_meta_connections(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_id, provider_asset_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create client assignments for agency-owned ad accounts',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_ad_account_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      agency_ad_account_id UUID NOT NULL,
      client_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'revoked')),
      assigned_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (agency_ad_account_id, agency_id)
        REFERENCES public.agency_meta_ad_accounts(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_ad_account_id, client_brand_id)
    )`,
  },
  {
    name: 'prevent one agency ad account from serving multiple active clients',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_ad_account_one_active_client
      ON public.agency_ad_account_assignments(agency_ad_account_id)
      WHERE status = 'active'`,
  },
  {
    name: 'index agency client assignments',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_assignments_client_status
      ON public.agency_ad_account_assignments(client_brand_id, status)`,
  },
  {
    name: 'create agency Meta audit events',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      client_brand_id UUID REFERENCES public.brands(brand_id) ON DELETE SET NULL,
      ad_account_id UUID REFERENCES public.agency_meta_ad_accounts(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'grant agency Meta tables to runtime role',
    sql: `DO $agency$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agency_workspaces, public.agency_meta_connections, public.agency_meta_ad_accounts, public.agency_ad_account_assignments, public.agency_meta_audit_events TO ecm_ai_runtime';
      END IF;
    END $agency$`,
  },
];

module.exports = { steps };
)
    )`,
  },
  {
    name: 'index agency Meta OAuth pending expiry',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_meta_oauth_pending_expiry
      ON public.agency_meta_oauth_pending(expires_at)
      WHERE consumed_at IS NULL`,
  },
  {
    name: 'create agency-owned Meta ad account inventory',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_ad_accounts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      business_id VARCHAR(128) NOT NULL,
      name VARCHAR(255) NOT NULL,
      currency VARCHAR(8),
      timezone_name VARCHAR(96),
      provider_status INTEGER,
      ownership_verified_at TIMESTAMPTZ NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (connection_id, agency_id)
        REFERENCES public.agency_meta_connections(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_id, provider_asset_id),
      UNIQUE (id, agency_id)
    )`,
  },
  {
    name: 'create client assignments for agency-owned ad accounts',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_ad_account_assignments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL,
      agency_ad_account_id UUID NOT NULL,
      client_brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE RESTRICT,
      status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'revoked')),
      assigned_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      verified_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (agency_ad_account_id, agency_id)
        REFERENCES public.agency_meta_ad_accounts(id, agency_id) ON DELETE CASCADE,
      UNIQUE (agency_ad_account_id, client_brand_id)
    )`,
  },
  {
    name: 'prevent one agency ad account from serving multiple active clients',
    sql: `CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_ad_account_one_active_client
      ON public.agency_ad_account_assignments(agency_ad_account_id)
      WHERE status = 'active'`,
  },
  {
    name: 'index agency client assignments',
    sql: `CREATE INDEX IF NOT EXISTS idx_agency_assignments_client_status
      ON public.agency_ad_account_assignments(client_brand_id, status)`,
  },
  {
    name: 'create agency Meta audit events',
    sql: `CREATE TABLE IF NOT EXISTS public.agency_meta_audit_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      agency_id UUID NOT NULL REFERENCES public.agency_workspaces(agency_id) ON DELETE CASCADE,
      actor_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      event_type VARCHAR(64) NOT NULL,
      outcome VARCHAR(24) NOT NULL CHECK (outcome IN ('success', 'failure', 'revoked')),
      client_brand_id UUID REFERENCES public.brands(brand_id) ON DELETE SET NULL,
      ad_account_id UUID REFERENCES public.agency_meta_ad_accounts(id) ON DELETE SET NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
  },
  {
    name: 'grant agency Meta tables to runtime role',
    sql: `DO $agency$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.agency_workspaces, public.agency_meta_connections, public.agency_meta_ad_accounts, public.agency_ad_account_assignments, public.agency_meta_audit_events TO ecm_ai_runtime';
      END IF;
    END $agency$`,
  },
];

module.exports = { steps };
