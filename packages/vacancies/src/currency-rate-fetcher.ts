import { Context, Effect, Layer, Schema } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

const CURRENCY_API_URL =
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';

const REQUEST_TIMEOUT = '30 seconds';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

const CURRENCY_API_CODE = /^[a-z]{3}$/u;

const isoDate = Schema.String.check(
  Schema.makeFilter((date: string) => ISO_DATE.test(date), {
    message: 'Дата не в формате YYYY-MM-DD',
  }),
);

const CurrencyApiResponse = Schema.Struct({
  date: isoDate,
  usd: Schema.Record(Schema.String, Schema.Number),
});

type UsdRate = {
  readonly currency: string;
  readonly usdRate: number;
};

type UsdRates = {
  readonly date: string;
  readonly rates: readonly UsdRate[];
};

function usdRatesOf(response: typeof CurrencyApiResponse.Type): UsdRates {
  const rates = Object.entries(response.usd)
    .filter(
      ([code, perUsd]) =>
        CURRENCY_API_CODE.test(code) && Number.isFinite(perUsd) && perUsd > 0,
    )
    .map(([code, perUsd]) => ({
      currency: code.toUpperCase(),
      usdRate: 1 / perUsd,
    }));
  return { date: response.date, rates };
}

export class CurrencyRateFetcher extends Context.Service<CurrencyRateFetcher>()(
  '@job-market/vacancies/CurrencyRateFetcher',
  {
    make: Effect.gen(function* () {
      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.filterStatusOk,
      );

      const fetchUsdRates = Effect.fn('CurrencyRateFetcher.fetchUsdRates')(
        function* () {
          return yield* client.get(CURRENCY_API_URL).pipe(
            Effect.flatMap((response) => response.json),
            Effect.flatMap(Schema.decodeUnknownEffect(CurrencyApiResponse)),
            Effect.map(usdRatesOf),
            Effect.timeout(REQUEST_TIMEOUT),
          );
        },
      );

      return { fetchUsdRates };
    }),
  },
) {
  static readonly layerWithoutDependencies = Layer.effect(this, this.make);

  static readonly layer = this.layerWithoutDependencies.pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}
