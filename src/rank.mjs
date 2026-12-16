const STOP = new Set(['de','da','do','das','dos','a','o','as','os','e','em','um','uma','para','com','por','na','no','que','the','an','of','and','to','for','in','on','with','is','or','at','by']);

export const tokenize = (s) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));

// light stemming so "serifada"/"serif", "fonts"/"font" meet
const stem = (t) => (t.length > 4 ? t.replace(/(ada|ado|as|os|es|s)$/, '') : t.replace(/s$/, ''));
const match = (q, t) => q === t || (q.length >= 4 && (t.startsWith(q) || q.startsWith(t) && t.length >= 4));

const FIELDS = [['tags', 5], ['name', 3], ['description', 1], ['category', 0.5]];

export function rank(sources, query, { kinds, access, limit = 5 } = {}) {
  const qs = [...new Set(tokenize(query).map(stem))];
  if (!qs.length) return [];
  const hits = [];
  for (const s of sources) {
    if (kinds?.length && !kinds.includes(s.kind)) continue;
    if (access?.length && !access.includes(s.access)) continue;
    const fields = {
      tags: s.tags.flatMap(tokenize), name: tokenize(s.name),
      description: tokenize(s.description), category: tokenize(s.category + ' ' + s.categoryDescription),
    };
    // a term found in several fields (tags and name: "navbar gallery") marks a specialist source
    const best = {};
    for (const q of qs) for (const [f, w] of FIELDS)
      if (fields[f].some((t) => match(q, stem(t)))) best[q] = (best[q] ?? 0) + w;
    if (Object.keys(best).length) hits.push({ s, best });
  }
  // rare terms ("navbar") outweigh common ones ("react") shared by many sources
  const idf = Object.fromEntries(qs.map((q) => [q, Math.log(1 + hits.length / (hits.filter((h) => h.best[q]).length || 1))]));
  return hits.map(({ s, best }) => ({ id: s.id, name: s.name, url: s.url, kind: s.kind, access: s.access,
    hasSearch: !!s.search, score: +Object.entries(best).reduce((a, [q, w]) => a + w * idf[q], 0).toFixed(2),
    matched: Object.keys(best) }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
}
