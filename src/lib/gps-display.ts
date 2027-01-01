type Reading = {gpsCapturedAt?:number; gpsConfirmedAt?:number; location?:{accuracy?:number}};
export function gpsDisplay(data:Reading|null|undefined, now:number, online:boolean){
  const stamp=data?.gpsCapturedAt;
  const fresh=typeof stamp==='number' && stamp>0 && now>0 && stamp<=now+5000 && now-stamp<=90000;
  const meters=data?.location?.accuracy;
  const accuracy=fresh && typeof meters==='number' && Number.isFinite(meters) && meters>0 ? meters : null;
  const ok=online && fresh && data?.gpsConfirmedAt===stamp;
  const label=!online ? 'Sin conexión' : !stamp ? 'Esperando GPS' :
    !fresh ? 'Sin lectura reciente' : ok ? 'GPS confirmado' : 'Envío pendiente';
  const hint=!online ? 'Revisá la conexión para sincronizar la ubicación.' :
    !fresh ? 'Mantené la app visible y revisá el permiso de ubicación.' :
    ok ? 'El servidor recibió la última ubicación.' : 'Esperando confirmación del servidor.';
  return {label,hint,ok,accuracy};
}
