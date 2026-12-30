// Las alertas vencidas son para la central. No deben generar otro pedido.
export function matchesPresenceRequest(alarm: any, active: boolean, site: unknown, ids: unknown[]) {
  if (!active || !alarm) return false;
  const norm = (x: unknown) => String(x ?? '').trim().toLowerCase();
  const kind = norm(alarm.alarm_type || alarm.type);
  if (kind && kind !== 'hombre_vivo' && kind !== 'hombre_vivo_solicitud') return false;
  if (alarm.objective_id && norm(alarm.objective_id) !== norm(site)) return false;
  const target = norm(alarm.operator_id || alarm.resource_id || alarm.operator_email);
  if (target && target !== 'all') return ids.some(id => norm(id) === target);
  return target === 'all' || Boolean(alarm.objective_id);
}
