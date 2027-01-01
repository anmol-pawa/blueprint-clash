/** A small inverted index with BM25 ranking (CURRICULUM H13), for the cards on search. Words are split at non-letters. */
const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export class InvertedIndex {
  /** word -> document -> how often */
  readonly postings = new Map<string, Map<number, number>>();
  private lengths: number[] = [];
  constructor(docs: readonly string[]) {
    docs.forEach((d, i) => {
      const ws = words(d);
      this.lengths.push(ws.length);
      for (const w of ws) {
        const list = this.postings.get(w) ?? new Map<number, number>();
        list.set(i, (list.get(i) ?? 0) + 1);
        this.postings.set(w, list);
      }
    });
  }
  /** Documents that hold all the words. */
  all(query: string): number[] {
    const lists = words(query).map((w) => this.postings.get(w) ?? new Map<number, number>());
    if (!lists.length) return [];
    return [...lists.reduce((a, b) => (b.size < a.size ? b : a)).keys()].filter((d) => lists.every((l) => l.has(d))).sort((a, b) => a - b);
  }
  /** BM25 with the usual k1 = 1.2 and b = 0.75: rare words weigh more, repeats less and less, long texts are marked down. */
  rank(query: string): { doc: number; score: number }[] {
    const n = this.lengths.length, mean = this.lengths.reduce((a, b) => a + b, 0) / n, scores = new Map<number, number>();
    for (const w of words(query)) {
      const list = this.postings.get(w);
      if (!list) continue;
      const idf = Math.log(1 + (n - list.size + 0.5) / (list.size + 0.5));
      for (const [d, f] of list) scores.set(d, (scores.get(d) ?? 0) + (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * this.lengths[d]) / mean)));
    }
    return [...scores].map(([doc, score]) => ({ doc, score })).sort((a, b) => b.score - a.score || a.doc - b.doc);
  }
}
