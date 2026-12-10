import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

const globalForPrisma=global as unknown as {prisma:PrismaClient};
// Missing configuration must not fall back to a libpq-selected local database.
const url=process.env.DATABASE_URL??'postgresql://unconfigured.invalid/unconfigured';
let schema:string;
try{const parsed=new URL(url);if(!['postgresql:','postgres:'].includes(parsed.protocol))throw new Error();schema=parsed.searchParams.get('schema')??'public';}
catch{throw new Error('Invalid database connection configuration');}
const adapter=new PrismaPg({connectionString:url,max:10,connectionTimeoutMillis:5000,idleTimeoutMillis:30000},{schema});
export const prisma=globalForPrisma.prisma??new PrismaClient({adapter,log:[]});
if(process.env.NODE_ENV!=='production')globalForPrisma.prisma=prisma;
