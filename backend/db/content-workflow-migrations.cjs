'use strict';

const steps = [
  {
    name: 'create tenant-scoped content drafts',
    sql: `CREATE TABLE IF NOT EXISTS public.content_drafts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      brand_id UUID NOT NULL REFERENCES public.brands(brand_id) ON DELETE CASCADE,
      created_by_user_id UUID REFERENCES public.users(user_id) ON DELETE SET NULL,
      platform VARCHAR(32) NOT NULL CHECK (platform IN ('instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x')),
      title VARCHAR(200) NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      content JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(content) = 'object'),
      status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'archived')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (id, brand_id)
    )`,
  },
  {
    name: 'index content drafts by tenant and update time',
    sql: 'CREATE INDEX IF NOT EXISTS idx_content_drafts_brand_updated ON public.content_drafts (brand_id, updated_at DESC)',
  },
  {
    name: 'index content drafts by tenant platform status',
    sql: 'CREATE INDEX IF NOT EXISTS idx_content_drafts_brand_platform_status ON public.content_drafts (brand_id, platform, status)',
  },
  {
    name: 'grant content draft access to runtime role',
    sql: `DO $drafts$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ecm_ai_runtime') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.content_drafts TO ecm_ai_runtime';
      END IF;
    END
    $drafts$`,
  },
  {
    name: 'create content drafts updated_at trigger',
    sql: `DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'content_drafts_updated_at'
          AND tgrelid = 'public.content_drafts'::regclass
      ) THEN
        CREATE TRIGGER content_drafts_updated_at
          BEFORE UPDATE ON public.content_drafts
          FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
      END IF;
    END $$`,
  },
];

module.exports = { steps };
