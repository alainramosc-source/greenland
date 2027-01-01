import { NextResponse } from 'next/server'
export function middleware(req){
 const path=req.nextUrl.pathname;
 if(path.startsWith('/_next/')||path==='/laboratorio'||path==='/api/contabilidad/facturapi/test/emision'||path==='/favicon.ico')return NextResponse.next();
 if(path.startsWith('/api/'))return new NextResponse(null,{status:404});
 return NextResponse.redirect(new URL('/laboratorio',req.url));
}
