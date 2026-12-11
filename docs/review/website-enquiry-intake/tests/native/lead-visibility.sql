-- Post-commit observer check on the isolated primary. Both parameters are text.
-- $1 = original synthetic UUID, $2 = independently confirmed decimal receipt lead ID.
-- An empty result under row security cannot establish absence.
select case
  when current_setting('transaction_read_only') <> 'on'
    or current_setting('transaction_isolation') <> 'read committed'
    or pg_is_in_recovery()
    or row_security_active('public.leads'::regclass) is not true then 'hold_context'
  when ($1::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and $2::text ~ '^[1-9][0-9]{0,18}$'
    and pg_input_is_valid($2::text,'bigint')) is not true then 'hold_reference'
  when exists (
    select 1 from public.leads l
    -- Validate text before casting so the planner cannot fold an invalid constant cast.
    where l.id = (case when pg_input_is_valid($2::text,'bigint') then $2::text end)::bigint
      and l.lead_source = 'Website'
      and case when pg_input_is_valid(l.notes,'jsonb')
        then l.notes::jsonb->>'websiteSubmissionId' = $1::text else false end
  ) then 'reference_visible'
  else 'visibility_unconfirmed'
end as lead_visibility;
