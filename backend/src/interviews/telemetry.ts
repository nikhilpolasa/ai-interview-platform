export function interviewTrace(stage: string, fields: {
  interviewId: string; jobId?: string; kind?: string; version?: number;
  ms?: number; queueMs?: number; endpoint?: string; outcome?: string;
}) {
  if (process.env.INTERVIEW_TRACE !== '1') return;
  console.info(JSON.stringify({ event: 'interview.lifecycle', at: new Date().toISOString(), stage, ...fields }));
}
