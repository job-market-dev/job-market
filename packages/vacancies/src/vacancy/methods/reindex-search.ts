import { Db, vacancies, vacancySkills } from '@job-market/database';
import { asc, eq } from 'drizzle-orm';
import { Effect } from 'effect';

import { searchVectorOf } from '../internal/new-vacancy.ts';

export const reindexSearch = Effect.gen(function* () {
  const db = yield* Db;
  return Effect.fn('Vacancies.reindexSearch')(function* (
    vacancyId: string,
    sourceDescription: string,
  ) {
    const [[vacancy], skills] = yield* Effect.all(
      [
        db
          .select({
            title: vacancies.title,
            company: vacancies.company,
            summary: vacancies.summary,
            responsibilities: vacancies.responsibilities,
            requirements: vacancies.requirements,
            benefits: vacancies.benefits,
          })
          .from(vacancies)
          .where(eq(vacancies.id, vacancyId)),
        db
          .select({ raw: vacancySkills.raw })
          .from(vacancySkills)
          .where(eq(vacancySkills.vacancyId, vacancyId))
          .orderBy(asc(vacancySkills.position)),
      ],
      { concurrency: 'unbounded' },
    );
    if (vacancy === undefined) return;
    yield* db
      .update(vacancies)
      .set({
        searchVector: searchVectorOf({
          ...vacancy,
          skills: skills.map(({ raw }) => raw),
          sourceDescription,
        }),
        updatedAt: vacancies.updatedAt,
      })
      .where(eq(vacancies.id, vacancyId));
  });
});
