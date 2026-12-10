import { beforeEach,it,expect,vi } from 'vitest';
import { render,screen,waitFor,act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VoicePanel } from './VoicePanel';
import { api,ApiError,type Snapshot,type InterviewEvent } from './api';
vi.mock('./voice-client',()=>({VoiceClient:class{constructor(_id:any,private cb:any){}async start(){this.cb.status('listening');}stop(){this.cb.status('off');}setQuestion(){}speak(){}}}));
const state={status:'IN_PROGRESS',workflowPhase:'AWAITING_ANSWER',currentQuestionId:'q',currentPrimaryIndex:1} as Snapshot;
const event={id:'e',sequence:1,type:'voice.transcript.final',payload:{questionId:'q',utteranceId:'u',text:'Private unsubmitted draft'},createdAt:new Date().toISOString()} as InterviewEvent;
it('server-disabled voice exposes text fallback without microphone controls or admission requests',async()=>{
 const request=vi.spyOn(api,'request');const unavailable={...state,capabilities:{voice:{available:false}}};
 render(<VoicePanel id="i" state={unavailable} events={[]} disabled={false} onFinal={()=>{}}/>);
 expect(await screen.findByText('Voice unavailable')).toBeVisible();expect(screen.queryByRole('button',{name:'Enable voice'})).not.toBeInTheDocument();
 expect(screen.queryByRole('checkbox',{name:/I consent/})).not.toBeInTheDocument();await userEvent.click(screen.getByRole('button',{name:'Switch to text'}));expect(request).not.toHaveBeenCalled();
 expect(screen.queryByText(/Microphone processing is enabled/)).not.toBeInTheDocument();
});
beforeEach(()=>{vi.restoreAllMocks();const media=new EventTarget();Object.assign(media,{enumerateDevices:async()=>[]});Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:media});});
it('deletes an unsubmitted voice draft through the authenticated API and clears the local draft',async()=>{
 const request=vi.spyOn(api,'request').mockResolvedValue({redacted:true}),onFinal=vi.fn();render(<VoicePanel id="i" state={state} events={[event]} disabled={false} onFinal={onFinal}/>);
 await userEvent.click(screen.getByText('More',{exact:true}));await userEvent.click(screen.getByRole('button',{name:'Delete unsubmitted voice draft'}));await waitFor(()=>expect(request).toHaveBeenCalledWith('/interviews/i/voice-drafts/e',expect.anything(),{method:'DELETE',body:{}}));expect(onFinal).toHaveBeenCalledWith(expect.objectContaining({text:'',eventId:''}),false);
});
it('retains the local draft when server policy rejects deletion of submitted evidence',async()=>{
 vi.spyOn(api,'request').mockRejectedValue(new ApiError(409,'Submitted evidence is retained'));const onFinal=vi.fn();render(<VoicePanel id="i" state={state} events={[event]} disabled={false} onFinal={onFinal}/>);await userEvent.click(screen.getByText('More',{exact:true}));await userEvent.click(screen.getByRole('button',{name:'Delete unsubmitted voice draft'}));expect(await screen.findByRole('alert')).toHaveTextContent('Submitted evidence is retained');expect(onFinal).not.toHaveBeenCalled();
});
it('device switching stops processing and requires explicit microphone re-enable',async()=>{
 render(<VoicePanel id="i" state={state} events={[]} disabled={false} onFinal={()=>{}}/>);await userEvent.click(screen.getByRole('checkbox',{name:/I consent/}));await userEvent.click(screen.getByRole('button',{name:'Enable voice'}));await screen.findByRole('button',{name:'Switch to text'});act(()=>{navigator.mediaDevices.dispatchEvent(new Event('devicechange'));});expect(await screen.findByRole('alert')).toHaveTextContent('Audio devices changed');expect(screen.getByRole('button',{name:'Enable voice'})).toBeVisible();
});
