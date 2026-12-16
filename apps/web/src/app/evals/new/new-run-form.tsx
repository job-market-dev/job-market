'use client';

import { TRIAL_LIMIT } from '@job-market/evals/config-rules';
import {
  Alert,
  Button,
  Checkbox,
  CheckboxGroup,
  Group,
  NumberInput,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import {
  useActionState,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { launchRun, type ActionState } from '../actions.ts';

const COST_PER_TRIAL = 2;
const MINUTES_PER_TRIAL = 6;
const START_MINUTES = 5;
const PARALLEL = 10;

type NewRunTask = { readonly id: string; readonly title: string };

type NewRunConfig = {
  readonly name: string;
  readonly description: string;
  readonly model: string;
};

type NewRunFormProps = Readonly<{
  tasks: readonly NewRunTask[];
  configs: readonly NewRunConfig[];
  branches: string[];
  running: boolean;
}>;

function Hidden({
  name,
  values,
}: Readonly<{ name: string; values: readonly string[] }>): ReactNode {
  return values.map((value) => (
    <input key={value} type="hidden" name={name} value={value} />
  ));
}

function estimate(total: number): string {
  if (total > TRIAL_LIMIT)
    return `Больше лимита ${TRIAL_LIMIT}. Убери задачи, конфиги или повторы.`;
  const minutes =
    Math.ceil(total / PARALLEL) * MINUTES_PER_TRIAL + START_MINUTES;
  const cost = total * COST_PER_TRIAL;
  return `Примерно ${cost} $ лимита подписки и ${minutes} минут: до ${PARALLEL} попыток идут одновременно.`;
}

function TaskPicker({
  tasks,
  value,
  onChange,
}: Readonly<{
  tasks: readonly NewRunTask[];
  value: string[];
  onChange: (value: string[]) => void;
}>): ReactNode {
  const selectAll = useCallback(() => {
    onChange(tasks.map((task) => task.id));
  }, [onChange, tasks]);
  return (
    <Stack gap="xs">
      <CheckboxGroup
        label="Задачи"
        description="Смерженные задачи: агент решает их заново с нуля"
        value={value}
        onChange={onChange}
      >
        <Stack gap="xs" mt="xs">
          {tasks.map((task) => (
            <Checkbox
              key={task.id}
              value={task.id}
              label={`${task.id} · ${task.title}`}
            />
          ))}
        </Stack>
      </CheckboxGroup>
      <Group gap="xs">
        <Button size="compact-xs" variant="light" onClick={selectAll}>
          все задачи
        </Button>
      </Group>
    </Stack>
  );
}

function ConfigPicker({
  configs,
  value,
  onChange,
}: Readonly<{
  configs: readonly NewRunConfig[];
  value: string[];
  onChange: (value: string[]) => void;
}>): ReactNode {
  return (
    <CheckboxGroup
      label="Конфиги"
      description="Настройки агента из базы. Подробно — на странице «Конфиги»"
      value={value}
      onChange={onChange}
    >
      <Stack gap="xs" mt="xs">
        {configs.map((config) => (
          <Checkbox
            key={config.name}
            value={config.name}
            label={`${config.name} — ${config.description} (${config.model})`}
          />
        ))}
      </Stack>
    </CheckboxGroup>
  );
}

function RepeatsAndBranch({
  branches,
  repeats,
  branch,
  onRepeats,
  onBranch,
}: Readonly<{
  branches: string[];
  repeats: number;
  branch: string;
  onRepeats: (value: number) => void;
  onBranch: (value: string) => void;
}>): ReactNode {
  const changeRepeats = useCallback(
    (value: number | string) => {
      onRepeats(Number(value) || 1);
    },
    [onRepeats],
  );
  const changeBranch = useCallback(
    (value: string | null) => {
      onBranch(value ?? 'main');
    },
    [onBranch],
  );
  return (
    <Group grow align="flex-start">
      <NumberInput
        label="Повторов"
        description="Агент непостоянен: одну задачу стоит решить 2–3 раза"
        min={1}
        max={5}
        value={repeats}
        onChange={changeRepeats}
      />
      <Select
        label="Ветка"
        description="Её workflow запустится; AGENTS.md и skills «как в main» берутся из неё"
        data={branches}
        value={branch}
        onChange={changeBranch}
        searchable
      />
    </Group>
  );
}

export function NewRunForm({
  tasks: taskOptions,
  configs: configOptions,
  branches,
  running,
}: NewRunFormProps): ReactNode {
  const [state, action, pending] = useActionState<ActionState, FormData>(
    launchRun,
    { error: undefined },
  );
  const [tasks, setTasks] = useState<string[]>([]);
  const [configs, setConfigs] = useState<string[]>([]);
  const [repeats, setRepeats] = useState(1);
  const [branch, setBranch] = useState('main');
  const total = useMemo(
    () => tasks.length * configs.length * repeats,
    [tasks, configs, repeats],
  );
  return (
    <form action={action}>
      <Hidden name="tasks" values={tasks} />
      <Hidden name="configs" values={configs} />
      <input type="hidden" name="repeats" value={repeats} />
      <input type="hidden" name="branch" value={branch} />
      <Stack maw="var(--mantine-breakpoint-sm)">
        <TaskPicker tasks={taskOptions} value={tasks} onChange={setTasks} />
        <ConfigPicker
          configs={configOptions}
          value={configs}
          onChange={setConfigs}
        />
        <RepeatsAndBranch
          branches={branches}
          repeats={repeats}
          branch={branch}
          onRepeats={setRepeats}
          onBranch={setBranch}
        />
        <Alert
          color={total > TRIAL_LIMIT ? 'red' : 'blue'}
          title={`${total} попыток`}
        >
          {estimate(total)}
        </Alert>
        {running && (
          <Alert color="yellow">
            Сейчас идёт другой прогон. Новый можно запустить, когда он
            закончится или его остановят.
          </Alert>
        )}
        {state.error !== undefined && (
          <Alert color="red" role="alert">
            {state.error}
          </Alert>
        )}
        <Group>
          <Button
            type="submit"
            loading={pending}
            disabled={total === 0 || total > TRIAL_LIMIT || running}
          >
            Запустить {total} попыток
          </Button>
          <Text size="xs" c="dimmed">
            Остановить можно в любой момент на странице прогона.
          </Text>
        </Group>
      </Stack>
    </form>
  );
}
