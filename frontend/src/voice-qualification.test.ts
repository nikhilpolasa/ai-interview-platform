import { it,expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
it('qualification collector is opt-in, bounded to content-free stages and labels percentiles by sample count',()=>{
 let listener:any;const target:any={addEventListener:(_n:string,fn:any)=>{listener=fn;},removeEventListener:()=>{listener=null;}};
 runInNewContext(readFileSync('public/voice-qualification.js','utf8'),{window:target,performance:{now:()=>100}});
 const collector=target.interviewVoiceQualification;listener({detail:{name:'serverFirstAudioMs',ms:10}});expect(collector.snapshot().samples).toHaveLength(0);
 collector.start({providerMode:'CONTROLLED_PROVIDER'});for(const ms of [10,20,30])listener({detail:{name:'serverFirstAudioMs',ms,transcript:'must never be copied'}});listener({detail:{name:'transcript',ms:5}});listener({detail:{name:'serverFirstAudioMs',ms:Infinity}});
 const saved=collector.snapshot();expect(saved.samples).toHaveLength(3);expect(saved.statistics.serverFirstAudioMs).toEqual({count:3,p50:20,p95:30,p99:30});expect(JSON.stringify(saved)).not.toContain('must never');expect(saved.audibleStopVerification).toBe('MANUAL_EXTERNAL_MEASUREMENT_REQUIRED');collector.stop();listener({detail:{name:'serverFirstAudioMs',ms:50}});expect(collector.snapshot().samples).toHaveLength(3);collector.dispose();expect(listener).toBeNull();
});
