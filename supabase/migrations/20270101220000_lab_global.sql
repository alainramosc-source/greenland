CREATE OR REPLACE FUNCTION accounting.billing_check_catalog()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare pid uuid; c jsonb; s jsonb;
begin
 if tg_table_name='billing_requests' then
  perform pg_advisory_xact_lock_shared(hashtextextended('catalog:'||new.company,0));
  select to_jsonb(x)-'actor'-'company' into c from accounting.billing_clients x
   where company=new.company and id=(new.payload->>'receiver_id')::uuid;
  select to_jsonb(x)-'actor'-'company' into s from accounting.billing_series x
   where company=new.company and id=(new.payload->>'series_id')::uuid and active and kind='I';
  if new.channel='global' then
   c:=jsonb_build_object('rfc','XAXX010101000','legal_name','PUBLICO EN GENERAL','tax_regime','616','zip_code',s->>'zip_code');
  end if;
  if c is null or s is null then raise exception 'Receptor o serie de ingreso no disponible';end if;
  new.catalog_snapshot:=jsonb_build_object('client',c,'series',s);
 else
  if new.source_type='order' then
   select product_id into pid from public.order_items where order_id=new.source_id and id=new.line_id::uuid;
  else
   select (items->(new.line_id::int-1)->>'product_id')::uuid into pid from public.counter_sales where id=new.source_id;
  end if;
  select to_jsonb(x)-'actor'-'company' into new.product_snapshot from accounting.billing_products x
   where company=new.company and id=pid and ready;
  if new.product_snapshot is null then raise exception 'Producto pendiente de configurar SAT (%)',pid;end if;
 end if;
 return new;
