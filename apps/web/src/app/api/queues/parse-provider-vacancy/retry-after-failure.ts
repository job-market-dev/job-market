const MAX_DELIVERIES = 6;
const FIRST_RETRY_SECONDS = 60;

export function retryAfterFailure(
  _error: unknown,
  { deliveryCount }: { readonly deliveryCount: number },
) {
  if (deliveryCount >= MAX_DELIVERIES) return { acknowledge: true } as const;
  return { afterSeconds: FIRST_RETRY_SECONDS * 2 ** (deliveryCount - 1) };
}
