import { poolRows } from './pool.ts';

const Context = {
  Service: () => (_key: string) => class {},
};

export class Db extends Context.Service()('Db') {
  rows(): readonly string[] {
    return poolRows();
  }
}
