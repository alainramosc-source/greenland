-- Isolated lab only. Keep the existing three-argument ticket RPC for open Preview tabs.
do $$ begin if accounting.company_id() is distinct from 'LAB' then raise exception 'Solo laboratorio'; end if; end $$;
create table accounting.lab_card_deposits(
 id uuid primary key, actor uuid not null, posted date not null, bank_ref text not null unique,
 gross numeric(14,2) not null, fee numeric(14,2) not null, fee_tax numeric(14,2) not null,
 net numeric(14,2) not null, tickets uuid[] not null, created_at timestamptz default now(),
 check (net>0 and fee>=0 and fee_tax>=0 and gross=net+fee+fee_tax)
);
create table accounting.lab_card_links(
 sale_id uuid primary key references public.counter_sales(id),
 voucher text check(voucher ~ '^[A-Z0-9]{4,12}$'), captured_by uuid, captured_at timestamptz,
 deposit_id uuid references accounting.lab_card_deposits(id)
);
alter table accounting.lab_card_deposits enable row level security;
alter table accounting.lab_card_links enable row level security;
revoke all on accounting.lab_card_deposits,accounting.lab_card_links from public,anon,authenticated;
create function public.lab_card_reference(p_id uuid,p_voucher text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v text:=upper(btrim(p_voucher)); old accounting.lab_card_links;
begin
 perform accounting.authorize(true);
 if v is null or v !~ '^[A-Z0-9]{4,12}$' then raise exception 'Usa solo la autorización de 4 a 12 letras o dígitos';end if;
 perform 1 from public.counter_sales where id=p_id and status='completed' and accounting.pos_form(payment_method) in ('04','28') for update;
 if not found then raise exception 'Ticket de tarjeta no disponible';end if;
 select * into old from accounting.lab_card_links where sale_id=p_id;
 if old.voucher=v then return jsonb_build_object('voucher',v);end if;
 if old.deposit_id is not null or old.voucher is not null then raise exception 'El ticket ya tiene referencia o depósito. Actualiza la lista';end if;
 insert into accounting.lab_card_links(sale_id,voucher,captured_by,captured_at) values(p_id,v,auth.uid(),now());
 return jsonb_build_object('voucher',v);
end$$;
create function public.lab_card_ticket_v2(p_id uuid,p_method text,p_qty integer,p_voucher text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sale jsonb;
begin
 perform accounting.authorize(true);
 sale:=public.lab_card_ticket(p_id,p_method,p_qty);
 if nullif(btrim(p_voucher),'') is not null then sale:=sale||public.lab_card_reference(p_id,p_voucher);end if;
 return sale;
end$$;
create function public.lab_card_page(p_after uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform accounting.authorize();
 return (with cards as materialized (
 select c.id,c.sale_number folio,(c.created_at at time zone 'America/Monterrey')::date as sold,
 accounting.pos_form(c.payment_method) form,c.total amount,l.voucher,l.deposit_id
 from public.counter_sales c left join accounting.lab_card_links l on l.sale_id=c.id
 where c.status='completed' and accounting.pos_form(c.payment_method) in ('04','28')
 ), page as (select * from cards where p_after is null or id>p_after order by id limit 51),
 shown as (select * from page order by id limit 50)
 select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('deposit',to_jsonb(d)-'actor'-'tickets') order by s.id)
 from shown s left join accounting.lab_card_deposits d on d.id=s.deposit_id),'[]'),
 'next_cursor',case when (select count(*) from page)>50 then (select id from shown order by id desc limit 1) end,
 'pending',count(*) filter(where deposit_id is null),'amount',coalesce(sum(amount) filter(where deposit_id is null),0),
 'settled',count(*) filter(where deposit_id is not null)) from cards);
end$$;
create function public.lab_card_match(p_id uuid,p_tickets uuid[],p_posted date,p_ref text,p_fee numeric,p_tax numeric,p_net numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ids uuid[]; ref text:=upper(btrim(p_ref)); prior accounting.lab_card_deposits; amount numeric; n int;
begin
 perform accounting.authorize(true);
 if (public.accounting_access()->>'approve')::boolean is not true then raise exception 'Requiere aprobación';end if;
 select array_agg(distinct x order by x) into ids from unnest(p_tickets) x where x is not null;
 if p_id is null or ids is null or cardinality(ids)<>cardinality(p_tickets) or p_posted is null or not isfinite(p_posted)
 or ref is null or ref !~ '^[A-Z0-9-]{4,32}$' or length(regexp_replace(ref,'[^0-9]','','g'))>12
 or exists(select from unnest(array[p_fee,p_tax,p_net]) x where x is null or x<0 or x>=1000000000000 or round(x,2)<>x)
 or p_net<=0 then raise exception 'Revisa tickets, referencia, fecha e importes';end if;
 perform pg_advisory_xact_lock(hashtextextended('lab-card:'||ref,0));
 select * into prior from accounting.lab_card_deposits where bank_ref=ref;
 if found then
  if prior.actor=auth.uid() and prior.tickets=ids and prior.posted=p_posted and prior.fee=p_fee and prior.fee_tax=p_tax and prior.net=p_net
  then return jsonb_build_object('id',prior.id,'net',prior.net);end if;
  raise exception 'Referencia de depósito ya utilizada';end if;
 perform id from public.counter_sales where id=any(ids) order by id for update;
 select count(*),sum(c.total) into n,amount from public.counter_sales c left join accounting.lab_card_links l on l.sale_id=c.id
 where c.id=any(ids) and c.status='completed' and accounting.pos_form(c.payment_method) in ('04','28') and l.deposit_id is null
 and c.total>0 and (c.created_at at time zone 'America/Monterrey')::date<=p_posted;
 if n<>cardinality(ids) then raise exception 'Ticket no disponible, ya conciliado o posterior al depósito';end if;
 if amount is distinct from p_net+p_fee+p_tax then raise exception 'El depósito no coincide con ventas menos comisión e IVA';end if;
 insert into accounting.lab_card_deposits(id,actor,posted,bank_ref,gross,fee,fee_tax,net,tickets) values(p_id,auth.uid(),p_posted,ref,amount,p_fee,p_tax,p_net,ids);
 insert into accounting.lab_card_links(sale_id,deposit_id) select unnest(ids),p_id on conflict(sale_id) do update set deposit_id=excluded.deposit_id where accounting.lab_card_links.deposit_id is null;
 get diagnostics n=row_count;
 if n<>cardinality(ids) then raise exception 'Ticket ya conciliado';end if;
 return jsonb_build_object('id',p_id,'net',p_net);
end$$;
revoke all on function public.lab_card_reference(uuid,text),public.lab_card_ticket_v2(uuid,text,integer,text),public.lab_card_page(uuid),public.lab_card_match(uuid,uuid[],date,text,numeric,numeric,numeric) from public,anon;
grant execute on function public.lab_card_reference(uuid,text),public.lab_card_ticket_v2(uuid,text,integer,text),public.lab_card_page(uuid),public.lab_card_match(uuid,uuid[],date,text,numeric,numeric,numeric) to authenticated;
notify pgrst,'reload schema';
