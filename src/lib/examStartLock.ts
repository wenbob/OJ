// App Router can bundle save, submit and login into separate modules.
const runtime = globalThis as typeof globalThis & { ojExamRecordTails?: Map<number, Promise<void>> };
const tails = runtime.ojExamRecordTails ??= new Map<number, Promise<void>>();

export async function runExamRecordSerialized<T>(
  userId: number,
  task: () => Promise<T>,
) {
  const previous = tails.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  tails.set(userId, current);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (tails.get(userId) === current) tails.delete(userId);
  }
}

export function clearExamRecordLocks() {
  tails.clear();
}
