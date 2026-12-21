-- Install after inquiry-crm.sql in the Studygram CRM. The Frontbase workflow
-- sends the recorded event, with uploads still in the private docs bucket.
create sequence frontbase_inquiry_private.form_document_id as bigint
    increment by -1 minvalue -9007199254740991 maxvalue -1 start with -1;
grant usage on sequence frontbase_inquiry_private.form_document_id to service_role;

alter table frontbase_inquiry_private.receipts add column application_id integer;

create function public.frontbase_record_form_submission(submission jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $body$
declare
    receipt uuid := (submission->>'submissionId')::uuid;
    kind text := submission->>'type';
    fields jsonb := submission->'fields';
    source jsonb := submission->'source';
    address text := lower(trim(fields->>'email'));
    person public.contacts%rowtype;
    app_id integer;
    note_id integer;
    task_id integer;
    program integer;
    institution integer;
    intake_month text;
    intake_number integer;
    intake_year integer;
    booking jsonb := submission->'appointment';
    attachments jsonb := coalesce(nullif(submission->'documents','null'::jsonb),'[]'::jsonb);
    item record;
    label text;
    studygram constant integer := 519;
    months constant text[] := array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    kuwait_date date := (now() at time zone 'Asia/Kuwait')::date;
begin
    if receipt is null or kind is null or kind not in ('appointment.booked','application.submitted')
       or address is null or length(address)>254 or address !~ '^[^[:space:]<>@]+@[^[:space:]<>@]+\.[^[:space:]<>@]+$'
       or nullif(trim(fields->>'first_name'),'') is null or nullif(trim(fields->>'last_name'),'') is null
       or jsonb_typeof(attachments) is distinct from 'array' then
        raise exception 'invalid form submission';
    end if;
    if kind='application.submitted' then
        if source->>'collection' is distinct from 'programs'
           or source->>'recordId' is null or source->>'recordId' !~ '^[0-9]{1,10}$'
           or source->>'parentId' is null or source->>'parentId' !~ '^[0-9]{1,10}$' then
            raise exception 'invalid application program';
        end if;
        select p.id,p.institution_id into program,institution from public.programs p
        where p.id=(source->>'recordId')::integer and p.institution_id=(source->>'parentId')::integer
          and p.status='Active';
        intake_month := initcap(left(trim(fields->>'intake'),3));
        intake_number := array_position(months,intake_month);
        if program is null or intake_number is null or jsonb_array_length(attachments)>64 then
            raise exception 'invalid application details';
        end if;
        intake_year := extract(year from kuwait_date)::integer
            + case when intake_number<extract(month from kuwait_date) then 1 else 0 end;
        label := 'Study-in-USA application';
    else
        if jsonb_typeof(booking->'start') is distinct from 'number'
           or jsonb_typeof(booking->'end') is distinct from 'number'
           or (booking->>'end')::bigint<=(booking->>'start')::bigint
           or nullif(booking->>'resource','') is null or jsonb_array_length(attachments)<>0 then
            raise exception 'invalid consultation slot';
        end if;
        label := 'Study-in-USA consultation';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(receipt::text,1));
    if exists(select 1 from frontbase_inquiry_private.receipts where submission_id=receipt) then
        return jsonb_build_object('submission_id',receipt,'created',false);
    end if;
    perform pg_advisory_xact_lock(hashtextextended(address,2));
    begin
        select * into strict person from public.contacts where lower(email)=address for update;
    exception when no_data_found then
        insert into public.contacts(contact_type,email,first_name,last_name,phone,preferred_channel,lead_source,lead_subsource,owner_org_id)
        values('Lead',address,fields->>'first_name',fields->>'last_name',nullif(fields->>'phone',''),
            nullif(fields->>'contact_method',''),'Inquiry','study-in-usa.com',studygram)
        returning * into person;
    end;
    if (person.org_id is not distinct from studygram or person.owner_org_id is not distinct from studygram
        or (person.contact_type='Lead' and person.owner_org_id is null and person.org_id is null and person.lead_subsource='study-in-usa.com')) is not true then
        raise exception 'contact requires reconciliation';
    end if;

    if kind='application.submitted' then
        insert into public.applications(applicant_contact_id,program_id,institution_id,intake,selected_year,stage)
        values(person.id,program,institution,intake_month,intake_year,'Pre-Submission') returning id into app_id;
    end if;
    insert into public.communications(applicant_id,application_id,org_id,communication_type,status,message_content,date_timestamp,metadata)
    values(person.id,app_id,studygram,'Internal Communication','received',label,now() at time zone 'UTC',
        jsonb_build_object('origin','frontbase_form','type',kind,'submission_id',receipt,'source',source,
            'submitted',fields,'appointment',booking))
    returning id into note_id;
    for item in select value,ordinality from jsonb_array_elements(attachments) with ordinality loop
        insert into public.documents(id,applicant_id,communication_id,org_id,document_type,document_name,document_description,document_url)
        values(nextval('frontbase_inquiry_private.form_document_id'),person.id,note_id,studygram,
            left(item.value#>>'{details,document_type}',120),
            coalesce(nullif(left(item.value#>>'{details,document_type}',120),''),'Application document'),
            coalesce(left(item.value#>>'{details,notes}',500),''),
            'https://study-in-usa-frontbase.frontbase.workers.dev/api/project/applications/' ||
                receipt::text || '/documents/' || (item.ordinality-1)::text || '/');
    end loop;
    insert into public.activities(name,type,description,related_contact_id,related_app_id,origin)
    values('Follow up on '||label,'Lead Inquiry',label||' '||receipt::text,person.id,app_id::text,'frontbase_form')
    returning id into task_id;
    insert into frontbase_inquiry_private.receipts(submission_id,contact_id,communication_id,activity_id,application_id)
    values(receipt,person.id,note_id,task_id,app_id);
    return jsonb_build_object('submission_id',receipt,'created',true);
end;
$body$;
revoke all on function public.frontbase_record_form_submission(jsonb) from public, anon, authenticated;
grant execute on function public.frontbase_record_form_submission(jsonb) to service_role;
