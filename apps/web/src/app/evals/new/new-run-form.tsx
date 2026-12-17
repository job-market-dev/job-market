'use client';

import { AgentEvals } from '@job-market/agent-evals/client';
import {
  Alert,
  Button,
  Group,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useCallback, useMemo, useState, useTransition } from 'react';
import type { ChangeEvent, Dispatch, ReactNode, SetStateAction } from 'react';

import { usd } from '../evals-format.ts';
import { startRun } from './actions.ts';
import { ConfigPicker, TaskPicker } from './new-run-pickers.tsx';
import type { ConfigOption } from './new-run-pickers.tsx';

type NewRunFormProps = Readonly<{
  tasks: readonly AgentEvals.EvalTask[];
  configs: readonly ConfigOption[];
}>;

const REPEAT_OPTIONS = Array.from(
  { length: AgentEvals.MAX_REPEATS },
  (_, index) => String(index + 1),
);

const SETTINGS_COLS = { base: 1, md: 2 };

function useListToggle(
  set: Dispatch<SetStateAction<readonly string[]>>,
): (value: string, on: boolean) => void {
  return useCallback(
    (value: string, on: boolean) => {
      set((list) =>
        on ? [...list, value] : list.filter((item) => item !== value),
      );
    },
    [set],
  );
}

function CostAlert({
  tasks,
  chosenTasks,
  configs,
  repeats,
}: Readonly<{
  tasks: readonly AgentEvals.EvalTask[];
  chosenTasks: readonly string[];
  configs: number;
  repeats: number;
}>): ReactNode {
  const trials = AgentEvals.trialCount({
    tasks: chosenTasks,
    configs: Array.from({ length: configs }),
    repeats,
  });
  const timeout = Math.max(
    0,
    ...tasks
      .filter((task) => chosenTasks.includes(task.id))
      .map((task) => task.timeoutMinutes),
  );
  return (
    <Alert
      color={trials > AgentEvals.TRIAL_LIMIT ? 'red' : 'blue'}
      variant="light"
    >
      <Stack gap="xs">
        <Text>
          {chosenTasks.length} задач × {configs} конфигов × {repeats} повторов ={' '}
          <b>{trials} попыток</b> (лимит {AgentEvals.TRIAL_LIMIT}).
        </Text>
        <Text size="sm">
          Примерно {usd(trials * AgentEvals.DEFAULT_TRIAL_COST_USD)} подписки.
          Попытки идут по 10 сразу, каждая — до {timeout} мин агента плюс тесты
          и судья.
        </Text>
      </Stack>
    </Alert>
  );
}

function useStartRun(): Readonly<{
  pending: boolean;
  error: string | null;
  submit: (request: Parameters<typeof startRun>[0]) => void;
}> {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const submit = useCallback((request: Parameters<typeof startRun>[0]) => {
    setError(null);
    startTransition(async () => {
      const state = await startRun(request);
      if (state !== undefined) setError(state.error);
    });
  }, []);
  return { pending, error, submit };
}

export function NewRunForm({ tasks, configs }: NewRunFormProps): ReactNode {
  const [goal, setGoal] = useState('');
  const [chosenTasks, setChosenTasks] = useState<readonly string[]>([]);
  const [chosenConfigs, setChosenConfigs] = useState<readonly string[]>(() =>
    configs.some((config) => config.name === 'current') ? ['current'] : [],
  );
  const [baseline, setBaseline] = useState<string | null>(null);
  const [repeats, setRepeats] = useState('1');
  const { pending, error, submit } = useStartRun();
  const toggleTask = useListToggle(setChosenTasks);
  const toggleConfig = useListToggle(setChosenConfigs);
  const changeGoal = useCallback((event: ChangeEvent<HTMLTextAreaElement>) => {
    setGoal(event.currentTarget.value);
  }, []);
  const baselineOptions = useMemo(() => [...chosenConfigs], [chosenConfigs]);
  const effectiveBaseline =
    baseline !== null && chosenConfigs.includes(baseline)
      ? baseline
      : (chosenConfigs[0] ?? null);
  const trials = AgentEvals.trialCount({
    tasks: chosenTasks,
    configs: chosenConfigs,
    repeats: Number(repeats),
  });
  const start = useCallback(() => {
    submit({
      goal,
      tasks: chosenTasks,
      configs: chosenConfigs,
      repeats: Number(repeats),
      baselineConfig: effectiveBaseline,
    });
  }, [submit, goal, chosenTasks, chosenConfigs, repeats, effectiveBaseline]);
  return (
    <Stack gap="xl">
      <Textarea
        label="Что проверяем"
        description="Одной-двумя фразами: какой вопрос должен решить этот прогон. Видно в списке прогонов."
        placeholder="Помогает ли новый раздел AGENTS.md про сервисы на задаче 138"
        autosize
        minRows={2}
        value={goal}
        onChange={changeGoal}
      />
      <TaskPicker tasks={tasks} chosen={chosenTasks} onToggle={toggleTask} />
      <ConfigPicker
        configs={configs}
        chosen={chosenConfigs}
        onToggle={toggleConfig}
      />
      <SimpleGrid cols={SETTINGS_COLS}>
        <Select
          label="С чем сравнивать"
          description="Базовый конфиг: у остальных на странице прогона будет разница с ним."
          data={baselineOptions}
          value={effectiveBaseline}
          onChange={setBaseline}
          disabled={chosenConfigs.length < 2}
        />
        <Stack gap="xs">
          <Text size="sm" fw={500}>
            Повторов каждого сочетания
          </Text>
          <Text size="xs" c="dimmed">
            Агент каждый раз решает по-разному: 3 повтора показывают разброс.
          </Text>
          <SegmentedControl
            data={REPEAT_OPTIONS}
            value={repeats}
            onChange={setRepeats}
          />
        </Stack>
      </SimpleGrid>
      <CostAlert
        tasks={tasks}
        chosenTasks={chosenTasks}
        configs={chosenConfigs.length}
        repeats={Number(repeats)}
      />
      {error === null ? null : (
        <Alert color="red" title="Прогон не создан">
          {error}
        </Alert>
      )}
      <Group>
        <Button
          size="md"
          onClick={start}
          loading={pending}
          disabled={trials === 0 || trials > AgentEvals.TRIAL_LIMIT}
        >
          Запустить
        </Button>
      </Group>
    </Stack>
  );
}
