// One short pause for a selected photo on HTTP 503. Respect a longer server
// delay by returning the error instead of holding the user's request open.
export function geminiRetryAt(response: Response) {
  const now = Date.now();
  const hint = response.headers.get("retry-after");
  const requested = !hint ? now : /^\d+$/.test(hint) ? now + Number(hint) * 1000 : Date.parse(hint);
  return Math.max(Number.isNaN(requested) ? now : requested, now + 1000 + Math.floor(Math.random() * 500));
}

export function retryWaitMs(retryAt: number, deadline: number) {
  const now = Date.now();
  const delay = Math.max(0, retryAt - now);
  return delay <= 5000 && deadline - now >= delay + 5000 ? delay : null;
}
