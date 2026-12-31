/** An in-memory stand-in for the Firestore calls the ingestion repository makes. */
type Stored = Record<string, unknown>;

class FakeSnapshot {
  constructor(
    readonly id: string,
    private readonly value: Stored | undefined,
    readonly ref?: FakeReference
  ) {}
  get exists() { return this.value !== undefined; }
  data(): Stored { return this.value ?? {}; }
}

class FakeReference {
  constructor(readonly db: FakeFirestore, readonly path: string) {}
  get id() { return this.path.split("/").at(-1)!; }
  collection(name: string) { return new FakeCollection(this.db, `${this.path}/${name}`); }
  get() { return Promise.resolve(new FakeSnapshot(this.id, this.db.read(this.path))); }
  set(value: Stored, options?: { merge?: boolean }) { this.db.write(this.path, value, options?.merge); return Promise.resolve(); }
  delete() { this.db.documents.delete(this.path); return Promise.resolve(); }
}

class FakeCollection {
  constructor(private readonly db: FakeFirestore, private readonly path: string) {}
  doc(id: string) { return new FakeReference(this.db, `${this.path}/${id}`); }
  where(field: string, operator: string, value: unknown) {
    return new FakeQuery(() => this.docs(), []).where(field, operator, value);
  }
  async get() { return { docs: this.docs() }; }
  private docs() {
    const prefix = `${this.path}/`;
    return [...this.db.documents.entries()]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/"))
      .map(([path, value]) => new FakeSnapshot(
        path.slice(prefix.length), value, new FakeReference(this.db, path)
      ));
  }
}

/** Dates and Timestamps compare by instant, as Firestore compares them. */
function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  return value;
}

class FakeQuery {
  constructor(
    private readonly source: () => FakeSnapshot[],
    private readonly filters: Array<(document: FakeSnapshot) => boolean>
  ) {}
  where(field: string, operator: string, value: unknown): FakeQuery {
    const expected = comparable(value);
    return new FakeQuery(this.source, [...this.filters, (document) => {
      const actual = comparable(document.data()[field]);
      if (operator === "==") return actual === expected;
      // Firestore range filters only match values of the same type.
      if (typeof actual !== "number" || typeof expected !== "number") return false;
      switch (operator) {
        case ">=": return actual >= expected;
        case ">": return actual > expected;
        case "<=": return actual <= expected;
        case "<": return actual < expected;
        default: throw new Error(`FakeFirestore does not support the ${operator} operator`);
      }
    }]);
  }
  async get() {
    return { docs: this.source().filter((document) => this.filters.every((matches) => matches(document))) };
  }
}

class FakeBatch {
  protected writes: Array<() => void> = [];
  set(reference: FakeReference, value: Stored, options?: { merge?: boolean }) {
    this.writes.push(() => reference.set(value, options));
    return this;
  }
  async commit() { this.writes.forEach((write) => write()); }
}

class FakeTransaction extends FakeBatch {
  get(reference: FakeReference) { return reference.get(); }
  delete(reference: FakeReference) { this.writes.push(() => reference.db.documents.delete(reference.path)); return this; }
}

export class FakeFirestore {
  documents = new Map<string, Stored>();
  private transactionTail = Promise.resolve();
  collection(name: string) { return new FakeCollection(this, name); }
  collectionGroup(name: string) {
    return {
      get: async () => ({
        docs: [...this.documents.entries()]
          .filter(([path]) => path.split("/").at(-2) === name)
          .map(([path, value]) => new FakeSnapshot(path.split("/").at(-1)!, value, new FakeReference(this, path))),
      }),
    };
  }
  async recursiveDelete(reference: FakeReference) {
    for (const path of [...this.documents.keys()]) {
      if (path === reference.path || path.startsWith(`${reference.path}/`)) this.documents.delete(path);
    }
  }
  batch() { return new FakeBatch(); }
  runTransaction<T>(fn: (transaction: FakeTransaction) => Promise<T>) {
    const run = this.transactionTail.then(async () => {
      const transaction = new FakeTransaction();
      const result = await fn(transaction);
      await transaction.commit();
      return result;
    });
    this.transactionTail = run.then(() => undefined, () => undefined);
    return run;
  }
  read(path: string) { return this.documents.get(path); }
  write(path: string, value: Stored, merge = false) {
    this.documents.set(path, merge ? { ...(this.documents.get(path) ?? {}), ...value } : value);
  }
  seed(path: string, value: Stored | object) { this.write(path, value as Stored); }
  documentsIn(collection: string) {
    const prefix = `${collection}/`;
    return [...this.documents.entries()].filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/"));
  }
}
