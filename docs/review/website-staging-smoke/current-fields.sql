-- $1 is the original synthetic UUID string, $2 its independently retained
-- PostgreSQL SHA-256 of UTF-8 jsonb::text. Return one status, no field values.
with candidate as (
  select l.company_name,l.contact_name,l.email,l.telephone,l.supplier,l.lead_source,
    l.consent_given,l.utm_source,l.utm_medium,l.utm_campaign,l.utm_content,l.utm_term,
    r.submission_id,r.payload_sha256,
    case when pg_input_is_valid(l.notes,'jsonb') then l.notes::jsonb end as j
  from public.website_enquiry_receipts r join public.leads l on l.id=r.lead_id
  where r.submission_id=case when pg_input_is_valid($1::text,'uuid') then $1::uuid end
), reconstructed as (
  select c.*,
    jsonb_build_object(
      'submissionId',$1::text,'submittedAt',j->'submittedAt',
      'businessName',company_name,'contactName',contact_name,'email',email,
      'phone',telephone,'currentSupplier',supplier,'meterNumbers',j->'meterNumbers',
      'message',j->'message','sourcePage',j->'sourcePage','smsConsent',j->'smsConsentAnswer',
      'attribution',jsonb_build_object('utmSource',utm_source,'utmMedium',utm_medium,
        'utmCampaign',utm_campaign,'utmContent',utm_content,'utmTerm',utm_term,
        'gclid',j->'gclid','fbclid',j->'fbclid'))
    || case when j ? 'businessAnswers' then jsonb_build_object('businessAnswers',j->'businessAnswers')
            else '{}'::jsonb end as payload
  from candidate c
)
select case
  when ($1::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and $2::text ~ '^[0-9a-f]{64}$') is not true then 'incomplete_evidence'
  else coalesce((select case
    when payload_sha256 is distinct from $2 then 'original_payload_differs'
    when lead_source is distinct from 'Website' or consent_given is distinct from false
      or jsonb_typeof(j) is distinct from 'object'
      or j->'websiteSubmissionId' is distinct from to_jsonb(submission_id::text)
      or not (j ?& array['submittedAt','meterNumbers','message','sourcePage','smsConsentAnswer','gclid','fbclid'])
      then 'current_record_unconfirmed'
    when encode(sha256(convert_to(payload::text,'UTF8')),'hex') <> $2 then 'current_fields_differ'
    else 'original_and_current_payload_fields_match' end from reconstructed),
    'receipt_or_lead_unconfirmed')
end as status;
