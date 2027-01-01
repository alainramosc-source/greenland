// Restricted to the isolated laboratory. Never print environment values.
const env=process.env;
const project='hkntbqletsdwvduutenq';
const url='https://'+project+'.supabase.co';
const verify=(ok,name)=>{if(!ok)throw Error('TEST preflight: '+name);console.log('TEST verified: '+name)};
verify(env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF==='preview/cfdi-test-01','branch');
verify(env.NEXT_PUBLIC_SUPABASE_URL===url&&env.FACTURAPI_TEST_DATABASE===url,'database');
verify(env.FACTURAPI_TEST_ISSUE==='enabled'&&/^sk_test_[a-zA-Z0-9_-]+$/.test(env.FACTURAPI_TEST_KEY||''),'TEST only');
async function check(path,key,name){
 const res=await fetch(url+path,{headers:{apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})},redirect:'error',signal:AbortSignal.timeout(12000)});
 await res.body?.cancel();
 verify(res.ok,name);
}
await check('/auth/v1/settings',env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'client');
await check('/auth/v1/admin/users?page=1&per_page=1',env.SUPABASE_SERVICE_ROLE_KEY,'server');
