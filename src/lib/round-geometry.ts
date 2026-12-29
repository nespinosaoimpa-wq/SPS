import type {SupabaseClient} from '@supabase/supabase-js';
export type Reading={latitude:number;longitude:number;created_at:string;accuracy?:number|null;speed?:number|null};
type Location=[number,number];
export function roundEnd(round:{ended_at?:string;round_end?:string;end_at?:string}){
  return round.ended_at||round.round_end||round.end_at||null;
}
export function roundGeometry(rows:Reading[]){
  // La hora histórica es de recepción. No desempatar con el UUID.
  const ordered=rows.map(p=>({...p,ms:Date.parse(p.created_at)}))
    .filter(p=>Number.isFinite(p.ms)).sort((a,b)=>a.ms-b.ms);
  const points:Array<{xy:Location;ms:number;accuracy:number|null;speed:number|null;ambiguous:boolean}>=[];
  const lines:Location[][]=[];
  let line:Location[]=[],ambiguous=0,gaps=0;
  const flush=()=>{
    if(line.length>1)lines.push(line);
    line=[];
  };
  for(const [i,p] of ordered.entries()){
    const tied=p.ms===ordered[i-1]?.ms||p.ms===ordered[i+1]?.ms;
    if(!Number.isFinite(p.latitude)||Math.abs(p.latitude)>90||!Number.isFinite(p.longitude)||
       Math.abs(p.longitude)>180||(!p.latitude&&!p.longitude)){flush();continue}
    const xy:Location=[p.longitude,p.latitude];
    points.push({xy,ms:p.ms,ambiguous:tied,
      accuracy:p.accuracy!=null&&Number.isFinite(p.accuracy)&&p.accuracy>0?p.accuracy:null,
      speed:p.speed!=null&&Number.isFinite(p.speed)&&p.speed>=0?p.speed:null});
    if(tied){ambiguous++;flush();continue}
    if(i && p.ms-ordered[i-1].ms>90000){gaps++;flush()}
    line.push(xy);
  }
  flush();
  const undated=rows.length-ordered.length;
  return {points,lines:undated?[]:lines,ambiguous,gaps,invalid:rows.length-points.length,undated};
}

export async function readRound(supabase:SupabaseClient,objectiveId:string,roundId:string,signal:AbortSignal){
  const rows:Reading[]=[];
  for(let offset=0;offset<5000;offset+=500){
    const p=await supabase.from('patrol_trace')
      .select('latitude,longitude,accuracy,speed,created_at',{count:'exact'})
      .eq('round_id',roundId).order('created_at').order('id')
      .range(offset,offset+499).abortSignal(signal);
    if(signal.aborted)return null;
    if(p.error||!p.data||p.count==null||p.count>5000||
      p.data.length!==Math.min(500,p.count-offset))throw Error();
    rows.push(...p.data);
    if(rows.length===p.count)break;
  }
  if(!rows.length){
    const old=await supabase.from('patrol_rounds').select('telemetry_path')
      .eq('objective_id',objectiveId).eq('id',roundId).abortSignal(signal).single();
    if(signal.aborted)return null;
    if(old.error)throw Error();
    const path=old.data?.telemetry_path;
    if(Array.isArray(path))for(const pt of path){
      const time=typeof pt?.timestamp==='number'?new Date(pt.timestamp):null;
      rows.push({latitude:pt?.lat,longitude:pt?.lng,accuracy:pt?.accuracy,
        speed:null,created_at:time?time.toISOString():pt?.timestamp});
    }
  }
  return rows;
}
