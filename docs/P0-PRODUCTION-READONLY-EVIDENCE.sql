-- ECM-AI P0 production evidence collection
-- READ ONLY. Run in Neon SQL Editor only after selecting the exact intended
-- project/branch/database. This script does not modify schema or rows.
-- Do not paste connection strings, credentials, row bodies, emails, or tokens
-- into GitHub/issues/chat. Return only redacted/aggregate output.
--
-- Run each SELECT independently if the SQL editor does not accept a batch.
-- No ownership is inferred from identifiers or counts.

BEGIN READ ONLY;

-- 1) Runtime target fingerprint (record the result privately for the operator).
SELECT
  current_database() AS database_name,
  current_schema() AS current_schema,
  current_user AS database_role,
  current_setting('search_path') AS search_path,
  version() AS postgres_version;

-- 2) Relevant schemas and identity/data columns. This is metadata only.
SELECT
  table_schema,
  table_name,
  column_name,
  ordinal_position,
  data_type,
  udt_name,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema IN ('public', 'ecm', 'vid', 'drizzle')
  AND table_name IN (
    'users', 'tenants', 'brands', 'auth_users', 'auth_tenants',
    'memory', 'shared_memory', 'memory_references', 'memory_conflicts',
    'agent_runs', 'logs', 'engine_jobs', 'commands'
  )
ORDER BY table_schema, table_name, ordinal_position;

-- 3) Primary, unique, and foreign-key constraints for the same relevant tables.
SELECT
  tc.table_schema,
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name,
  ccu.table_schema AS referenced_schema,
  ccu.table_name AS referenced_table,
  ccu.column_name AS referenced_column
FROM information_schema.table_constraints tc
LEFT JOIN information_schema.key_column_usage kcu
  ON tc.constraint_catalog = kcu.constraint_catalog
 AND tc.constraint_schema = kcu.constraint_schema
 AND tc.constraint_name = kcu.constraint_name
LEFT JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_catalog = ccu.constraint_catalog
 AND tc.constraint_schema = ccu.constraint_schema
 AND tc.constraint_name = ccu.constraint_name
WHERE tc.table_schema IN ('public', 'ecm', 'vid')
  AND tc.table_name IN (
    'users', 'tenants', 'brands', 'auth_users', 'auth_tenants',
    'memory', 'shared_memory', 'memory_references', 'memory_conflicts',
    'agent_runs', 'logs', 'engine_jobs', 'commands'
  )
ORDER BY tc.table_schema, tc.table_name, tc.constraint_type, tc.constraint_name, kcu.ordinal_position;

-- 4) Redacted aggregate for the six known public.memory records.
-- Fingerprints let an operator compare stable tenant/brand pairs without
-- disclosing the raw IDs. This does not prove those IDs are canonical owners.
SELECT
  COUNT(*)::bigint AS total_rows,
  COUNT(*) FILTER (WHERE tenant_id IS NULL)::bigint AS null_tenant_rows,
  COUNT(*) FILTER (WHERE brand_id IS NULL)::bigint AS null_brand_rows,
  COUNT(DISTINCT tenant_id)::bigint AS distinct_tenant_ids,
  COUNT(DISTINCT brand_id)::bigint AS distinct_brand_ids,
  COUNT(DISTINCT md5(
    COALESCE(tenant_id::text, '<null>') || ':' ||
    COALESCE(brand_id::text, '<null>')
  ))::bigint AS distinct_tenant_brand_pairs
FROM public.memory;

-- 5) Pair fingerprints and counts only; no memory type/data/key/body is returned.
SELECT
  md5(
    COALESCE(tenant_id::text, '<null>') || ':' ||
    COALESCE(brand_id::text, '<null>')
  ) AS tenant_brand_pair_fingerprint,
  COUNT(*)::bigint AS row_count
FROM public.memory
GROUP BY 1
ORDER BY row_count DESC, tenant_brand_pair_fingerprint;

-- 6) Shared-memory ownership classification only; no content is returned.
SELECT
  CASE
    WHEN tenant_id IS NULL THEN 'NULL'
    WHEN BTRIM(tenant_id::text) = '' THEN 'BLANK'
    WHEN LOWER(BTRIM(tenant_id::text)) = 'global' THEN 'GLOBAL'
    WHEN LOWER(BTRIM(tenant_id::text)) = 'default' THEN 'DEFAULT'
    ELSE 'NON_SENTINEL'
  END AS ownership_class,
  COUNT(*)::bigint AS row_count,
  COUNT(DISTINCT tenant_id)::bigint AS distinct_tenant_values
FROM public.shared_memory
GROUP BY 1
ORDER BY 1;

-- 7) Reference/conflict counts by endpoint ownership class. Counts only.
-- These joins are descriptive, not proof that a non-sentinel owner is trusted.
SELECT
  'memory_references' AS relation_name,
  COUNT(*)::bigint AS total_rows,
  COUNT(*) FILTER (
    WHERE source_mem.id IS NULL OR target_mem.id IS NULL
  )::bigint AS dangling_endpoint_rows,
  COUNT(*) FILTER (
    WHERE source_mem.id IS NOT NULL AND target_mem.id IS NOT NULL
      AND source_mem.tenant_id IS DISTINCT FROM target_mem.tenant_id
  )::bigint AS differing_tenant_value_rows
