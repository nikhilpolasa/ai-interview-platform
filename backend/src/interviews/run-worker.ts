// Keep the existing command discoverable without providing an unscoped paid worker.
console.error('Interview processing is supervised by the backend. Configure INTERVIEW_LOCAL_MODE, scope and budgets before starting it.');
process.exitCode = 1;
