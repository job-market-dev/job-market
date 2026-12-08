export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] !== 'nodejs') return;
  const { registerRequestLogging } = await import('./request-logging.ts');
  registerRequestLogging();
}
