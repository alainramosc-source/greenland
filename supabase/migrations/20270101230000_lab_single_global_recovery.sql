create table accounting.lab_global_recovery(
 company text not null, request_id uuid not null, claimed_at timestamptz, primary key(company,request_id)
);
revoke all on accounting.lab_global_recovery from public,anon,authenticated;
create function public.lab_claim_global_recovery(p_actor uuid,p_request uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare firm text:=accounting.company_id();
begin
 perform 1 from accounting.billing_requests r join accounting.test_dispatch d using(company,request_id)
 where r.company=firm and r.actor=p_actor and r.request_id=p_request and r.channel='global' and r.state='uncertain'
 and d.invoice#>>'{global,periodicity}'='04' and d.invoice->>'idempotency_key'='test-'||p_request::text
 and d.invoice->>'external_id'='test-'||p_request::text
 and not exists(select from accounting.test_receipt t where t.company=firm and t.request_id=p_request)
 for update of r;
 if not found then return false;end if;
 update accounting.lab_global_recovery set claimed_at=clock_timestamp()
 where company=firm and request_id=p_request and claimed_at is null;
 return found;
end$$;
revoke all on function public.lab_claim_global_recovery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lab_claim_global_recovery(uuid,uuid) to service_role;
notify pgrst,'reload schema';