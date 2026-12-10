const names=new Set(['localInterruptionMs','estimatedInterruptToOutputStopMs','serverFirstAudioMs','playbackTurnMs','ttsRequestToScheduledOutputMs','ttsRequestToPlaybackClockMs','estimatedOutputDeviceLatencyMs','estimatedSpeechEndToFinalMs','manualFinishToFinalMs','voiceCommandToAckMs','voiceSubmissionToOrchestrationReadyMs']);
// Content-free, in-memory instrumentation. No listener or persistence is enabled by default.
export function emitVoiceMetric(name:string,ms:number){
  if(names.has(name)&&Number.isFinite(ms)&&ms>=0&&ms<=3600000)window.dispatchEvent(new CustomEvent('aperture:voice-metric',{detail:{name,ms,observedAt:performance.now(),version:1}}));
}
export function emitVoiceTrace(stage:string,fields:{questionId:string;eventId:string;epoch:number;bytes?:number;code?:string}){
  window.dispatchEvent(new CustomEvent('aperture:voice-trace',{detail:{stage,...fields,at:performance.now()}}));
}
