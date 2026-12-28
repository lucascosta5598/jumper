import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';
import { checkIntegrity, migrate } from './migrations';
export type JumperDb=LibSQLDatabase<typeof schema>;
export async function openDatabase(filePath:string):Promise<{db:JumperDb;client:Client}>{const client=createClient({url:`file:${filePath}`});await migrate(client);const integrity=await checkIntegrity(client);if(!integrity.ok){client.close();throw new Error(`Falha de integridade do banco: ${integrity.details.join(', ')}`)}return{db:drizzle(client,{schema}),client}}
