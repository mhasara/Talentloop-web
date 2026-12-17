/** Read the deliberately safe error body returned by an Edge Function. */
export async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  const context = error && typeof error === 'object' && 'context' in error ? error.context : null;
  if (context instanceof Response) {
    try {
      const body: unknown = await context.clone().json();
      if (body && typeof body === 'object' && 'error' in body
        && typeof body.error === 'string' && body.error.trim()) return body.error.slice(0, 200);
    } catch { /* The response has no JSON error body. */ }
  }
  return fallback;
}
