-- Review fixture. Bind one known UUID in a fresh read-only transaction on the primary.
-- This check cannot exclude a concurrent attempt or grant permission to send.
select case
  when $1::uuid is null or pg_catalog.pg_is_in_recovery()
    or pg_catalog.current_setting('transaction_read_only') <> 'on'
    or pg_catalog.current_setting('transaction_isolation') <> 'read committed'
    then 'hold_context'
  when pg_catalog.row_security_active('public.website_enquiry_receipts'::pg_catalog.regclass)
    or pg_catalog.row_security_active('public.audit_log'::pg_catalog.regclass)
    then 'hold_visibility'
  when exists (select 1 from public.website_enquiry_receipts where submission_id = $1::uuid)
    or exists (select 1 from public.audit_log where correlation_id = $1::uuid)
    then 'hold_prior_evidence'
  -- Match the single bigint transaction lock in source/website-enquiries.sql.
  -- Observe only. Do not acquire the lock or wait for the writer.
  when exists (
    select 1 from pg_catalog.pg_locks l
    cross join (select pg_catalog.hashtextextended('feh-airo-website:' || $1::uuid::text, 0) as key) k
    where l.locktype = 'advisory' and l.objsubid = 1
      and l.database = (select oid from pg_catalog.pg_database where datname = pg_catalog.current_database())
      and l.classid = ((k.key >> 32) & 4294967295)::oid
      and l.objid = (k.key & 4294967295)::oid
  ) then 'hold_in_flight'
  else 'no_receipt_or_audit_in_snapshot'
end as reference_check;
