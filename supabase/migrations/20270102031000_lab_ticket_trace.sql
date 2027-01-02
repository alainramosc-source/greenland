CREATE OR REPLACE FUNCTION public.lab_history(p_after uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform accounting.authorize();
 return (with rows as (select d.request_id,r.channel='global' is_global,
 (select jsonb_agg(jsonb_build_object('id',t.source_id,'folio',t.sale_number,'day',t.day,
 'payment_form',coalesce(r.payload->'global_info'->'payments'->>t.source_id::text,d.options->>'payment_form'),
 'total',t.amount,'subtotal',case when r.channel='global' then round(t.amount/1.16,2) end,'iva',case when r.channel='global' then t.amount-round(t.amount/1.16,2) end) order by t.sale_number)
 from (select a.source_id,c.sale_number,(c.created_at at time zone 'America/Monterrey')::date as day,sum(a.gross) amount
 from accounting.billing_source_allocations a join public.counter_sales c on c.id=a.source_id
 where a.company=d.company and a.request_id=d.request_id and a.source_type='pos'
 group by a.source_id,c.sale_number,c.created_at) t) included_tickets,x.uuid,d.invoice->>'series' series,d.folio,'I' as type,x.received_at issued_at,
 d.invoice->'customer'->>'legal_name' customer_name,d.invoice->'customer'->>'tax_id' customer_rfc,'MXN' currency,d.gross total,'valid' status,
 (select sum(coalesce(jsonb_array_length(i->'customs_keys'),0)) from jsonb_array_elements(d.invoice->'items') i) pedimento_count
 from accounting.test_dispatch d join accounting.test_receipt x using(company,request_id) join accounting.billing_requests r using(company,request_id)
 where d.company=accounting.company_id() and r.actor=auth.uid() and (p_after is null or d.request_id>p_after)
 order by d.request_id limit 51), shown as (select * from rows order by request_id limit 50)
 select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(shown) order by request_id),'[]'),'next_cursor',case when (select count(*) from rows)>50 then (select request_id from shown order by request_id desc limit 1) end) from shown);
end$function$
;
-- Only installed on the isolated synthetic laboratory.
create or replace function accounting.pos_form(m text) returns text language sql immutable set search_path='' as $$
 select case lower(btrim(m)) when 'cash' then '01' when 'efectivo' then '01' when 'transferencia' then '03' when 'transfer' then '03'
 when 'credit_card' then '04' when 'debit_card' then '28'
 when 'tarjeta de crédito' then '04' when 'tarjeta de débito' then '28' end
$$;
create or replace function public.lab_card_ticket(p_id uuid,p_method text,p_qty integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sale public.counter_sales; template public.counter_sales; unit numeric; folio text;
begin
 perform accounting.authorize(true);
 if accounting.company_id() is distinct from 'LAB' or p_id is null or p_method is null or p_method not in ('Tarjeta de crédito','Tarjeta de débito')
 or p_qty is null or p_qty not between 1 and 100 then raise exception 'Captura de laboratorio inválida';end if;
 folio:='TPV-'||upper(left(p_id::text,8));
 perform pg_advisory_xact_lock(hashtextextended('tpv:'||folio,0));
 select * into sale from public.counter_sales where id=p_id;
 if found then
  if sale.sale_number is distinct from folio or sale.payment_method is distinct from p_method or (sale.items->0->>'quantity')::int is distinct from p_qty then raise exception 'Solicitud distinta';end if;
 else
  if exists(select from public.counter_sales where sale_number=folio) then raise exception 'Folio ocupado';end if;
  select c.* into strict template from public.counter_sales c join accounting.billing_products b on b.id=(c.items->0->>'product_id')::uuid and b.company=accounting.company_id()
  where c.status='completed' and jsonb_array_length(c.items)=1 and b.ready and b.procedencia='national' and b.tax_object='02' and b.iva_rate='0.16'
  order by c.created_at,c.id limit 1;
  unit:=(template.items->0->>'unit_price')::numeric;
  if unit is null or unit<=0 then raise exception 'Precio de prueba inválido';end if;
  insert into public.counter_sales(id,items,total,status,created_at,sale_number,warehouse_id,customer_name,payment_method)
  values(p_id,jsonb_build_array((template.items->0)||jsonb_build_object('quantity',p_qty,'subtotal',p_qty*unit)),p_qty*unit,'completed',now(),folio,template.warehouse_id,'Terminal TEST',p_method) returning * into sale;
 end if;
 return jsonb_build_object('folio',folio,'total',sale.total,'form',accounting.pos_form(sale.payment_method),'product',sale.items->0->>'name');
end$$;
revoke all on function public.lab_card_ticket(uuid,text,integer) from public,anon;
grant execute on function public.lab_card_ticket(uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
