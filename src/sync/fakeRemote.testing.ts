// An in-memory account for sync tests. Records written straight to it play the
// part of another device.
import type { SyncKind } from '../types';
import type { Remote, RemoteDoc, RemoteWrite } from './remote';

export class FakeRemote implements Remote {
  docs = new Map<string, RemoteDoc>();
  clock = 1_000;
  writes: RemoteWrite[] = [];

  async write(writes: RemoteWrite[]) {
    for (const w of writes) {
      this.writes.push(w);
      this.docs.set(`${w.kind}/${w.key}`, {
        ...w,
        serverUpdatedAt: ++this.clock,
      });
    }
  }
  async readSince(kind: SyncKind, since: number) {
    return [...this.docs.values()].filter(
      (d) => d.kind === kind && d.serverUpdatedAt >= since,
    );
  }
  /** A change made on another device. */
  inject(
    kind: SyncKind,
    key: string,
    record: object | null,
    updatedAt: number,
  ) {
    void this.write([
      {
        kind,
        key,
        payload: record ? JSON.stringify(record) : null,
        deleted: record === null,
        updatedAt,
      },
    ]);
  }
  async deleteAll() {
    if (this.failDelete) throw new Error('offline');
    const n = this.docs.size;
    this.docs.clear();
    return n;
  }
  /** Make deleteAll fail, as when offline. */
  failDelete = false;
  get(kind: SyncKind, key: string) {
    const d = this.docs.get(`${kind}/${key}`);
    return d?.payload ? JSON.parse(d.payload) : d;
  }
}
