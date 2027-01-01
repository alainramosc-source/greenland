create function accounting.pos_form(m text) returns text language sql immutable set search_path='' as $$
 select case lower(btrim(m)) when 'cash' then '01' when 'efectivo' then '01' when 'transferencia' then '03' when 'transfer' then '03' end
$$;
create or replace function public.billing_order(p_source_type text,p_source_id uuid) returns jsonb language plpgsql security definer set search_path='' set timezone='UTC' as $$
begin
 perform accounting.authorize();
 return (select (to_jsonb(q)-'company') || case when p_source_type='pos' then jsonb_build_object('pos_form',(select accounting.pos_form(c.payment_method) from public.counter_sales c where c.id=p_source_id)) else '{}'::jsonb end
 from accounting.billing_queue q where q.company is not null and q.source_type=p_source_type and q.source_id=p_source_id);
end$$;
create function accounting.guard_pos_test_payment() returns trigger language plpgsql set search_path='' as $$
declare src text; expected text;
begin
 for src in select distinct a.source_id::text from accounting.billing_source_allocations a where a.company=new.company and a.request_id=new.request_id and a.source_type='pos' loop
 select accounting.pos_form(c.payment_method) into expected from public.counter_sales c where c.id=src::uuid for share;
 if expected is null or new.options->>'payment_method' is distinct from 'PUE' or new.options->>'payment_form' is distinct from expected then
 raise exception 'El pago debe coincidir con el ticket de Mostrador. Revisa el cobro de origen.';
 end if;
 end loop;
 return new;
end$$;
create trigger guard_pos_test_payment before insert on accounting.test_dispatch for each row execute function accounting.guard_pos_test_payment();