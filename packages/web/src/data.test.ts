import { expect, it } from "vitest";
import * as api from "./data";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

it("encodes file targets and rejects mismatched snapshots", async () => {
  const node = { filePath: "a #&.ts", reviewKey: "v1" };
  expect(api.fileUrl(node, "split")).toBe("/api/file?path=a+%23%26.ts&mode=diff");
  expect(api.fileUrl(node, "full")).toContain("mode=full");
  expect(() => api.verify(node, { ...node, reviewKey: "v2" })).toThrow();
  expect(() => api.verify(node, node)).not.toThrow();
});
it("coalesces notifications, skips obsolete results, recovers and cancels outstanding work", async () => {
  const values: number[] = [];
  const requests: ReturnType<typeof deferred<number>>[] = [];
  let errors = 0;
  const stream = api.refresh(
    () => {
      const next = deferred<number>();
      requests.push(next);
      return next.promise;
    },
    (v: number) => values.push(v),
    () => errors++,
  );
  stream.run();
  stream.run();
  stream.run();
  expect(requests).toHaveLength(1);
  requests[0]?.resolve(1);
  await expect.poll(() => requests.length).toBe(2);
  expect(values).toEqual([]);
  requests[1]?.reject(new Error());
  await expect.poll(() => errors).toBe(1);
  stream.run();
  requests[2]?.resolve(3);
  await expect.poll(() => values).toEqual([3]);
  stream.run();
  stream.stop();
  requests[3]?.resolve(4);
  await requests[3]?.promise;
  expect(values).toEqual([3]);
});
it("never publishes late file data after switching files", async () => {
  const a = deferred<string>();
  const b = deferred<string>();
  const files: string[] = [];
  const open = (p: Promise<string>) =>
    api.load(
      () => p,
      (v) => files.push(v),
      () => files.push("error"),
    );
  const cancel = open(a.promise);
  cancel();
  open(b.promise);
  b.resolve("new");
  a.resolve("old");
  await Promise.all([a.promise, b.promise]);
  expect(files).toEqual(["new"]);
});
it("reports clipboard denial and selects a manual fallback", async () => {
  let copied = "";
  let selected = false;
  const fallback = () => {
    selected = true;
  };
  expect(
    await api.copy(
      "graph",
      async (text) => {
        copied = text;
      },
      fallback,
    ),
  ).toBe(true);
  expect(copied).toBe("graph");
  expect(
    await api.copy(
      "graph",
      async () => {
        throw Error();
      },
      fallback,
    ),
  ).toBe(false);
  expect(selected).toBe(true);
});
