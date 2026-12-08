DELETE FROM "publications"
  WHERE ("status" = 'not_vacancy' AND "not_vacancy_reason" = 'empty')
    OR ("status" = 'duplicate' AND "duplicate_of_id" IN (
      SELECT "id" FROM "publications"
        WHERE "status" = 'not_vacancy' AND "not_vacancy_reason" = 'empty'
    ));
