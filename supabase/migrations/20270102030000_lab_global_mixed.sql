create or replace function accounting.pos_form(m text) returns text language sql immutable set search_path='' as $$
 select case lower(btrim(m)) when 'cash' then '01' when 'efectivo' then '01' when 'transferencia' then '03' when 'transfer' then '03'
 when 'credit_card' then '04' when 'debit_card' then '28' end
$$;
create or replace function accounting.guard_pos_test_payment() returns trigger language plpgsql set search_path='' as $$
declare expected text; saved jsonb;
begin
 if not exists(select from accounting.billing_source_allocations where company=new.company and request_id=new.request_id and source_type='pos') then return new; end if;
 perform c.id from public.counter_sales c join accounting.billing_source_allocations a on a.source_id=c.id
 where a.company=new.company and a.request_id=new.request_id and a.source_type='pos' order by c.id for share of c;
 select payload#>'{global_info,payments}' into saved from accounting.billing_requests where company=new.company and request_id=new.request_id;
 with t as (select a.source_id id,c.sale_number ticket,accounting.pos_form(c.payment_method) form,sum(a.gross) gross
 from accounting.billing_source_allocations a left join public.counter_sales c on c.id=a.source_id
 where a.company=new.company and a.request_id=new.request_id and a.source_type='pos' group by a.source_id,c.sale_number,c.payment_method)
 select case when bool_and(form is not null) and (saved is null or saved=jsonb_object_agg(id,form))
 then (array_agg(form order by gross desc,ticket,id))[1] end into expected from t;
 if expected is null or new.options->>'payment_method' is distinct from 'PUE' or new.options->>'payment_form' is distinct from expected then
 raise exception 'El pago debe coincidir con el ticket de Mostrador. Revisa el cobro de origen.';end if;
 return new;
end$$;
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
 'count',count(*),'total',coalesce(sum(gross),0),'form',(array_agg(form order by gross desc,ticket,id))[1],
 'deciding_ticket',(array_agg(ticket order by gross desc,ticket,id))[1],
 'payments',case when p_request is not null then jsonb_object_agg(id,form) end,
 'breakdown',(select jsonb_agg(to_jsonb(g) order by g.form) from (select form,count(*) tickets,sum(gross) amount from valid group by form) g),
 'blocked',(select count(*) from tickets where status='pending' and reason<>'eligible'),
 'excluded',(select count(*) from tickets where status<>'pending'),
 'snapshot',md5(string_agg(jsonb_build_array(id,version,ticket,gross,form)::text,',' order by id))),
 case when p_request is not null then (select jsonb_agg(jsonb_build_object('source_type','pos','source_id',v.id,'line_id',i->>'line_id','version',v.version,'qty',i->'pending_qty') order by v.id,i->>'line_id') from valid v cross join lateral jsonb_array_elements(v.items) i) end
 into result,sources from valid;
 if p_request is null then return result;end if;
 if p_snapshot is null or result->>'snapshot' is distinct from p_snapshot or result->>'form' is null or result->>'blocked'<>'0'
 then raise exception 'Corte cambiado o incompatible. Actualiza antes de reservar';end if;
 prepared:=accounting.lab_prepare_internal(p_request,'global',null,p_series,sources,jsonb_build_object('periodicity','04','months',right(p_period,2),'year',left(p_period,4),'snapshot',p_snapshot,'period',p_period,'payments',result->'payments'));
 if (prepared->>'gross')::numeric is distinct from (result->>'total')::numeric then raise exception 'Cambió el total';end if;
 return prepared;
end$$;
revoke all on function public.lab_global_pos(text,uuid,uuid,text,uuid) from public,anon;
grant execute on function public.lab_global_pos(text,uuid,uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';

