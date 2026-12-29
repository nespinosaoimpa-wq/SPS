import {createServerClient} from '@supabase/ssr';
import {NextResponse,type NextRequest} from 'next/server';
import {sessionRole} from '@/lib/operator-account';

export async function GET(request:NextRequest){
  const code=request.nextUrl.searchParams.get('code');
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const fail=new URL('/login?error=cuenta',request.url);
  const response=NextResponse.redirect(fail);
  response.headers.set('Cache-Control','private, no-store');
  if(!code||!url||!key) return response;
  const db=createServerClient(url,key,{cookies:{
    getAll:()=>request.cookies.getAll(),
    setAll(items,headers){
      items.forEach(({name,value,options})=>{
        request.cookies.set(name,value);
        response.cookies.set(name,value,options);
      });
      for(const [name,value] of Object.entries(headers||{})) response.headers.set(name,value);
    }
  }});
  let accepted=false;
  try {
    const {data,error}=await db.auth.exchangeCodeForSession(code);
    if(error||!data.user) return response;
    const role=await sessionRole(db,data.user);
    if(!role) return response;
    response.headers.set('location',new URL('/'+role,request.url).href);
    accepted=true;
  } catch {
    response.headers.set('location',fail.href);
  } finally {
    if(!accepted) await db.auth.signOut({scope:'local'}).catch(()=>{});
  }
  return response;
}
