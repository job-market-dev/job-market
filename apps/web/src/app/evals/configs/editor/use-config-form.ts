'use client';

import type { AgentEvals } from '@job-market/agent-evals/client';
import { useCallback, useState, useTransition } from 'react';

import { saveConfig } from '../actions.ts';
import type { SaveMode } from '../actions.ts';

export type Settings = AgentEvals.EvalConfigSettings;

export type UpdateSettings = (patch: Partial<Settings>) => void;

type FormInit = Readonly<{
  mode: SaveMode;
  name: string;
  description: string;
  basedOn: string | null;
  settings: Settings;
}>;

export function useConfigForm(init: FormInit) {
  const [name, setName] = useState(init.name);
  const [description, setDescription] = useState(init.description);
  const [settings, setSettings] = useState<Settings>(init.settings);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const update = useCallback<UpdateSettings>((patch) => {
    setSettings((current) => Object.assign({}, current, patch));
  }, []);
  const save = useCallback(() => {
    setError(null);
    startTransition(async () => {
      const state = await saveConfig(init.mode, {
        name,
        description,
        basedOn: init.basedOn,
        settings,
      });
      if (state !== undefined) setError(state.error);
    });
  }, [init.mode, init.basedOn, name, description, settings]);
  return {
    name,
    setName,
    description,
    setDescription,
    settings,
    update,
    error,
    pending,
    save,
  };
}
