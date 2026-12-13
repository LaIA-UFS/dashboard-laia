export function acceptable(password: string, name: string) {
  const simple = (s: string) =>
    s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const p = simple(password);
  return (
    password.trim().length >= 8 &&
    password.length <= 256 &&
    !/(senha|password|qwerty|123456|abcdef|laia|admin|^(..?.?.?)\1+$)/i.test(
      p,
    ) &&
    new Set(p).size >= 6 &&
    !simple(name)
      .split(/\s+/)
      .some((w) => w.length >= 3 && p.includes(w))
  );
}
