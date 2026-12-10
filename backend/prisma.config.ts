import { defineConfig } from 'prisma/config';
// CLI receives an explicit environment. Never discover a development .env in test harnesses.
export default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'prisma/migrations'},datasource:{url:process.env.DATABASE_URL}});
