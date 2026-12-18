-- Additive upgrade for translation review. Safe before upgrading Frontbase.
-- No table changes, data writes, or changes to the existing mutation RPC or its grants.
BEGIN;
CREATE OR REPLACE FUNCTION translations.translation_read_batch(p_operation text,p_scope jsonb,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE
  v_t text:=p_scope->>'tenantId'; v_p text:=p_scope->>'projectId'; v_l text:=p_input->>'locale';
  v_allowed text[]; v_result jsonb;
BEGIN
  IF jsonb_typeof(p_scope) IS DISTINCT FROM 'object' OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_scope->'tenantId') IS DISTINCT FROM 'string' OR jsonb_typeof(p_scope->'projectId') IS DISTINCT FROM 'string'
     OR v_t IS NULL OR v_p IS NULL OR length(v_t) NOT BETWEEN 1 AND 200 OR length(v_p) NOT BETWEEN 1 AND 200
     OR (p_scope - ARRAY['tenantId','projectId']) <> '{}'::jsonb OR octet_length(p_input::text)>524288 THEN
    RAISE EXCEPTION 'invalid_translation_request' USING ERRCODE='22023';
  END IF;
  v_allowed:=CASE p_operation WHEN 'read-many' THEN ARRAY['unitIds','locale'] WHEN 'read-current-many' THEN ARRAY['unitIds','locale'] WHEN 'read-revisions' THEN ARRAY['keys','locale'] END;
  IF v_allowed IS NULL OR (p_input-v_allowed)<>'{}'::jsonb OR NOT (p_input ?& v_allowed) THEN
    RAISE EXCEPTION 'invalid_translation_operation' USING ERRCODE='22023';
  END IF;
    IF NOT EXISTS(SELECT 1 FROM translations.protocol WHERE id=1 AND version=1) THEN RAISE EXCEPTION 'unsupported_translation_protocol'; END IF;
    IF NOT (jsonb_typeof(p_input->'locale')='string' AND length(v_l) BETWEEN 1 AND 64
         OR p_operation='read-many' AND p_input->'locale'='null'::jsonb) THEN RAISE EXCEPTION 'invalid_translation_locale'; END IF;
    IF p_operation IN ('read-many','read-current-many') THEN
      IF jsonb_typeof(p_input->'unitIds') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'unitIds') NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid_translation_batch'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'unitIds') x WHERE jsonb_typeof(x)<>'string' OR (x#>>'{}') !~ '^[a-f0-9]{64}$') THEN RAISE EXCEPTION 'invalid_translation_key'; END IF;
      IF p_operation='read-current-many' THEN
        IF to_regclass('translations.record_localizations_v1') IS NOT NULL THEN
        -- One set of record keys per visible page. Keep the approved head as the
        -- authority for scope, withdrawal and freshness, even during a backfill.
        WITH requested AS MATERIALIZED (
          SELECT k.id,u.version,u.source,h.revision_id,
            u.source#>>'{unit,resource,connectionId}' AS conn,
            u.source#>>'{unit,resource,collection}' AS coll,
            u.source#>>'{unit,resource,propertyPath,0}' AS field,
            CASE WHEN u.source#>>'{unit,resource,kind}'='record' THEN
              (SELECT jsonb_agg(part ORDER BY (part->>'column') COLLATE "C")
               FROM jsonb_array_elements(u.source#>'{unit,resource,key}') part) END AS parts
          FROM jsonb_array_elements_text(p_input->'unitIds') k(id)
          JOIN translations.units u ON u.tenant_id=v_t AND u.project_id=v_p AND u.unit_id=k.id
          JOIN translations.heads h ON h.tenant_id=v_t AND h.project_id=v_p AND h.unit_id=k.id AND h.locale=v_l
        ), records AS MATERIALIZED (
          SELECT d.conn,d.coll,d.parts,l.fields FROM
            (SELECT DISTINCT conn,coll,parts FROM requested WHERE parts IS NOT NULL) d
          JOIN translations.record_localizations_v1 l ON l.tenant_id=v_t AND l.project_id=v_p
            AND l.connection_id=d.conn AND l.collection=d.coll AND l.locale=v_l
            AND l.record_hash=sha256(convert_to(d.parts::text,'UTF8')) AND l.record_key=d.parts
        -- A projected record can contain long values. Extract its requested slot
        -- once. Otherwise PostgreSQL can inline the checks into every output key.
        ), slots AS MATERIALIZED (
          SELECT q.id,q.version,q.source,q.revision_id,l.fields->q.field AS slot
          FROM requested q LEFT JOIN records l USING(conn,coll,parts)
        ), resolved AS MATERIALIZED (
          SELECT id,version,source,revision_id,CASE WHEN slot->>'unitId'=id
              AND slot->>'revisionId'=revision_id AND NOT (slot ? 'withdrawn')
              AND jsonb_typeof(slot->'value')='string' AND slot ? 'contextFingerprint'
              AND slot->'scope'=p_scope AND slot->>'locale'=v_l
            THEN slot END AS f
          FROM slots
        ), approved AS MATERIALIZED (
          -- Keep the sparse RPC contract without copying a whole field into
          -- a synthetic revision or accepting a fallback revision's value key.
          SELECT a.id,a.version,a.source,coalesce(a.f,r.revision) AS revision,
            CASE WHEN a.f IS NULL THEN r.revision->'text' ELSE a.f->'value' END AS approved_text
          FROM resolved a LEFT JOIN translations.revisions r ON a.f IS NULL
            AND r.tenant_id=v_t AND r.project_id=v_p AND r.unit_id=a.id
            AND r.locale=v_l AND r.revision_id=a.revision_id
        )
        SELECT coalesce(jsonb_agg(jsonb_build_object('unitId',id,'snapshot',jsonb_build_object(
          'version',version,
          'source',jsonb_build_object('unit',jsonb_build_object('scope',source->'unit'->'scope'),
            'sourceVersion',source->'sourceVersion','fingerprint',source->'fingerprint','contextFingerprint',source->'contextFingerprint'),
          'head',jsonb_build_object('scope',revision->'scope','unitId',revision->'unitId','locale',revision->'locale',
            'sourceVersion',revision->'sourceVersion','sourceFingerprint',revision->'sourceFingerprint',
            'contextFingerprint',revision->'contextFingerprint','text',approved_text)))), '[]'::jsonb)
        INTO v_result FROM approved;
        ELSE
        SELECT coalesce(jsonb_agg(jsonb_build_object('unitId',k.id,'snapshot',jsonb_build_object(
          'version',u.version,
          'source',jsonb_build_object('unit',jsonb_build_object('scope',u.source->'unit'->'scope'),
            'sourceVersion',u.source->'sourceVersion','fingerprint',u.source->'fingerprint','contextFingerprint',u.source->'contextFingerprint'),
          'head',jsonb_build_object('scope',r.revision->'scope','unitId',r.revision->'unitId','locale',r.revision->'locale',
            'sourceVersion',r.revision->'sourceVersion','sourceFingerprint',r.revision->'sourceFingerprint',
            'contextFingerprint',r.revision->'contextFingerprint','text',r.revision->'text')))), '[]'::jsonb)
        INTO v_result FROM jsonb_array_elements_text(p_input->'unitIds') k(id)
        JOIN translations.units u ON u.tenant_id=v_t AND u.project_id=v_p AND u.unit_id=k.id
        JOIN translations.heads h ON h.tenant_id=u.tenant_id AND h.project_id=u.project_id AND h.unit_id=u.unit_id AND h.locale=v_l
        JOIN translations.revisions r ON r.tenant_id=h.tenant_id AND r.project_id=h.project_id AND r.unit_id=h.unit_id AND r.locale=h.locale AND r.revision_id=h.revision_id;
        END IF;
      ELSE
      SELECT jsonb_agg(jsonb_build_object('unitId',k.id,'snapshot',jsonb_build_object('version',coalesce(u.version,0),'source',u.source,'head',r.revision)) ORDER BY k.n)
        INTO v_result FROM jsonb_array_elements_text(p_input->'unitIds') WITH ORDINALITY k(id,n)
        LEFT JOIN translations.units u ON u.tenant_id=v_t AND u.project_id=v_p AND u.unit_id=k.id
        LEFT JOIN translations.heads h ON h.tenant_id=u.tenant_id AND h.project_id=u.project_id AND h.unit_id=u.unit_id AND h.locale=v_l
        LEFT JOIN translations.revisions r ON r.tenant_id=h.tenant_id AND r.project_id=h.project_id AND r.unit_id=h.unit_id AND r.locale=h.locale AND r.revision_id=h.revision_id;
      END IF;
    ELSE
      IF jsonb_typeof(p_input->'keys') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'keys') NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'invalid_translation_batch'; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_input->'keys') x WHERE jsonb_typeof(x)<>'object' OR x-ARRAY['unitId','revisionId']<>'{}'::jsonb OR jsonb_typeof(x->'unitId') IS DISTINCT FROM 'string' OR (x->>'unitId') !~ '^[a-f0-9]{64}$' OR jsonb_typeof(x->'revisionId') IS DISTINCT FROM 'string' OR length(x->>'revisionId') NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION 'invalid_translation_key'; END IF;
      SELECT jsonb_agg(k.item || jsonb_build_object('revision',r.revision) ORDER BY k.n) INTO v_result
        FROM jsonb_array_elements(p_input->'keys') WITH ORDINALITY k(item,n)
        LEFT JOIN translations.revisions r ON r.tenant_id=v_t AND r.project_id=v_p AND r.unit_id=k.item->>'unitId' AND r.locale=v_l AND r.revision_id=k.item->>'revisionId';
    END IF;
    RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION translations.translation_read_batch(text,jsonb,jsonb) FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION translations.translation_read_batch(text,jsonb,jsonb) FROM %I',role_name);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION translations.translation_read_batch(text,jsonb,jsonb) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
