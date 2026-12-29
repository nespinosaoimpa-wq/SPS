export type Fix={latitude:number;longitude:number;accuracy:number;capturedAt:number};
export type Site={latitude:number;longitude:number;geofence_radius_meters:number};

function coordinates(lat:number,lng:number){
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=90 &&
    Math.abs(lng)<=180 && (lat!==0 || lng!==0);
}

export function usableFix(f:Fix,radius:number,now=Date.now()){
  return !!f && coordinates(f.latitude,f.longitude) &&
    Number.isFinite(f.accuracy) && f.accuracy>0 && f.accuracy<=radius && f.accuracy<150 &&
    Number.isFinite(f.capturedAt) && f.capturedAt>=now-30000 && f.capturedAt<=now+5000;
}

export function checkPosition(f:Fix,site:Site,now=Date.now()){
  if(!site || !coordinates(site.latitude,site.longitude) ||
     !Number.isFinite(site.geofence_radius_meters) || site.geofence_radius_meters<=0)
    return {status:'configuration'} as const;
  const radius=site.geofence_radius_meters;
  if(!usableFix(f,radius,now)) return {status:'retry'} as const;
  const rad=Math.PI/180;
  const a=Math.sin((f.latitude-site.latitude)*rad/2)**2+
    Math.cos(f.latitude*rad)*Math.cos(site.latitude*rad)*
    Math.sin((f.longitude-site.longitude)*rad/2)**2;
  const distance=2*6371000*Math.asin(Math.min(1,Math.sqrt(a)));
  return {status:distance<=radius?'inside':'outside',distance,radius} as const;
}

export function consentKeyFor(account:string,resource:string){
  return '704_gps_consent_v2:'+encodeURIComponent(account)+':'+encodeURIComponent(resource);
}
