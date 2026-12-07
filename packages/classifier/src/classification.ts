import { Schema } from 'effect';

export type Classification =
  | { readonly kind: 'vacancy' }
  | {
      readonly kind: 'not_vacancy';
      readonly reason: 'trash';
      readonly note: string;
    };

export const ModelAnswer = Schema.Struct({
  verdict: Schema.Literals(['vacancy', 'not_vacancy']).annotate({
    description:
      'vacancy — пост нанимает хотя бы на одну конкретную роль; иначе not_vacancy',
  }),
  note: Schema.String.annotate({
    description:
      'Для not_vacancy — одно-два предложения на русском: что это за пост и почему он не вакансия. Для vacancy — пустая строка',
  }),
});
