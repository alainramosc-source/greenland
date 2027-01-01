create function public.lab_order_receipts(p_order uuid,p_after uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform accounting.authorize();
 return (with grouped as (
 select d.request_id, t.uuid, d.invoice->>'series' series,d.folio,d.gross total,sum(a.gross) applied
 from accounting.billing_source_allocations a join accounting.test_dispatch d using(company,request_id)
 join accounting.test_receipt t using(company,request_id) join accounting.billing_requests r using(company,request_id)
 where a.company=accounting.company_id() and r.actor=auth.uid() and a.source_type='order' and a.source_id::text=p_order::text
 group by d.request_id,t.uuid,d.invoice->>'series',d.folio,d.gross
 ), page as (select * from grouped where p_after is null or request_id>p_after order by request_id limit 11),
 shown as (select * from page order by request_id limit 10)
 select jsonb_build_object('total_count',(select count(*) from grouped),'items',coalesce(jsonb_agg(to_jsonb(shown) order by request_id),'[]'),
 'next_cursor',case when (select count(*) from page)>10 then (select request_id from shown order by request_id desc limit 1) end) from shown);
end$$;
revoke all on function public.lab_order_receipts(uuid,uuid) from public,anon;
grant execute on function public.lab_order_receipts(uuid,uuid) to authenticated;
notify pgrst,'reload schema';