export function pageHref(query: string, page: number): string {
  const parts = [query, page > 1 ? `page=${page}` : ''];
  return `?${parts.filter((part) => part !== '').join('&')}`;
}
