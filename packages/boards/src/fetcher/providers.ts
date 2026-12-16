import type { Board } from '@job-market/database';

import { fetchAshbyVacancies } from './ashby.ts';
import { fetchGreenhouseVacancies } from './greenhouse.ts';

const PROVIDERS = {
  greenhouse: fetchGreenhouseVacancies,
  ashby: fetchAshbyVacancies,
} satisfies Record<Board['provider'], unknown>;

export function fetchBoardVacancies(board: Pick<Board, 'provider' | 'url'>) {
  return PROVIDERS[board.provider](board.url);
}
