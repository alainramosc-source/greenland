-- Read-only documentary inquiry. No writes to inventory, accounting balances or billing.
create table accounting.customs_inquiry_evidence (
 company text not null references accounting.organization(company),
 line_id uuid not null,
 reception_id uuid not null,
 sku text not null,
 operation_number text not null,
 raw_numbers text not null,
 number text not null check (number ~ '^[0-9]{15}$'),
 qty bigint not null check (qty>0),
 invoice text not null check (btrim(invoice)<>''),
 containers text not null check (btrim(containers)<>''),
 reference text not null check (btrim(reference)<>''),
 created_at timestamptz not null default clock_timestamp(),
 primary key(company,line_id,number)
);
alter table accounting.customs_inquiry_evidence enable row level security;
revoke all on accounting.customs_inquiry_evidence from public,anon,authenticated,service_role;
create trigger immutable before update or delete on accounting.customs_inquiry_evidence
 for each row execute function accounting.reject_history_edit();

create function public.customs_inquiry_page(p_day date default null,p_after uuid default null,p_company text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare firm text:=accounting.company_id(); result jsonb;
begin
 perform accounting.authorize(true);
 if firm is null or (p_company is not null and p_company<>firm) then raise exception 'Empresa inv?lida';end if;
 with src as materialized (
  select i.id,r.id reception_id,r.reception_date,r.operation_number,r.pedimento_number,
    p.sku,i.quantity qty,r.charge_amount,
    case when e.valid and e.total=i.quantity then e.parts end as split
  from public.container_reception_items i join public.container_receptions r on r.id=i.reception_id
  left join public.products p on p.id=i.product_id
  left join lateral (
   select sum(d.qty) total,bool_and(d.reception_id=r.id and d.sku=p.sku and d.operation_number=r.operation_number
     and d.raw_numbers=r.pedimento_number and d.number=any(string_to_array(replace(d.raw_numbers,' ',''),'/'))) valid,
     jsonb_agg(jsonb_build_object('number',d.number,'qty',d.qty,'evidence',
       jsonb_build_object('invoice',d.invoice,'reference',d.reference,'containers',d.containers)) order by d.number) parts
   from accounting.customs_inquiry_evidence d where d.company=firm and d.line_id=i.id
  ) e on true
  where r.status='completed' and coalesce(r.charge_amount,0)>=0
   and (p_day is null or r.reception_date<=p_day or r.reception_date is null)
 ), page as (select * from src where p_after is null or id>p_after order by id limit 500)
 select jsonb_build_object('total',count(*),'received',coalesce(sum(qty),0),
 'snapshot',md5(coalesce(string_agg(md5(to_jsonb(src)::text),'' order by id),'')),
 'items',coalesce((select jsonb_agg(page order by id) from page),'[]')) into result from src;
 return result;
end $$;
revoke all on function public.customs_inquiry_page(date,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.customs_inquiry_page(date,uuid,text) to authenticated;
notify pgrst,'reload schema';
