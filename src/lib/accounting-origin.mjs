export function approvedOrigin(req) {
  const origin=req.headers.get('origin');
  if (!origin || origin==='null') return false;
  if (origin===new URL(req.url).origin) return true;
  // A forwarded header by itself must never authorize a different origin.
  const host=req.headers.get('x-forwarded-host');
  if (!host || req.headers.get('x-forwarded-proto')!=='https' || origin!=='https://'+host) return false;
  const allowed=(process.env.FISCAL_ALLOWED_ORIGINS || '').split(',').map(s=>s.trim());
  if(process.env.VERCEL==='1'){
    for(const domain of [process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL]){
      if(domain) allowed.push('https://'+domain);
    }
  }
  return allowed.includes(origin);
}
