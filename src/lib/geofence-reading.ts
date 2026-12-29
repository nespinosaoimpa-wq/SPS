export function validCoords(lat:number,lng:number){
  return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&
    (lat!==0||lng!==0);
}
export function validSite(location?:{lat:number;lng:number},radius?:number){
  return !!location&&validCoords(location.lat,location.lng)&&Number.isFinite(radius)&&Number(radius)>0;
}

export class FenceReadings {
  private latest=-Infinity;
  private first:number|null=null;
  outside=false;
  interrupt(){this.first=null}
  observe(distance:number,accuracy:number,radius:number,stamp:number,now:number){
    if(!Number.isFinite(stamp)||stamp<now-30000||stamp>now+5000||
        !Number.isFinite(distance)||distance<0||!Number.isFinite(radius)||radius<=0||
        !Number.isFinite(accuracy)||accuracy<=0){
      this.interrupt();
      return 'unknown';
    }
    if(stamp<=this.latest)return 'ignored';
    if(stamp-this.latest>45000)this.interrupt();
    this.latest=stamp;
    // El margen de precisión toca el límite. No confirmar salida ni regreso.
    if(distance-accuracy<=radius && distance+accuracy>radius){
      this.interrupt();
      return 'uncertain';
    }
    if(distance+accuracy<=radius){
      this.interrupt();
      if(!this.outside)return 'inside';
      this.outside=false;
      return 'entry';
    }
    if(this.outside)return 'outside';
    if(this.first===null){this.first=stamp;return 'warning'}
    if(stamp-this.first<30000)return 'waiting';
    this.outside=true;
    return 'exit';
  }
}
