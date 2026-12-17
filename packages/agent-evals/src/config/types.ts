import type { EvalConfigSettings } from './schemas.ts';

export type StoredConfig = {
  readonly name: string;
  readonly description: string;
  readonly basedOn: string | null;
  readonly settings: EvalConfigSettings;
  readonly updatedAt: Date;
};
