/** In-memory Storage implementation with an optional quota, for tests. */
export class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  constructor(private readonly quotaChars = Number.POSITIVE_INFINITY) {}

  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    let total = 0;
    for (const [k, v] of this.data) if (k !== key) total += k.length + v.length;
    if (total + key.length + value.length > this.quotaChars) {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    }
    this.data.set(key, String(value));
  }
}
