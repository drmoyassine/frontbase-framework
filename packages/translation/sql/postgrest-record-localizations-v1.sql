-- Install after postgrest-v1.sql and the additive translation batch migrations.
BEGIN;
CREATE TABLE IF NOT EXISTS translations.record_localizations_v1 (
    tenant_id text NOT NULL,
    project_id text NOT NULL,
    connection_id text NOT NULL,
    collection text NOT NULL,
    record_hash bytea NOT NULL,
    locale text NOT NULL,
    record_key jsonb NOT NULL,
    fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
    PRIMARY KEY (tenant_id, project_id, connection_id, collection, record_hash, locale)
);
ALTER TABLE translations.record_localizations_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON translations.record_localizations_v1 FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON translations.record_localizations_v1 TO service_role;
CREATE TABLE IF NOT EXISTS translations.record_localization_ready_v1 (
    tenant_id text NOT NULL, project_id text NOT NULL,
    PRIMARY KEY (tenant_id,project_id)
);
ALTER TABLE translations.record_localization_ready_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON translations.record_localization_ready_v1 FROM PUBLIC;
-- An installation administrator records readiness only after backfill reconciliation.
GRANT SELECT ON translations.record_localization_ready_v1 TO service_role;

-- Parse old or malformed date overrides without breaking requests on PostgreSQL 15.
CREATE OR REPLACE FUNCTION translations.record_localization_date_v1(p_value text)
RETURNS date LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
    IF p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN NULL; END IF;
    RETURN p_value::date;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION translations.record_localization_date_v1(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION translations.record_localization_date_v1(text) TO service_role;

-- Run inside the approval transaction. Compatibility clients and old batch writers
-- update the same heads table, so none require a second projection write.
CREATE OR REPLACE FUNCTION translations.project_record_head_v1(
    p_tenant text, p_project text, p_unit text, p_locale text, p_revision text, p_remove boolean
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
    resource jsonb;
    key_parts jsonb;
    key_hash bytea;
    field_name text;
    connection_name text;
    collection_name text;
    approval jsonb;
    approval_sequence bigint;
    projected jsonb;
BEGIN
    SELECT source #> '{unit,resource}' INTO resource FROM translations.units
    WHERE tenant_id=p_tenant AND project_id=p_project AND unit_id=p_unit;
    IF resource->>'kind' IS DISTINCT FROM 'record' OR jsonb_array_length(resource->'propertyPath') <> 1 THEN
        RETURN;
    END IF;
    field_name := resource #>> '{propertyPath,0}';
    connection_name := resource->>'connectionId';
    collection_name := resource->>'collection';
    IF field_name !~ '^[A-Za-z_][A-Za-z0-9_]{0,127}$' OR field_name IN ('__proto__','constructor','prototype') THEN
        RETURN;
    END IF;
    SELECT jsonb_agg(part ORDER BY (part->>'column') COLLATE "C") INTO key_parts
    FROM jsonb_array_elements(resource->'key') AS input(part);
    IF key_parts IS NULL THEN RAISE EXCEPTION 'record_localization_invalid_key'; END IF;
    key_hash := sha256(convert_to(key_parts::text, 'UTF8'));

    IF p_remove THEN
        UPDATE translations.record_localizations_v1
        SET fields = jsonb_set(fields,ARRAY[field_name],(fields->field_name)||'{"withdrawn":true}'::jsonb)
        WHERE tenant_id=p_tenant AND project_id=p_project AND connection_id=connection_name
          AND collection=collection_name AND record_hash=key_hash AND locale=p_locale AND record_key=key_parts
          AND fields->field_name->>'unitId'=p_unit AND fields->field_name->>'revisionId'=p_revision;
        RETURN;
    END IF;

    SELECT revision,seq INTO STRICT approval,approval_sequence FROM translations.revisions
    WHERE tenant_id=p_tenant AND project_id=p_project AND unit_id=p_unit AND locale=p_locale AND revision_id=p_revision;
    projected := jsonb_build_object(field_name,jsonb_build_object(
        'contextFingerprint',approval->'contextFingerprint','scope',approval->'scope','locale',approval->'locale',
        'value',coalesce(approval->'value',approval->'text'),
        'sourceFingerprint',approval->'sourceFingerprint','sourceVersion',approval->'sourceVersion',
        'unitId',p_unit,'revisionId',p_revision,'sequence',approval_sequence));
    INSERT INTO translations.record_localizations_v1 AS current_record
        (tenant_id, project_id, connection_id, collection, record_hash, locale, record_key, fields)
    VALUES (p_tenant,p_project,connection_name,collection_name,key_hash,p_locale,key_parts,projected)
    ON CONFLICT (tenant_id,project_id,connection_id,collection,record_hash,locale)
    DO UPDATE SET fields=current_record.fields || excluded.fields
    WHERE current_record.record_key=excluded.record_key;
    IF NOT FOUND THEN RAISE EXCEPTION 'record_localization_key_collision'; END IF;
END $$;

CREATE OR REPLACE FUNCTION translations.record_localization_head_trigger_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM translations.project_record_head_v1(OLD.tenant_id,OLD.project_id,OLD.unit_id,OLD.locale,OLD.revision_id,true);
    ELSE
        PERFORM translations.project_record_head_v1(NEW.tenant_id,NEW.project_id,NEW.unit_id,NEW.locale,NEW.revision_id,false);
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS record_localization_head_v1 ON translations.heads;
CREATE TRIGGER record_localization_head_v1 AFTER INSERT OR UPDATE OF revision_id OR DELETE ON translations.heads
FOR EACH ROW EXECUTE FUNCTION translations.record_localization_head_trigger_v1();

-- Install the writer trigger before running this resumable administrative backfill.
-- It reads current heads under the same lock as the v1 approval writers.
CREATE OR REPLACE FUNCTION translations.backfill_record_localizations_v1(
    p_scope jsonb, p_after_unit text DEFAULT '', p_after_locale text DEFAULT '', p_limit integer DEFAULT 200
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog SET lock_timeout='5s' AS $$
DECLARE
    v_tenant text := p_scope->>'tenantId';
    v_project text := p_scope->>'projectId';
    head record;
    last_unit text := p_after_unit;
    last_locale text := p_after_locale;
    processed integer := 0;
BEGIN
    IF v_tenant IS NULL OR length(v_tenant) NOT BETWEEN 1 AND 200
        OR v_project IS NULL OR length(v_project) NOT BETWEEN 1 AND 200
        OR p_scope <> jsonb_build_object('tenantId',v_tenant,'projectId',v_project)
        OR p_after_unit IS NULL OR p_after_locale IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 500 THEN
        RAISE EXCEPTION 'invalid_record_localization_backfill';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('fb-i18n-http-v1:'||p_scope::text,0));
    FOR head IN SELECT h.unit_id,h.locale,h.revision_id FROM translations.heads h
        WHERE h.tenant_id=v_tenant AND h.project_id=v_project AND (h.unit_id,h.locale)>(p_after_unit,p_after_locale)
        ORDER BY h.unit_id,h.locale LIMIT p_limit FOR UPDATE OF h
    LOOP
        PERFORM translations.project_record_head_v1(v_tenant,v_project,head.unit_id,head.locale,head.revision_id,false);
        last_unit := head.unit_id;
        last_locale := head.locale;
        processed := processed+1;
    END LOOP;
    RETURN jsonb_build_object('processed',processed,'next',CASE WHEN processed=p_limit
        THEN jsonb_build_object('unitId',last_unit,'locale',last_locale) ELSE NULL END);
END $$;

REVOKE ALL ON FUNCTION translations.project_record_head_v1(text,text,text,text,text,boolean)
    FROM PUBLIC;
REVOKE ALL ON FUNCTION translations.record_localization_head_trigger_v1()
    FROM PUBLIC;
REVOKE ALL ON FUNCTION translations.backfill_record_localizations_v1(jsonb,text,text,integer)
    FROM PUBLIC;
GRANT EXECUTE ON FUNCTION translations.project_record_head_v1(text,text,text,text,text,boolean),
    translations.record_localization_head_trigger_v1(),
    translations.backfill_record_localizations_v1(jsonb,text,text,integer) TO service_role;
DO $$ DECLARE role_name text; BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
        EXECUTE format('REVOKE ALL ON translations.record_localizations_v1, translations.record_localization_ready_v1 FROM %I',role_name);
        EXECUTE format('REVOKE ALL ON FUNCTION translations.project_record_head_v1(text,text,text,text,text,boolean), translations.record_localization_head_trigger_v1(), translations.backfill_record_localizations_v1(jsonb,text,text,integer), translations.record_localization_date_v1(text) FROM %I',role_name);
    END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
