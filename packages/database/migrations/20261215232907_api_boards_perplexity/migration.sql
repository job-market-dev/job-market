WITH company AS (
  INSERT INTO companies (name) VALUES ('Perplexity') RETURNING id
)
INSERT INTO api_boards.boards (provider, url, name, company_id)
SELECT 'ashby', 'https://jobs.ashbyhq.com/perplexity', 'Perplexity', id FROM company;
