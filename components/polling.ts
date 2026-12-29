// Scheduling hints only. No permissions or user data are cached.
let mode = 0;
export function setMode(value: number) {
  if ([0, 60, 75, 85, 95].includes(value)) mode = value;
}
export function observe(response: Response) {
  const header = response.headers.get("X-Laia-Mode");
  if (header !== null) setMode(Number(header));
}
export function poll(callback: () => void, normal: number, secondary = false) {
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    const delay =
      mode >= 95 ? 900000 : mode >= 85 ? 300000 : mode >= 75 ? 120000 : normal;
    timer = setTimeout(
      () => {
        if (!document.hidden && !(secondary && mode >= 95)) callback();
        schedule();
      },
      Math.max(normal, delay),
    );
  }
  schedule();
  return () => clearTimeout(timer);
}
