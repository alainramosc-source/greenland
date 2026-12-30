import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { dayOffset, downloadRates, validDay } from '@/lib/banxico-sie.mjs';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const { CRON_SECRET, BANXICO_TOKEN, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL } = process.env;
  const actual = Buffer.from(req.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + CRON_SECRET);
  if (!CRON_SECRET || actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return Response.json({error:'Acceso denegado'}, {status:401});
  if (!BANXICO_TOKEN || !SUPABASE_SERVICE_ROLE_KEY || !NEXT_PUBLIC_SUPABASE_URL)
    return Response.json({error:'Falta configuración del servidor'}, {status:503});
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Monterrey'}).format(new Date());
  const params = new URL(req.url).searchParams;
  const to = params.get('to') ?? today;
  if (!validDay(to) || to > today) return Response.json({error:'Fecha inválida'}, {status:400});
  const from = params.get('from') ?? dayOffset(to,-365);
  if (!validDay(from) || from > to || to > dayOffset(from,365))
    return Response.json({error:'Rango inválido'}, {status:400});
  let rows;
  try {
    rows = await downloadRates(from,to,BANXICO_TOKEN);
  } catch {
    return Response.json({error:'No se pudo verificar la respuesta de Banxico'}, {status:502});
  }
  try {
    const db = createClient(NEXT_PUBLIC_SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,
      {auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error} = await db.rpc('fx_import_sie',{p_rows:rows});
    if (error) return Response.json({error:'No se pudo guardar el lote SIE'}, {status:500});
    return Response.json({from,to,received:rows.length,inserted:data});
  } catch {
    return Response.json({error:'No se pudo guardar el lote SIE'}, {status:500});
  }
}
