import { eq, user, type Database } from "@twiggy/database";

// All changes that affect one checkout take the same lock first. A stable parent
// row also serializes the very first cart creation, across processes.
export async function lockUser(db: Database, userId: string) {
  await db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("no key update");
}

export function serialized<Args extends unknown[], Result>(
  operation: (db: Database, userId: string, ...args: Args) => Promise<Result>,
) {
  return (db: Database, userId: string, ...args: Args): Promise<Result> =>
    db.transaction(async (tx) => {
      await lockUser(tx, userId);
      return operation(tx, userId, ...args);
    });
}
