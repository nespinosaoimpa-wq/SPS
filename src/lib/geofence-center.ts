export function validCoords(lat:number,lng:number){
  return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&
    (lat!==0||lng!==0);
}
export function validSite(location?:{lat:number;lng:number},radius?:number){
  return !!location&&validCoords(location.lat,location.lng)&&Number.isFinite(radius)&&Number(radius)>0;
}
