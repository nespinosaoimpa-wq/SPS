export const books = ['guard_book_entries', 'incidents'] as const;
export type Source = typeof books[number];
export type Cursor = {time:string; id:string};
export type Filters = {
  objective?: string; from?: string; to?: string; type?: string; search?: string;
};
export type Read = Filters & {
  cursor?: Cursor; event?: {source:Source; id:string}; report?: boolean; catalog?:boolean;
};
export const uuid = (s:unknown):s is string =>
  typeof s === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s);

const validDay = (s:string) => /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
export function validRead(f:Read) {
  if (!f || typeof f!=='object' || Array.isArray(f)) return false;
  if (['from','to','type','search','objective'].some(k => (f as any)[k]!=null && typeof (f as any)[k]!=='string')) return false;
  if (f.objective && !uuid(f.objective)) return false;
  if ((f.from && !validDay(f.from)) || (f.to && !validDay(f.to)) ||
      (f.from && f.to && f.from>f.to)) return false;
  if (f.type && (typeof f.type!=='string' || !/^[\w-]{1,64}$/.test(f.type))) return false;
  if (f.search && (typeof f.search!=='string' || f.search.length>250)) return false;
  if (f.event && (!books.includes(f.event.source) || !uuid(f.event.id))) return false;
  return !f.cursor || (uuid(f.cursor.id) &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(f.cursor.time)
    && Number.isFinite(Date.parse(f.cursor.time)));
}

// PostgREST returns UTC timestamps. Retain microseconds when two events share a millisecond.
function stamp(s:string) {
  return Date.parse(s)*1000 + Number((s.match(/\.(\d+)/)?.[1] || '').padEnd(6,'0').slice(3,6));
}
export function newest(a:any,b:any) {
  return stamp(b.created_at)-stamp(a.created_at) || b.id.localeCompare(a.id);
}
export const rowKey = (r:any) => r.source + '/' + r.id;
export function combine(a:any[], b:any[]) {
  return Array.from(new Map([...a,...b].map(r=>[rowKey(r),r])).values()).sort(newest);
}

export function windowRows(rows:any[], size:number) {
  const sorted=rows.slice().sort(newest);
  const page=sorted.slice(0,size);
  const last=page[page.length-1];
  // Keep equal keys from both tables together at the page boundary.
  if (last && sorted[size] && newest(last,sorted[size])===0) page.push(sorted[size]);
  return {page, next:sorted.length>page.length || page.length>size
    ? {time:last.created_at,id:last.id} : null};
}

export async function collectReport(read:(cursor?:Cursor)=>Promise<{rows:any[],next:Cursor|null}>) {
  const all=new Map<string,any>();
  let cursor:Cursor|undefined;
  do {
    const result=await read(cursor);
    for (const row of result.rows) all.set(rowKey(row),row);
    if (cursor && result.next && newest({created_at:cursor.time,id:cursor.id},
        {created_at:result.next.time,id:result.next.id})>=0) throw Error('Cursor sin avance');
    cursor=result.next || undefined;
  } while(cursor);
  return [...all.values()].sort(newest);
}
