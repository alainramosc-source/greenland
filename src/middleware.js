import { NextResponse } from 'next/server'
export function middleware(req){
 const path=req.nextUrl.pathname;
 if(path==='/dashboard/contabilidad'||path==='/api/contabilidad/facturapi/test/pdf'||/\.(png|webp|jpg|svg|ico|woff2)$/.test(path)||path.startsWith('/_next/')||path==='/laboratorio'||path==='/api/contabilidad/facturapi/test/emision'||path==='/favicon.ico')return NextResponse.next();
 if(path.startsWith('/api/'))return new NextResponse(null,{status:404});
 return NextResponse.redirect(new URL(path.startsWith('/dashboard')?'/dashboard/contabilidad':'/laboratorio',req.url));
}
