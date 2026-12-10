import './lib/load-env';
import { createApp } from './app';
import { createServer } from 'node:http';
import { LocalInterviewWorker, localWorkerConfiguration } from './interviews/local-worker';
import { prisma } from './lib/prisma';

const PORT = process.env.PORT || 5000;
const app = createApp();
const interviewWorker = new LocalInterviewWorker(localWorkerConfiguration());
app.locals.interviewWorker = interviewWorker;

const server=createServer(app);
app.locals.voice.attach(server);
server.listen(PORT, () => {
  interviewWorker.start();
  console.log(`🚀 Manager Server running at http://localhost:${PORT}`);
});
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close();
  void interviewWorker.stop().finally(() => prisma.$disconnect());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
