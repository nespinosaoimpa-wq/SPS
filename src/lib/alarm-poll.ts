// Agrupa despertares durante una lectura sin perder el último aviso push.
export function alarmPoll(read: (signal: AbortSignal) => Promise<boolean>) {
  const controller = new AbortController();
  let running = false;
  let followUp = false;
  let found = false;
  async function wake() {
    if (found || controller.signal.aborted) return;
    if (running) {
      followUp = true;
      return;
    }
    running = true;
    try {
      do {
        followUp = false;
        found = await read(controller.signal);
      } while (!found && followUp && !controller.signal.aborted);
    } finally {
      running = false;
    }
  }
  return {wake, stop: () => controller.abort()};
}
