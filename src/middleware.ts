import {createServerClient} from '@supabase/ssr';
import {NextResponse,type NextRequest} from 'next/server';
import {sessionRole} from '@/lib/operator-account';

export async function middleware(request:NextRequest){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  let response=NextResponse.next({request});
  const redirect=(path:string)=>{
    const next=NextResponse.redirect(new URL(path,request.url));
    response.cookies.getAll().forEach(cookie=>next.cookies.set(cookie));
    next.headers.set('Cache-Control','private, no-store');
    return next;
  };
  if(!url || !key) return redirect('/login');
  try {
    const db=createServerClient(url,key,{
      cookies:{
        getAll:()=>request.cookies.getAll(),
        setAll(items,headers){
          items.forEach(({name,value})=>request.cookies.set(name,value));
          response=NextResponse.next({request});
          items.forEach(({name,value,options})=>response.cookies.set(name,value,options));
          for(const [name,value] of Object.entries(headers||{})) response.headers.set(name,value);
        }
      }
    });
    const {data:{user},error}=await db.auth.getUser();
    if(error || !user) return redirect('/login');
    const role=await sessionRole(db,user);
    if(!role) return redirect('/login');
    if(request.nextUrl.pathname.split('/')[1]!==role) return redirect('/'+role);
    response.headers.set('Cache-Control','private, no-store');
    return response;
  } catch {
    return new NextResponse('No se pudo verificar la sesión. Volvé a intentar.',{
      status:503,headers:{'Cache-Control':'private, no-store'}
    });
  }
}
export const config={matcher:['/gerente/:path*','/operador/:path*','/cliente/:path*']};
