// Optional local qualification collector. Import manually; never enabled by the app.
// No transcripts, URLs, cookies, provider tokens, audio or device identifiers are read.
(() => {
  let active=false,samples=[],metadata={providerMode:'NOT_RUN'},started=0;
  const allowed=new Set(['localInterruptionMs','estimatedInterruptToOutputStopMs','serverFirstAudioMs','playbackTurnMs','ttsRequestToScheduledOutputMs','ttsRequestToPlaybackClockMs','estimatedOutputDeviceLatencyMs','estimatedSpeechEndToFinalMs','manualFinishToFinalMs','voiceCommandToAckMs','voiceSubmissionToOrchestrationReadyMs']);
  const receive=e=>{const d=e.detail;if(active&&samples.length<1000&&allowed.has(d?.name)&&Number.isFinite(d.ms)&&d.ms>=0&&d.ms<=3600000)samples.push({stage:d.name,ms:d.ms,offsetMs:Math.max(0,performance.now()-started)});};
  window.interviewVoiceQualification?.stop();
  window.addEventListener('aperture:voice-metric',receive);
  const snapshot=()=>{
    const groups={};for(const s of samples)(groups[s.stage]??=[]).push(s.ms);
    const statistics={};for(const[name,values]of Object.entries(groups)){values.sort((a,b)=>a-b);const percentile=p=>values[Math.max(0,Math.ceil(p*values.length)-1)];statistics[name]={count:values.length,p50:percentile(.5),p95:percentile(.95),p99:percentile(.99)};}
    return {version:1,metadata,samples:[...samples],statistics,audibleStopVerification:'MANUAL_EXTERNAL_MEASUREMENT_REQUIRED',costVerification:'PROVIDER_USAGE_AND_PRICING_RECORD_REQUIRED'};
  };
  window.interviewVoiceQualification={
    start(options={}){
      if(!['LIVE_PROVIDER','CONTROLLED_PROVIDER','NOT_RUN'].includes(options.providerMode))throw new Error('Explicit providerMode required');
      metadata={providerMode:options.providerMode};for(const key of ['browser','os','inputClass','outputClass','networkClass','region']){const value=options[key];if(value!==undefined){if(typeof value!=='string'||value.length>80||!/^[A-Za-z0-9 ._/-]+$/.test(value))throw new Error('Use short non-sensitive environment labels');metadata[key]=value;}}
      samples=[];started=performance.now();active=true;
    },
    stop(){active=false;},
    snapshot,
    download(){const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='voice-qualification.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),0);},
    dispose(){active=false;window.removeEventListener('aperture:voice-metric',receive);}
  };
})();
