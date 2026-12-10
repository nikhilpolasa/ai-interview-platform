import { it,expect } from 'vitest';
import { emitVoiceMetric } from './voice-metrics';
it('emits bounded content-free stage timings and excludes arbitrary metric names',()=>{
 const seen:any[]=[];const listener=(e:Event)=>seen.push((e as CustomEvent).detail);window.addEventListener('aperture:voice-metric',listener);
 try{emitVoiceMetric('serverFirstAudioMs',22);emitVoiceMetric('candidate transcript',10);emitVoiceMetric('serverFirstAudioMs',Infinity);emitVoiceMetric('serverFirstAudioMs',-1);expect(seen).toHaveLength(1);expect(Object.keys(seen[0]).sort()).toEqual(['ms','name','observedAt','version']);expect(seen[0].ms).toBe(22);}finally{window.removeEventListener('aperture:voice-metric',listener);}
});
