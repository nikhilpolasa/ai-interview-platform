'use strict';
const assert=require('node:assert/strict');
const {mkdirSync,writeFileSync}=require('node:fs');
const path=require('node:path');

async function qualifyVoice({base,prisma,password,provider}){
  const {chromium,expect}=require('../../frontend/node_modules/@playwright/test');
  const {default:AxeBuilder}=require('../../frontend/node_modules/@axe-core/playwright');
  const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const artifacts=path.resolve(__dirname,'../../frontend/test-results/aperture-voice-repair');
  mkdirSync(artifacts,{recursive:true});
  const metrics=[];
  try{
    for(const {width,denied=false} of [{width:1440},{width:1024},{width:390},{width:390,denied:true}]){
      provider.delayBeforeFirst=width===1024?600:0;
      const context=await browser.newContext({viewport:{width,height:width===390?844:960},reducedMotion:'reduce',acceptDownloads:true});
      try{
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',error=>errors.push(error.name));
        await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
        await context.routeWebSocket('**/*',socket=>{const origin=new URL(socket.url());origin.protocol='http:';if(origin.origin===base)socket.connectToServer();else socket.close();});
        await page.addInitScript(({controlledCapture})=>{
          window.voiceMetrics=[];window.voiceTrace=[];window.addEventListener('aperture:voice-metric',event=>window.voiceMetrics.push(event.detail));
          window.addEventListener('aperture:voice-trace',event=>window.voiceTrace.push(event.detail));
          let startAt;
          document.addEventListener('click',event=>{if(event.target instanceof Element&&event.target.closest('.ready-start'))startAt=performance.now();},true);
          window.addEventListener('aperture:interview-render',()=>{if(startAt!==undefined)window.startToQuestionPaintMs=performance.now()-startAt;});
          if(!controlledCapture)return;
          navigator.mediaDevices.getUserMedia=async()=>{
            const context=new AudioContext();await context.resume();
            const destination=context.createMediaStreamDestination(),oscillator=context.createOscillator(),gain=context.createGain();
            gain.gain.value=0;oscillator.connect(gain);gain.connect(destination);oscillator.start();
            window.syntheticVoiceBurst=()=>{gain.gain.setValueAtTime(.25,context.currentTime);gain.gain.setValueAtTime(0,context.currentTime+.26);};
            const track=destination.stream.getAudioTracks()[0],stop=track.stop.bind(track);
            track.stop=()=>{stop();void context.close().catch(()=>{});};
            return destination.stream;
          };
        },{controlledCapture:!denied});
        const snap=async stage=>{
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
          await page.screenshot({path:path.join(artifacts,`${width}${denied?'-denied':''}-${stage}.png`),animations:'disabled',fullPage:true});
        };
        await page.goto(base+'/login');
        await page.getByLabel('Email address').fill('practice@aperture.invalid');
        await page.getByLabel('Password',{exact:true}).fill(password);
        await page.getByRole('button',{name:'Sign in',exact:true}).click();
        await page.getByRole('link',{name:'Start Interview',exact:true}).waitFor();
        await page.goto(base+'/practice/new?goal=MOCK_INTERVIEW&mode=TECHNICAL_ONLY');
        const customize=page.locator('.setup-customize');
        if(await customize.getAttribute('open')===null)await customize.locator('summary').click();
        await page.getByLabel('Target role').fill('Backend Engineer');
        await page.getByLabel('Primary questions').selectOption('1');
        await page.locator('select').filter({has:page.locator('option[value="VOICE"]')}).selectOption('VOICE');
        await page.getByRole('checkbox',{name:'Adaptive follow-ups',exact:true}).uncheck();
        await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
        const start=page.getByRole('button',{name:'Start Interview',exact:true});
        await expect(start).toBeVisible({timeout:15000});
        const id=new URL(page.url()).pathname.split('/').at(-1);
        const prepared=await prisma.question.findFirstOrThrow({where:{interviewId:id,sequence:1}});
        const before=await prisma.interview.findUniqueOrThrow({where:{id}});
        assert.equal(before.status,'READY');assert.equal(before.responseStartedAt,null);
        await expect(page.getByText(prepared.content,{exact:true})).toHaveCount(0);
        await expect(page.getByRole('navigation',{name:'Main navigation'})).toHaveCount(0);
        await page.getByRole('checkbox',{name:'Use microphone in this interview'}).check();
        if(denied)await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=()=>Promise.reject(new DOMException('Denied','NotAllowedError'));});
        await page.getByRole('button',{name:'Check microphone'}).click();
        if(denied)await expect(page.getByText('Microphone access was denied. You can start in text.')).toBeVisible();
        else{
          await expect(page.getByRole('meter',{name:'Microphone input level'})).toBeVisible();
          await page.getByRole('button',{name:'Test speaker'}).click();
          await expect(page.getByText('Speaker test played.')).toBeVisible();
        }
        await snap('ready');
        const providerBefore=provider.listeners.length,spokenBefore=provider.spoken.length;
        const startAt=performance.now();
        await start.focus();await start.press('Enter');
        await expect(page.getByText(prepared.content,{exact:true})).toBeVisible({timeout:15000});
        const startToVisibleMs=Math.round(performance.now()-startAt);
        await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
        await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
        await expect.poll(()=>page.evaluate(()=>typeof window.startToQuestionPaintMs)).toBe('number');
        const startGestureToRenderMs=Math.round(await page.evaluate(()=>window.startToQuestionPaintMs));
        await expect(page.getByRole('navigation',{name:'Main navigation'})).toHaveCount(0);
        const answer=page.getByLabel('Your answer',{exact:true});
        let voiceSamples=[],voiceTrace=[];
        if(!denied){
          await expect.poll(()=>provider.spoken.includes(prepared.content)).toBe(true);
          await expect(page.getByText('Interviewer speaking',{exact:true})).toBeVisible();
          const firstFrame=(await page.evaluate(()=>window.voiceTrace)).find(event=>event.stage==='playback.first-frame');
          assert.equal(firstFrame.questionId,prepared.id);
          await expect.poll(()=>prisma.interviewEvent.count({where:{interviewId:id,type:'voice.delivery.started'}})).toBe(1);
          assert.equal(await prisma.interviewJob.count({where:{interviewId:id,kind:'GENERATE'}}),1);
          await expect.poll(()=>prisma.interviewEvent.count({where:{interviewId:id,type:'voice.delivery.open'}})).toBe(1);
          const holding=await prisma.interview.findUniqueOrThrow({where:{id}});
          assert.ok(holding.responseStartedAt.getTime()>Date.now());
          await snap('speaking');
          await expect.poll(()=>page.evaluate(()=>window.voiceMetrics.some(event=>event.name==='ttsRequestToPlaybackClockMs')),{
            message:`${width}px must reach scheduled Web Audio playout before interruption`,
          }).toBe(true);
          if(width===1440)await page.evaluate(()=>window.syntheticVoiceBurst());
          else if(width===1024)await page.getByRole('button',{name:'Stop interviewer speech'}).click();
          await expect.poll(()=>prisma.interviewEvent.count({where:{interviewId:id,type:'voice.delivery.closed'}})).toBe(1);
          const closed=await prisma.interviewEvent.findFirstOrThrow({where:{interviewId:id,type:'voice.delivery.closed'}});
          assert.equal(closed.payload.outcome,width===390?'completed':'interrupted');
          assert.ok(width===390?closed.payload.estimatedPlayedMs>=1700:closed.payload.estimatedPlayedMs<1800);
          await expect(answer).toHaveValue(/representative cases/,{timeout:15000});
          if(width===1440){
            const input=provider.last;
            for(const [index,pause] of [2000,4000,7000].entries()){
              const frames=input.frames;
              await new Promise(resolve=>setTimeout(resolve,pause));
              assert.equal(input.closed,false);assert.ok(input.frames>frames);
              input.receive({text:`I check failure case ${index+1}.`,final:true,end:true,segment:String(index+1)});
              await expect(answer).toHaveValue(new RegExp(`failure case ${index+1}`));
            }
          }
          assert.equal(await prisma.interviewEvent.count({where:{interviewId:id,type:'voice.transcript.final'}}),0);
          await expect(page.getByRole('button',{name:'Submit answer',exact:true})).toBeDisabled();
          await answer.press('Control+Enter');
          assert.equal(await prisma.interviewJob.count({where:{interviewId:id,kind:'EVALUATE'}}),0);
          await page.getByRole('button',{name:'Finish answer',exact:true}).click();
          await expect(page.getByText('Review transcript',{exact:true})).toBeVisible();
          const a11y=await new AxeBuilder({page}).analyze();
          assert.deepEqual(a11y.violations.filter(issue=>['serious','critical'].includes(issue.impact)).map(issue=>issue.id),[]);
          assert.equal(await prisma.interviewJob.count({where:{interviewId:id,kind:'EVALUATE'}}),0);
          await snap('review-transcript');
          if(width===390){
            await require('./offline-setup.cjs').zoomSetup(chromium,base,password,artifacts,expect,'/interview/'+id,async zoomed=>{
              await expect(zoomed.getByRole('region',{name:'Voice interview controls'})).toBeVisible();
              await expect(zoomed.getByLabel('Your answer',{exact:true})).toBeVisible();
            });
          }
          if(width===1440){
            await page.getByRole('button',{name:'Replay question'}).click();
            await expect(page.getByText('Interviewer speaking',{exact:true})).toBeVisible();
            await expect.poll(()=>page.evaluate(()=>window.voiceMetrics.filter(event=>event.name==='ttsRequestToPlaybackClockMs').length)).toBe(2);
            await page.getByRole('button',{name:'Stop interviewer speech'}).click();
            assert.equal(await prisma.interviewEvent.count({where:{interviewId:id,type:'voice.delivery.open'}}),1);
            provider.silentOnce=true;
            await page.getByRole('button',{name:'Replay question'}).click();
            await expect(page.getByText(/Couldn’t play the question/)).toBeVisible();
            await expect(page.getByRole('button',{name:'Play question again'})).toBeVisible();
            assert.equal(await page.getByText('Interviewer speaking',{exact:true}).count(),0);
            await snap('playback-recovery');
            await page.getByText('More',{exact:true}).click();
            await page.getByRole('slider',{name:'Interviewer volume'}).press('Home');
            await page.getByRole('button',{name:'Play question again'}).click();
            await expect.poll(()=>page.evaluate(()=>window.voiceTrace.some(event=>event.code==='NO_AUDIBLE_SIGNAL'))).toBe(true);
            assert.equal(await page.getByText('Interviewer speaking',{exact:true}).count(),0);
          }
          if(width===1024){
            const second=await context.newPage();
            await second.goto(page.url());
            await second.getByRole('checkbox',{name:/I consent to live microphone/}).check();
            await second.getByRole('button',{name:'Enable voice',exact:true}).click();
            await expect(page.getByText(/Voice moved to another tab/)).toBeVisible();
            await expect(answer).toHaveValue(/I compare alternatives/);
            await second.close();
          }
          voiceSamples=await page.evaluate(()=>window.voiceMetrics);
          voiceTrace=await page.evaluate(()=>window.voiceTrace);
          await page.reload();
          await expect(answer).toHaveValue(/I compare alternatives/);
          assert.equal(provider.spoken[spokenBefore],prepared.content);
        }else{
          await expect(page.getByText(/Microphone permission was denied/)).toBeVisible();
          await snap('text-fallback');
          assert.equal(provider.listeners.length,providerBefore);assert.equal(provider.spoken.length,spokenBefore);
        }
        await answer.fill('I use a stable request key and a transaction to prevent duplicate work. I would test lost acknowledgments and conflicting payloads.');
        await page.getByRole('button',{name:'Submit answer',exact:true}).click();
        await expect(page.getByRole('heading',{name:'Interview feedback',exact:true})).toBeVisible({timeout:15000});
        const saved=await prisma.interview.findUniqueOrThrow({where:{id}});
        assert.equal(saved.status,'COMPLETED');
        const accepted=await prisma.interviewEvent.findFirstOrThrow({where:{interviewId:id,type:'answer.accepted'}});
        if(!denied){assert.equal(accepted.payload.candidateCorrected,true);assert.equal(accepted.payload.inputMode,'VOICE');}
        else assert.ok(!accepted.payload.transcriptEventId);
        assert.equal(await prisma.interviewJob.count({where:{interviewId:id,kind:'EVALUATE'}}),1);
        assert.deepEqual(errors,[]);
        await snap('report');
        metrics.push({width,denied,startGestureToRenderMs,keyboardFlowWallClockMs:startToVisibleMs,trace:voiceTrace,voice:[...voiceSamples,...await page.evaluate(()=>window.voiceMetrics)]});
      }finally{await context.close();}
    }
    writeFileSync(path.join(artifacts,'metrics.json'),JSON.stringify({environment:'LOCAL_CHROMIUM_FAKE_MIC_AND_PCM',samples:metrics},null,2));
    console.log('Offline voice browser qualification passed. Start gesture to first render (ms): '+metrics.map(sample=>`${sample.width}px${sample.denied?' denied':''}=${sample.startGestureToRenderMs}`).join(', '));
  }finally{await browser.close();}
}
module.exports={qualifyVoice};
