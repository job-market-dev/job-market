WITH company AS (
  INSERT INTO companies (name) VALUES ('Ramp') RETURNING id
)
INSERT INTO api_boards.boards (provider, url, name, company_id)
SELECT 'ashby', 'https://jobs.ashbyhq.com/ramp', 'Ramp', id FROM company;
