-- Preview only. Separate evidence from PAC receipts and inventory.
do $$begin if accounting.company_id() is distinct from 'LAB' then raise exception 'Solo laboratorio';end if;end$$;
create table accounting.lab_source_events (
 company text not null, kind text not null check(kind in ('pos','order')), source_id uuid not null,
 revision integer not null, actor uuid not null, recorded_at timestamptz not null default now(),
 source_version text not null, details jsonb not null, primary key(company,kind,source_id,revision)
);
alter table accounting.lab_source_events enable row level security;
revoke all on accounting.lab_source_events from public,anon,authenticated;
create unique index lab_external_uuid on accounting.lab_source_events(company,(details->>'external_uuid'))
 where kind='pos' and details->>'status'='external_invoiced' and details->>'external_uuid'<>'';
create unique index lab_external_folio on accounting.lab_source_events(company,(details->>'external_folio'))
 where kind='pos' and details->>'status'='external_invoiced';
alter view accounting.billing_queue rename to lab_base_queue;
create view accounting.billing_queue with (security_invoker=true) as
select q.company,q.source_type,q.source_id,q.order_folio,q.created_at,q.day,q.commercial_customer_id,q.commercial_name,
q.operational_status,q.payment_status,q.payment_method,
case when e.kind='pos' and q.billing_status<>'canceled' then
 case when e.source_version=q.version and q.billing_status='pending' then e.details->>'status' else 'review' end
 else q.billing_status end billing_status,q.gross,q.currency,q.version,
case when e.kind='pos' then 0 else q.pending_units end pending_units,
case when e.kind='pos' then 0 else q.pending_total end pending_total,
case when e.kind='pos' then (select jsonb_agg(i||'{"pending_qty":0}'::jsonb order by n) from jsonb_array_elements(q.items) with ordinality a(i,n)) else q.items end items,
case when e.kind='pos' then e.details||jsonb_build_object('revision',e.revision,'persisted',true) end external_match,
case when e.kind='order' then e.details||jsonb_build_object('revision',e.revision) end invoice_request,
case when q.source_type='pos' then q.items->0->>'warehouse_id' end pos_warehouse
from accounting.lab_base_queue q left join lateral (
 select * from accounting.lab_source_events l where l.company=q.company and l.kind=q.source_type and l.source_id=q.source_id order by revision desc limit 1
) e on true;
revoke all on accounting.billing_queue from public,anon,authenticated;

create function public.lab_source_record(p_kind text,p_id uuid,p_revision integer,p_version text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare firm text:=accounting.company_id(); q record; last_event accounting.lab_source_events; body jsonb;
 f text:=upper(btrim(coalesce(p_data->>'external_folio',''))); u text:=upper(btrim(coalesce(p_data->>'external_uuid','')));
 dt text:=coalesce(p_data->>'external_date',''); amt text:=coalesce(p_data->>'external_amount',''); valid boolean; st text;
begin
 perform accounting.authorize(true);
 if firm is distinct from 'LAB' or p_id is null or p_revision is null or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>3000 then raise exception 'Datos incompletos';end if;
 if p_kind='pos' then perform id from public.counter_sales where id=p_id for update;
 elsif p_kind='order' then perform id from public.orders where id=p_id for update;
 else raise exception 'Origen incorrecto';end if;
 select * into q from accounting.lab_base_queue where company=firm and source_type=p_kind and source_id=p_id;
 if not found or q.version is distinct from p_version or q.billing_status='canceled' then raise exception 'Origen cambiado. Actualiza la bandeja';end if;
 select * into last_event from accounting.lab_source_events where company=firm and kind=p_kind and source_id=p_id order by revision desc limit 1;
 if p_kind='pos' then
  if q.billing_status<>'pending' then raise exception 'Se requiere un ticket pendiente sin reservas';end if;
  begin
   valid:=f<>'' and length(f)<=80 and (u='' or u ~ '^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$')
    and dt ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and dt::date between q.day and (now() at time zone 'America/Monterrey')::date
    and amt ~ '^[0-9]{1,12}([.][0-9]{1,2})?$' and amt::numeric=q.gross and q.gross>0;
  exception when data_exception then valid:=false;end;
  if valid and (public.accounting_access()->>'approve')::boolean is not true then raise exception 'Requiere aprobación';end if;
  if valid and u<>'' and exists(select from accounting.test_receipt where company=firm and upper(uuid::text)=u) then raise exception 'El UUID ya está en el portal';end if;
  st:=case when valid then 'external_invoiced' else 'review' end;
  body:=jsonb_build_object('status',st,'external_folio',f,'external_uuid',u,'external_date',dt,'external_amount',amt,'notes',btrim(coalesce(p_data->>'notes','')));
 else
  st:=coalesce(p_data->>'status','');
  if st not in ('not_classified','individual_requested','no_individual_request','clarification_pending') then raise exception 'Solicitud inválida';end if;
  body:=jsonb_build_object('status',st,'reason',btrim(coalesce(p_data->>'reason','')),'owner',btrim(coalesce(p_data->>'owner','')));
 end if;
 if last_event.details=body and last_event.actor=auth.uid() and last_event.source_version=q.version then
  return body||jsonb_build_object('revision',last_event.revision,'persisted',true);end if;
 if coalesce(last_event.revision,0)<>p_revision or last_event.details->>'status'='external_invoiced' then raise exception 'Registro cerrado o modificado. Actualiza la bandeja';end if;
 insert into accounting.lab_source_events(company,kind,source_id,revision,actor,source_version,details) values(firm,p_kind,p_id,p_revision+1,auth.uid(),q.version,body);
 return body||jsonb_build_object('revision',p_revision+1,'persisted',true);
exception when unique_violation then raise exception 'El folio o UUID ya se cotejó con otro ticket';
end$$;
revoke all on function public.lab_source_record(text,uuid,integer,text,jsonb) from public,anon;
grant execute on function public.lab_source_record(text,uuid,integer,text,jsonb) to authenticated;
notify pgrst,'reload schema';
