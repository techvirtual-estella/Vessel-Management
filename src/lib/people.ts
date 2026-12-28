import "server-only";
import { prisma } from "./prisma";

export type UserOption = {
  id: string;
  name: string;
  role: string;
};

/** Active users that can be assigned as owners of records or tasks. */
export async function getActiveUserOptions(): Promise<UserOption[]> {
  return prisma.user.findMany({
    where: { active: true },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  });
}
