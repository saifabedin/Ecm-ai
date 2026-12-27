'use strict';

const steps = [
  {
    name: 'create per-tenant Meta ad account operating preferences',
    sql: `CREATE TABLE IF NOT EXISTS oauth_ad_account_preferences (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id UUID NOT NULL REFERENCES brands(brand_id) ON DELETE CASCADE,
      connection_id UUID NOT NULL,
      provider_asset_id VARCHAR(128) NOT NULL,
      management_mode VARCHAR(24) NOT NULL DEFAULT 'customer_managed'
        CHECK (management_mode IN ('customer_managed', 'agency_managed')),
      billing_owner VARCHAR(16) NOT NULL DEFAULT 'customer'
        CHECK (billing_owner IN ('customer', 'agency')),
      agency_business_id VARCHAR(128),
      created_by_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
      updated_by_user_id UUID REFERENCES users(user_id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT oauth_ad_account_preferences_connection_brand_fk
        FOREIGN KEY (connection_id, brand_id)
        REFERENCES oauth_connections(id, brand_id) ON DELETE CASCADE,
      CONSTRAINT oauth_ad_account_preferences_asset_fk
        FOREIGN KEY (connection_id, provider_asset_id)
        REFERENCES oauth_assets(connection_id, provider_asset_id) ON DELETE CASCADE,
      CONSTRAINT oauth_ad_account_preferences_tenant_account_unique
        UNIQUE (brand_id, connection_id, provider_asset_id),
      CONSTRAINT oauth_ad_account_preferences_provider_asset_unique
        UNIQUE (provider_asset_id),
      CONSTRAINT oauth_ad_account_preferences_agency_billing_check
        CHECK (billing_owner <> 'agency' OR
          (management_mode = 'agency_managed' AND agency_business_id IS NOT NULL))
    )`,
  },
  {
    name: 'index tenant ad account operating preferences',
    sql: 'CREATE INDEX IF NOT EXISTS idx_oauth_ad_account_preferences_brand ON oauth_ad_account_preferences(brand_id, management_mode, billing_owner)',
  },
  {
    name: 'create ad account preferences updated_at trigger',
    sql: `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'oauth_ad_account_preferences_updated_at'
          AND tgrelid = 'public.oauth_ad_account_preferences'::regclass
      ) THEN
        CREATE TRIGGER oauth_ad_account_preferences_updated_at
          BEFORE UPDATE ON oauth_ad_account_preferences
          FOR EACH ROW EXECUTE FUNCTION update_updated_at();
      END IF;
    END $$`,
  },
  {
    name: 'grant ad account preferences to runtime role',
    sql: `DO $hybrid$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.oauth_ad_account_preferences TO ecm_ai_runtime';
      END IF;
    END $hybrid$`,
  },
];

module.exports = { steps };
