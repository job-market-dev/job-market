export const TRIAL_LIMIT = 30;

export const PROMPT_PLACEHOLDERS = ['{{issue}}', '{{instruction}}'] as const;

const CONFIG_NAME = /^[a-z0-9][a-z0-9-]*$/u;

export function isConfigName(name: string): boolean {
  return CONFIG_NAME.test(name);
}

export function missingPlaceholders(prompt: string): readonly string[] {
  return PROMPT_PLACEHOLDERS.filter(
    (placeholder) => !prompt.includes(placeholder),
  );
}
