import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { isAllowedDashboardPathForSupplier } from '@/lib/comercio-exterior/api-auth.mjs'

export async function middleware(request) {
    let response = NextResponse.next({
        request: {
            headers: request.headers,
        },
    })

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
                    response = NextResponse.next({
                        request: {
                            headers: request.headers,
                        },
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        response.cookies.set(name, value, options)
                    )
                },
            },
        }
    )

    // This refreshes the auth token on every request — critical for session stability
    const {
        data: { user },
    } = await supabase.auth.getUser()

    // Protect /dashboard and the driver route
    const path = request.nextUrl.pathname
    if ((path.startsWith('/dashboard') || path.startsWith('/chofer')) && !user) {
        return NextResponse.redirect(new URL(path.startsWith('/dashboard/inbox') ? '/login?next=%2Fdashboard%2Finbox' : '/login', request.url))
    }

    // Server-side route isolation for authenticated supplier/manufacturer accounts:
    // prevents direct URL access to /dashboard/productos, /dashboard/precios, /dashboard/inventarios, etc.
    if (user && (path.startsWith('/dashboard') || path.startsWith('/chofer') || path.startsWith('/login'))) {
        const { data: profile } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle()

        if (profile?.role === 'supplier') {
            const { data: supRow } = await supabase
                .from('suppliers')
                .select('type')
                .eq('user_id', user.id)
                .maybeSingle()
            const isManufacturer = supRow?.type === 'manufacturer'

            if (path.startsWith('/login') || path.startsWith('/chofer')) {
                return NextResponse.redirect(new URL('/dashboard/mis-ordenes', request.url))
            }
            if (path.startsWith('/dashboard') && !isAllowedDashboardPathForSupplier(path, { isManufacturer })) {
                return NextResponse.redirect(new URL('/dashboard/mis-ordenes', request.url))
            }
            return response
        }
    }

    // Redirect /login to /dashboard if already logged in
    if (request.nextUrl.pathname.startsWith('/login') && user) {
        const next = request.nextUrl.searchParams.get('next')
        return NextResponse.redirect(new URL(next === '/dashboard/inbox' ? next : '/dashboard', request.url))
    }

    return response
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
