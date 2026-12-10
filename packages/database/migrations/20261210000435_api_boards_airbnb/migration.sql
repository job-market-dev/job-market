WITH company AS (
  INSERT INTO companies (name) VALUES ('Airbnb') RETURNING id
)
INSERT INTO api_boards.boards (provider, url, name, company_id)
SELECT 'greenhouse', 'https://boards.greenhouse.io/airbnb', 'Airbnb', id FROM company;