FROM public.memory_references mr
LEFT JOIN public.shared_memory source_mem ON source_mem.id = mr.source_memory_id
LEFT JOIN public.shared_memory target_mem ON target_mem.id = mr.referenced_memory_id
UNION ALL
SELECT
  'memory_conflicts',
  COUNT(*)::bigint,
  COUNT(*) FILTER (
    WHERE a.id IS NULL OR b.id IS NULL
  )::bigint,
  COUNT(*) FILTER (
    WHERE a.id IS NOT NULL AND b.id IS NOT NULL
      AND a.tenant_id IS DISTINCT FROM b.tenant_id
  )::bigint
FROM public.memory_conflicts mc
LEFT JOIN public.shared_memory a ON a.id = mc.memory_a_id
LEFT JOIN public.shared_memory b ON b.id = mc.memory_b_id;

-- 8) Migration/version ledger candidates. Metadata only; inspect exact
-- candidates manually rather than assuming any one table is authoritative.
SELECT table_schema, table_name
FROM information_schema.tables
WHERE table_type = 'BASE TABLE'
  AND table_schema NOT IN ('pg_catalog', 'information_schema')
  AND (
    table_name ILIKE '%migration%'
    OR table_name ILIKE '%migrate%'
    OR table_name ILIKE '%drizzle%'
    OR table_name ILIKE '%schema_version%'
  )
ORDER BY table_schema, table_name;

-- 9) Current DB role flags relevant to RLS review.
SELECT
  rolname,
  rolsuper,
  rolbypassrls,
  rolcreaterole,
  rolcreatedb
FROM pg_roles
WHERE rolname = current_user;


-- 10) Historical agent-run tenant metadata: counts only, no JSON payloads.
-- Treat this as corroborating evidence only; it is not a trusted ownership source.
SELECT
  COUNT(*)::bigint AS total_agent_runs,
  COUNT(*) FILTER (WHERE input ? 'tenant_id')::bigint AS input_with_tenant_id,
  COUNT(*) FILTER (WHERE output ? 'tenant_id')::bigint AS output_with_tenant_id,
  COUNT(DISTINCT input->>'tenant_id')::bigint AS distinct_input_tenant_values,
  COUNT(DISTINCT output->>'tenant_id')::bigint AS distinct_output_tenant_values,
  COUNT(*) FILTER (
    WHERE input->>'tenant_id' IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id::text = input->>'tenant_id')
  )::bigint AS input_rows_matching_legacy_tenants,
  COUNT(*) FILTER (
    WHERE output->>'tenant_id' IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.tenants t WHERE t.id::text = output->>'tenant_id')
  )::bigint AS output_rows_matching_legacy_tenants
FROM public.agent_runs;

-- 11) Test whether legacy memory tenant/brand identifiers have a match in
-- the currently inspected identity candidates. Return counts only.
SELECT
  COUNT(*)::bigint AS memory_rows,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id::text = m.tenant_id
       OR LOWER(t.name) = LOWER(m.tenant_id)
       OR LOWER(COALESCE(t.business_name, '')) = LOWER(m.tenant_id)
  ))::bigint AS tenant_matches_legacy_tenants,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM public.auth_users u
    WHERE u.id::text = m.tenant_id OR u.tenant_id::text = m.tenant_id
  ))::bigint AS tenant_matches_auth_users,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM public.auth_tenants t WHERE t.id::text = m.tenant_id
  ))::bigint AS tenant_matches_auth_tenants,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM public.ait_brands b
    WHERE b.brand_id = m.brand_id OR LOWER(b.name) = LOWER(m.brand_id)
  ))::bigint AS brand_matches_ait_brands,
  COUNT(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM public.brands b
    WHERE b.brand_id::text = m.brand_id OR LOWER(b.name) = LOWER(m.brand_id)
       OR LOWER(COALESCE(b.domain, '')) = LOWER(m.brand_id)
  ))::bigint AS brand_matches_uuid_brands
FROM public.memory m;

-- 12) Shared-memory provenance shape only. No title/content/tags are returned.
SELECT
  agent_name,
  memory_type,
  COUNT(*)::bigint AS row_count,
  COUNT(*) FILTER (
    WHERE related_graph_nodes IS NOT NULL AND cardinality(related_graph_nodes) > 0
  )::bigint AS rows_with_graph_references,
  COUNT(*) FILTER (
    WHERE tags IS NOT NULL AND cardinality(tags) > 0
  )::bigint AS rows_with_tags,
  MIN(created_at) AS first_created_at,
  MAX(created_at) AS last_created_at
FROM public.shared_memory
GROUP BY agent_name, memory_type
ORDER BY agent_name, memory_type;

ROLLBACK;