end$function$
;
CREATE OR REPLACE FUNCTION public.billing_test_dispatch(p_actor uuid, p_request uuid, p_options jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
declare firm text:=accounting.company_id(); r accounting.billing_requests; d accounting.test_dispatch;
 s accounting.billing_series; a accounting.billing_source_allocations; c jsonb; f jsonb; item jsonb;
 keys jsonb; lines jsonb:='[]'; total numeric:=0; ref text:='test-'||p_request::text; result jsonb;
begin
 select * into strict r from accounting.billing_requests where company=firm and request_id=p_request and actor=p_actor for update;
 select * into d from accounting.test_dispatch where company=firm and request_id=p_request;
 if found then
  if d.options is distinct from p_options then raise exception 'Condiciones distintas';end if;
  select jsonb_build_object('id',provider_id,'uuid',uuid) into result from accounting.test_receipt where company=firm and request_id=p_request;
  return jsonb_build_object('send',false,'invoice',d.invoice,'gross',d.gross,'receipt',result);
 end if;
 if r.state<>'reserved' or r.channel not in ('individual','global') or p_options is null
 or coalesce(p_options->>'payment_method','') not in ('PUE','PPD')
 or coalesce(p_options->>'payment_form','') !~ '^[0-9]{2}$'
 or ((p_options->>'payment_method'='PPD')<>(p_options->>'payment_form'='99'))
 or coalesce(p_options->>'use','') !~ '^[A-Z][0-9]{2}$' then raise exception 'Condiciones TEST inválidas';end if;
 c:=r.catalog_snapshot->'client';
 if r.channel='individual' and c->>'rfc' in ('XAXX010101000','XEXX010101000') then raise exception 'Receptor individual requerido';end if;
 select * into strict s from accounting.billing_series where company=firm and id=(r.payload->>'series_id')::uuid and active and kind='I' for update;
 if s.zip_code<>r.catalog_snapshot->'series'->>'zip_code' then raise exception 'Serie modificada';end if;
 for a in select * from accounting.billing_source_allocations where company=firm and request_id=p_request order by source_type,source_id,line_id loop
  f:=a.product_snapshot;
  select x into strict item from accounting.billing_queue q cross join lateral jsonb_array_elements(q.items) x
   where q.company=firm and q.source_type=a.source_type and q.source_id=a.source_id and q.version=a.version
   and q.billing_status='reserved' and x->>'line_id'=a.line_id;
  if r.channel='global' and (a.source_type<>'pos' or f->>'procedencia' is distinct from 'national'
   or f->>'iva_rate' is distinct from '0.16' or p_options->>'use' is distinct from 'S01'
   or p_options->>'payment_method' is distinct from 'PUE' or c->>'rfc' is distinct from 'XAXX010101000')
   then raise exception 'Global TEST incompatible';end if;
  if f->>'tax_object'<>'02' or coalesce(f->>'iva_rate','') not in ('0','0.16')
   or nullif(btrim(item->>'description'),'') is null then raise exception 'Concepto no compatible con TEST';end if;
  select jsonb_agg(distinct substr(p.number,1,2)||'  '||substr(p.number,3,2)||'  '||substr(p.number,5,4)||'  '||substr(p.number,9))
   into keys from accounting.customs_usage u join accounting.customs_pool p on p.id=u.pool_id
   where u.request_id=a.customs_hold_id and u.state='reserved' having sum(u.qty)=a.qty;
  if f->>'procedencia'='imported' and keys is null then raise exception 'Falta reserva documental';end if;
  lines:=lines||(jsonb_build_object('quantity',a.qty,'product',jsonb_build_object(
    'sku',item->>'sku','description',item->>'description','product_key',f->>'product_key','unit_key',f->>'unit_key',
    'price',a.gross/a.qty,'tax_included',true,'taxability','02','taxes',jsonb_build_array(jsonb_build_object('type','IVA','rate',(f->>'iva_rate')::numeric))))
    ||case when keys is null then '{}'::jsonb else jsonb_build_object('customs_keys',keys) end);
  total:=total+a.gross;
 end loop;
 if total<=0 then raise exception 'Sin conceptos';end if;
 result:=jsonb_build_object('type','I','currency','MXN','series',s.series,'folio_number',s.next_folio,
 'external_id',ref,'idempotency_key',ref,'payment_method',p_options->>'payment_method','payment_form',p_options->>'payment_form',
 'use',p_options->>'use','customer',jsonb_build_object('legal_name',c->>'legal_name','tax_id',c->>'rfc',
 'tax_system',c->>'tax_regime','address',jsonb_build_object('zip',c->>'zip_code')),'items',lines);
 if r.channel='global' then
  select jsonb_agg(jsonb_build_object('quantity',1,'product',jsonb_build_object(
    'sku',t.ticket,'description','Venta','product_key','01010101','unit_key','ACT','price',t.amount,
    'tax_included',true,'taxability','02','taxes',jsonb_build_array(jsonb_build_object('type','IVA','rate',0.16)))) order by t.ticket)
  into lines from (select cs.id,cs.sale_number ticket,sum(b.gross) amount from accounting.billing_source_allocations b
  join public.counter_sales cs on cs.id=b.source_id where b.company=firm and b.request_id=p_request group by cs.id,cs.sale_number) t;
  result:=result||jsonb_build_object('items',lines,'global',jsonb_build_object('periodicity','04','months',r.payload#>>'{global_info,months}','year',(r.payload#>>'{global_info,year}')::int));
 end if;
 insert into accounting.test_dispatch(company,request_id,series_id,folio,options,invoice,gross) values(firm,p_request,s.id,s.next_folio,p_options,result,total);
 update accounting.billing_series set next_folio=next_folio+1,revision=revision+1,actor=p_actor where company=firm and id=s.id;
 update accounting.billing_requests set state='uncertain' where company=firm and request_id=p_request;
 return jsonb_build_object('send',true,'invoice',result,'gross',total);
end$function$
;
CREATE OR REPLACE FUNCTION accounting.lab_prepare_internal(p_request_id uuid, p_channel text, p_receiver_id uuid, p_series_id uuid, p_sources jsonb, p_global_info jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
declare firm text:=accounting.company_id(); body jsonb; req accounting.billing_requests; s record; q record; l jsonb; item jsonb; amount numeric;
begin
 perform accounting.authorize(true); if current_setting('transaction_isolation') <> 'read committed' then raise exception 'Requiere READ COMMITTED';end if;
 if firm is null or p_request_id is null or (p_channel is distinct from 'global' and p_receiver_id is null) or p_series_id is null
 or p_channel is null or p_channel not in ('individual','self_service','global')
 or jsonb_typeof(p_sources) is distinct from 'array' then raise exception 'Solicitud incompleta';end if;
 body:=jsonb_build_object('channel',p_channel,'receiver_id',p_receiver_id,'series_id',p_series_id,'sources',p_sources,'global_info',p_global_info);
 perform pg_advisory_xact_lock(hashtextextended('billing:'||firm||p_request_id,0));
 select * into req from accounting.billing_requests where company=firm and request_id=p_request_id;
 if found then
  if req.actor<>auth.uid() or req.payload<>body then raise exception 'Solicitud reutilizada';end if;
 else
  if jsonb_array_length(p_sources)=0 or exists(select from jsonb_array_elements(p_sources) f(x)
   where jsonb_typeof(x)<>'object' or coalesce(x->>'source_type','') not in ('order','pos')
    or x->>'source_id' is null or x->>'line_id' is null or x->>'version' is null
    or coalesce(x->>'qty','') !~ '^[1-9][0-9]{0,8}$') then raise exception 'Partidas inválidas';end if;
  if p_channel='global' then
   if coalesce(p_global_info->>'periodicity','')<>'04' or coalesce(p_global_info->>'months','') !~ '^(0[1-9]|1[0-2])$'
    or coalesce(p_global_info->>'year','') !~ '^[0-9]{4}$' then raise exception 'Periodo global inválido';end if;
  elsif p_global_info is not null then raise exception 'Periodo exclusivo de global';end if;
  if exists(select from jsonb_array_elements(p_sources) f(x) where x->>'source_type'='order' and p_channel<>'individual')
   or (p_channel<>'global' and exists(select from jsonb_array_elements(p_sources) f(x) where x->>'source_type'='pos')
   and (select count(distinct (x->>'source_type',x->>'source_id')) from jsonb_array_elements(p_sources) f(x))<>1)
   then raise exception 'Orígenes incompatibles';end if;
  insert into accounting.billing_requests(company,request_id,actor,channel,payload)
   values(firm,p_request_id,auth.uid(),p_channel,body) returning * into req;
  for s in select x->>'source_type' kind,(x->>'source_id')::uuid sid,jsonb_agg(x) lines
   from jsonb_array_elements(p_sources) f(x) group by 1,2 order by 1,2 loop
   if s.kind='pos' then
    perform 1 from public.counter_sales where id=s.sid for update;
   else
    perform 1 from public.orders where id=s.sid for update;
    perform 1 from public.order_items where order_id=s.sid order by id for update;
   end if;
   select * into q from accounting.billing_queue where company=firm and source_type=s.kind and source_id=s.sid;
   if not found or q.billing_status not in ('pending','partial','reserved') then raise exception 'Origen no disponible';end if;
   if s.kind='pos' and (q.billing_status<>'pending' or jsonb_array_length(q.items)<>jsonb_array_length(s.lines))
    then raise exception 'Ticket completo disponible requerido';end if;
   if p_channel='global' and to_char(q.day,'YYYY-MM')<>concat(p_global_info->>'year','-',p_global_info->>'months')
    then raise exception 'Ticket fuera del periodo';end if;
   for l in select value from jsonb_array_elements(s.lines) loop
    select x into item from jsonb_array_elements(q.items) f(x) where x->>'line_id'=l->>'line_id';
    if not found or q.version<>l->>'version' or (l->>'qty')::int>(item->>'pending_qty')::int
     or (s.kind='pos' and (l->>'qty')::int<>(item->>'original_qty')::int) then raise exception 'Saldo o versión inválidos';end if;
    insert into accounting.billing_source_allocations values(firm,p_request_id,s.kind,s.sid,l->>'line_id',q.version,
     (l->>'qty')::int,round((l->>'qty')::int*(item->>'unit_price')::numeric,2));
   end loop;
  end loop;
 end if;
 select sum(gross) into amount from accounting.billing_source_allocations where company=firm and request_id=p_request_id;
 return jsonb_build_object('request_id',req.request_id,'state',req.state,'gross',amount,'currency','MXN','test',true);
end$function$
;
revoke all on function accounting.lab_prepare_internal(uuid,text,uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.billing_prepare(p_request_id uuid, p_channel text, p_receiver_id uuid, p_series_id uuid, p_sources jsonb, p_global_info jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
begin
 if p_channel='global' then raise exception 'Usa el cierre mensual TEST';end if;
 return accounting.lab_prepare_internal(p_request_id,p_channel,p_receiver_id,p_series_id,p_sources,p_global_info);
end$function$;
create or replace function public.lab_global_pos(p_period text,p_after uuid default null,p_request uuid default null,p_snapshot text default null,p_series uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare firm text:=accounting.company_id(); result jsonb; sources jsonb; saved accounting.billing_requests; prepared jsonb;
begin
 perform accounting.authorize(true);
 if p_period is null or p_period !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' then raise exception 'Mes inválido';end if;
 if p_request is not null then
  perform pg_advisory_xact_lock(hashtextextended('lab-pos:'||firm,0));
  select * into saved from accounting.billing_requests where company=firm and request_id=p_request;
  if found then
   if saved.actor is distinct from auth.uid() or saved.channel<>'global' or saved.payload#>>'{global_info,snapshot}' is distinct from p_snapshot
    or saved.payload->>'series_id' is distinct from p_series::text or saved.payload#>>'{global_info,period}' is distinct from p_period
    then raise exception 'Solicitud distinta';end if;
   return jsonb_build_object('state',saved.state,'request_id',saved.request_id);
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('catalog:'||firm,0));
 end if;
 with tickets as materialized (
 select q.source_id id,q.order_folio ticket,q.gross,q.items,q.version,q.billing_status status,accounting.pos_form(q.payment_method) form,
 case when q.billing_status<>'pending' then q.billing_status
 when accounting.pos_form(q.payment_method) is null then 'Pago sin identificar'
 when q.currency<>'MXN' or q.gross<=0 or q.order_folio is null or exists(
 select from jsonb_array_elements(q.items) i left join accounting.billing_products f on f.company=q.company and f.id=(i->>'product_id')::uuid
 where not coalesce(f.ready and f.procedencia='national' and f.tax_object='02' and f.iva_rate='0.16',false))
 then 'Revisar producto o impuesto' else 'eligible' end reason
 from accounting.billing_queue q where q.company=firm and q.source_type='pos' and q.day>= (p_period||'-01')::date and q.day<(p_period||'-01')::date+interval '1 month'
 ), page as (select id,ticket,gross,form,reason from tickets where p_after is null or id>p_after order by id limit 51),
 shown as (select * from page order by id limit 50), valid as (select * from tickets where reason='eligible')
 select jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(shown) order by id),'[]') from shown),
 'next_cursor',case when (select count(*) from page)>50 then (select id from shown order by id desc limit 1) end,
 'count',count(*),'total',coalesce(sum(gross),0),'form',case when count(distinct form)=1 then min(form) end,
 'blocked',(select count(*) from tickets where status='pending' and reason<>'eligible'),
 'excluded',(select count(*) from tickets where status<>'pending'),
 'snapshot',md5(string_agg(jsonb_build_array(id,version,ticket,gross,form)::text,',' order by id))),
 case when p_request is not null then (select jsonb_agg(jsonb_build_object('source_type','pos','source_id',v.id,'line_id',i->>'line_id','version',v.version,'qty',i->'pending_qty') order by v.id,i->>'line_id') from valid v cross join lateral jsonb_array_elements(v.items) i) end
 into result,sources from valid;
 if p_request is null then return result;end if;
 if p_snapshot is null or result->>'snapshot' is distinct from p_snapshot or result->>'form' is null or result->>'blocked'<>'0'
 then raise exception 'Corte cambiado o incompatible. Actualiza antes de reservar';end if;
 prepared:=accounting.lab_prepare_internal(p_request,'global',null,p_series,sources,jsonb_build_object('periodicity','04','months',right(p_period,2),'year',left(p_period,4),'snapshot',p_snapshot,'period',p_period));
 if (prepared->>'gross')::numeric is distinct from (result->>'total')::numeric then raise exception 'Cambió el total';end if;
 return prepared;
end$$;
revoke all on function public.lab_global_pos(text,uuid,uuid,text,uuid) from public,anon;
grant execute on function public.lab_global_pos(text,uuid,uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';