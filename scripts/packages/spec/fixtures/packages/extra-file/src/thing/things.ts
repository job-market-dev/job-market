export class Things extends Context.Service<Things>()('Things', { make: Effect.all({ get }) }) {}
