import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";
import { getEnv } from "@/server/env";
import { pgConnectionString } from "@/lib/db/pg-connection-string.mjs";

/** The backoffice's own database. Klecx's database is never reached from here (guide A1). */
const make = () =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString: pgConnectionString(getEnv().DATABASE_URL), max: 5 }) });

const g = globalThis as unknown as { __backofficeDb?: PrismaClient };

export const db = g.__backofficeDb ?? make();
if (process.env.NODE_ENV !== "production") g.__backofficeDb = db;

export type Db = typeof db;
