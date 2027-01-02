-- Synthetic LAB only, run after the billing seed. Always rollback.
begin;select set_config('request.jwt.claim.sub',(select actor::text from accounting.billing_requests limit 1),true);
do $$declare a uuid:=gen_random_uuid(); q record; b jsonb; period text; sources jsonb; res jsonb; ord record; begin
perform public.lab_card_ticket_v2(a,'Tarjeta de crédito',3,'001234');
select * into strict q from accounting.billing_queue where source_id=a;
period:=to_char(q.day,'YYYY-MM');
select jsonb_agg(jsonb_build_object('source_type','pos','source_id',a,'version',q.version,'qty',i->'pending_qty','line_id',i->>'line_id')) into sources from jsonb_array_elements(q.items) i;
b:=public.lab_global_pos(period);
res:=public.lab_source_record('pos',a,0,q.version,jsonb_build_object('external_folio','EXT-10','external_date',q.day,'external_amount',q.gross+0.01));
if res->>'status'<>'review' or (public.lab_global_pos(period)->>'count')::int<>(b->>'count')::int-1 then raise exception 'bloqueo fallido';end if;
begin perform public.billing_prepare(gen_random_uuid(),'individual',(select id from accounting.billing_clients limit 1),(select id from accounting.billing_series limit 1),sources,null);raise exception 'individual aceptada';exception when raise_exception then if sqlerrm not like 'Origen no disponible%' then raise;end if;end;
begin perform public.lab_global_pos(period,null,gen_random_uuid(),b->>'snapshot',(select id from accounting.billing_series limit 1));raise exception 'global aceptada';exception when raise_exception then if sqlerrm not like 'Corte cambiado%' then raise;end if;end;
for j in 1..2 loop
res:=public.lab_source_record('pos',a,1,q.version,jsonb_build_object('external_folio','EXT-10','external_date',q.day,'external_amount',q.gross));
if res->>'status'<>'external_invoiced' or res->>'revision'<>'2' then raise exception 'cotejo fallido %',res;end if;
end loop;
select * into strict ord from accounting.billing_queue where source_type='order' limit 1;
perform public.lab_source_record('order',ord.source_id,0,ord.version,'{"status":"clarification_pending","reason":"Prueba"}');
if (public.billing_order('order',ord.source_id)#>>'{invoice_request,status}') is distinct from 'clarification_pending' then raise exception 'solicitud ausente';end if;
end$$;
select kind,revision,details->>'status' state from accounting.lab_source_events;rollback;
