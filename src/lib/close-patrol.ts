// No dar por cerrada una ronda si la actualización no devolvió esa fila.
export async function closePatrol(db: any, id: string, end: string, metrics: Record<string, unknown> = {}) {
  const final = { status: 'completed', ended_at: end, end_at: end, round_end: end };
  const write = (fields: Record<string, unknown>) => db.from('patrol_rounds')
    .update(fields).eq('id', id).eq('status', 'active')
    .select('id,status,end_at').single();
  let result = await write({ ...metrics, ...final });
  if (Object.keys(metrics).length && ['42703','PGRST204'].includes(result.error?.code)) {
    result = await write(final);
  }
  if (result.error || result.data?.id !== id || result.data?.status !== 'completed' ||
      Date.parse(result.data?.end_at) !== Date.parse(end)) {
    throw new Error('No se pudo confirmar el cierre del rondín');
  }
}
