import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError, type Snapshot } from './api';
import { InterviewRoom } from './Room';
import { pendingKey } from './state';
vi.mock('./auth',()=>({useAuth:()=>({user:{id:'owner'}})}));
const question={id:'q',content:'Explain a database indexing trade-off.',kind:'PRIMARY',sequence:1,answerText:null,score:null,feedback:null,evaluation:null,decision:null,topic:'Databases',sectionName:'Data',difficulty:'medium',parentQuestionId:null,rootPrimaryId:'q',workflowPrimaryIndex:1,sectionIndex:0};
function snapshot():Snapshot{return {id:'i',status:'IN_PROGRESS',jobTitle:'Backend Engineer',startedAt:null,completedAt:null,workflowManaged:true,workflowVersion:3,workflowPhase:'AWAITING_ANSWER',eventSequence:1,currentQuestionId:'q',currentPrimaryIndex:1,pendingJobId:null,blueprint:{total_questions:1,target_role:'Backend Engineer',experience_level:'junior',sections:[{name:'Data',objective:'Reasoning',question_count:1,difficulty:'medium'}]},durationSeconds:1800,activeElapsedMs:0,elapsedMs:0,responseStartedAt:new Date().toISOString(),maxFollowups:1,finishRequested:false,serverTime:new Date().toISOString(),questions:[structuredClone(question)],operation:null};}
beforeEach(()=>{vi.restoreAllMocks();vi.spyOn(api,'snapshot').mockResolvedValue(snapshot());vi.spyOn(api,'events').mockResolvedValue({events:[{id:'e',sequence:1,type:'question.ready',payload:{questionId:'q'},createdAt:new Date().toISOString()}],nextCursor:1,latestCursor:1});});
const mount=()=>render(<MemoryRouter><InterviewRoom id="i"/></MemoryRouter>);
it('adaptive Practice renders persisted advisory feedback and requests a new bounded retry attempt',async()=>{
 const s=snapshot();s.blueprint!.intelligence={version:'adaptive-text-v2',coaching:true,adaptiveDifficulty:true};s.blueprint!.practice={version:'practice-modes-v1',mode:'SQL_ONLY',categories:['SQL'],topics:{SQL:['joins']},difficulty:'medium',answerMode:'TEXT',primaryQuestions:1};s.workflowPhase='REVIEW';
 s.questions[0]!.answerText='I compare query assumptions.';s.questions[0]!.score=5;s.questions[0]!.evaluation={scores:{technical_accuracy:2,completeness:1,reasoning:1,clarity:1},total_score:5,strengths:[],improvements:['Explain unmatched rows.'],feedback:'More reasoning is needed about unmatched rows.',interpretation:{version:'adaptive-text-v2',classification:'PARTIAL',advisory:true,assisted:false,focusIndex:0,focusDimension:'reasoning',focusQuote:'I compare query assumptions.',reasonCode:'PARTIAL_RUBRIC_SUPPORT'}};
 vi.mocked(api.snapshot).mockResolvedValue(s);vi.spyOn(api,'command').mockResolvedValue({interviewId:'i',version:4,operationId:'retry-job',eventCursor:2});mount();
 expect(await screen.findByRole('region',{name:'Practice feedback'})).toHaveTextContent('not a verified fact');expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument();await userEvent.setup().click(screen.getByRole('button',{name:'Retry this question'}));
 await waitFor(()=>expect(api.command).toHaveBeenCalledWith('i',expect.objectContaining({command:{type:'retry_answer',payload:{questionId:'q'}}}),expect.any(AbortSignal)));
});
it('Full Mock does not expose Practice assistance controls',async()=>{
 const s=snapshot();s.blueprint!.intelligence={version:'adaptive-text-v2',coaching:false,adaptiveDifficulty:true};s.blueprint!.practice={version:'practice-modes-v1',mode:'FULL_MOCK',categories:['TECHNICAL'],topics:{TECHNICAL:['fundamentals']},difficulty:'medium',answerMode:'TEXT',primaryQuestions:1};vi.mocked(api.snapshot).mockResolvedValue(s);mount();
 await screen.findByLabelText('Your answer');expect(screen.queryByRole('button',{name:'Request practice hint'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Retry this question'})).not.toBeInTheDocument();
});
it('requests clarification through the durable authenticated command without changing the scoring target',async()=>{
  const state=snapshot();state.blueprint!.dialoguePolicy={version:'professional-text-v1',rubricVersion:'round-anchors-v2',evaluationPromptVersion:'round-evaluation-v2'};
  vi.mocked(api.snapshot).mockResolvedValue(state);
  const command=vi.spyOn(api,'command').mockResolvedValue({interviewId:'i',version:4,operationId:'j',eventCursor:2});
  mount();await userEvent.click(await screen.findByRole('button',{name:'Clarify question'}));
  expect(command.mock.calls[0][1].command).toEqual({type:'clarify',payload:{questionId:'q'}});
});
it('renders server dialogue and retains the exact answer envelope across an ambiguous failure and reload',async()=>{
  const command=vi.spyOn(api,'command').mockRejectedValueOnce(new ApiError(0,'Connection interrupted',true)).mockResolvedValue({interviewId:'i',version:4,operationId:'j',eventCursor:2});
  const user=userEvent.setup(); const view=mount(); expect(await screen.findByText(question.content)).toBeVisible();
  await user.type(screen.getByLabelText('Your answer'),'Measure index write amplification.'); await user.click(screen.getByRole('button',{name:/Submit answer/}));
  await screen.findByRole('button',{name:'Confirm last request'}); const saved=JSON.parse(sessionStorage.getItem(pendingKey('owner','i'))!); expect(saved.command.payload.answer).toBe('Measure index write amplification.');
  view.unmount(); mount(); await screen.findByText(question.content); await user.click(screen.getByRole('button',{name:'Confirm last request'}));
  await waitFor(()=>expect(command).toHaveBeenCalledTimes(2)); expect(command.mock.calls[1][1]).toEqual(command.mock.calls[0][1]); await waitFor(()=>expect(sessionStorage.getItem(pendingKey('owner','i'))).toBeNull());
});
it('does not retry stale commands automatically or generate evaluations',async()=>{
  const command=vi.spyOn(api,'command').mockRejectedValue(new ApiError(412,'State changed; refresh'));
  const user=userEvent.setup(); mount(); await screen.findByText(question.content);
  await user.type(screen.getByLabelText('Your answer'),'An answer'); await user.click(screen.getByRole('button',{name:/Submit answer/}));
  await screen.findByText('State changed; refresh'); expect(command).toHaveBeenCalledTimes(1); expect(sessionStorage.getItem(pendingKey('owner','i'))).toBeNull(); expect(screen.queryByText(/7\/10/)).not.toBeInTheDocument();
});
it('aborts polling requests on navigation',async()=>{
  let signal:AbortSignal|undefined; vi.mocked(api.snapshot).mockImplementation((_id,s)=>{signal=s;return new Promise(()=>{});});
  const view=mount(); await waitFor(()=>expect(signal).toBeDefined()); view.unmount(); expect(signal!.aborted).toBe(true);
});
it('blocks a double submission while the first command is unresolved',async()=>{
  let resolve:(value:any)=>void=()=>{};
  const command=vi.spyOn(api,'command').mockImplementation(()=>new Promise(done=>{resolve=done;}));
  const user=userEvent.setup(); mount(); await screen.findByText(question.content);
  await user.type(screen.getByLabelText('Your answer'),'One submitted answer'); await user.dblClick(screen.getByRole('button',{name:/Submit answer/}));
  expect(command).toHaveBeenCalledTimes(1); expect(screen.getByRole('button',{name:/Saving answer/})).toBeDisabled();
  resolve({interviewId:'i',version:4,operationId:'j',eventCursor:2});
  expect(await screen.findByRole('region',{name:'Saved answer'})).toHaveTextContent('One submitted answer');
});
it('does not carry an unsent answer onto a different turn after another tab advances',async()=>{
  const user=userEvent.setup(); mount(); await screen.findByText(question.content);
  await user.type(screen.getByLabelText('Your answer'),'A draft for the original question');
  const next=snapshot(); next.currentQuestionId='q2'; next.eventSequence=2; next.questions=[question,{...question,id:'q2',content:'Describe a different API design decision.',sequence:2}];
  vi.mocked(api.snapshot).mockResolvedValue(next); vi.mocked(api.events).mockResolvedValue({events:[{id:'e2',sequence:2,type:'question.ready',payload:{questionId:'q2'},createdAt:new Date().toISOString()}],nextCursor:2,latestCursor:2});
  await screen.findByText('Describe a different API design decision.',{}, {timeout:4500});
  await waitFor(()=>expect(screen.getByLabelText('Your answer')).toHaveValue(''));
  expect(screen.getByRole('alert')).toHaveTextContent('The current question changed');
});
it('shows processing and recovery without accepting a second answer',async()=>{
  const state=snapshot(); state.workflowPhase='JOB_FAILED'; state.pendingJobId='j'; state.operation={id:'j',kind:'EVALUATE',status:'FAILED',attempts:1,availableAt:new Date().toISOString(),errorCode:'INVALID_AI_RESPONSE'}; state.questions[0]={...question,answerText:'Already submitted'};
  vi.mocked(api.snapshot).mockResolvedValue(state); mount(); expect(await screen.findByRole('button',{name:'Retry processing'})).toBeVisible(); expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument();
});
it('keeps the saved answer visible after an uncertain provider outcome and offers no retry',async()=>{
 const state=snapshot();state.workflowPhase='JOB_FAILED';state.pendingJobId='j';
 state.operation={id:'j',kind:'EVALUATE',status:'FAILED',attempts:1,availableAt:new Date().toISOString(),errorCode:'PROVIDER_OUTCOME_UNCERTAIN'};
 state.questions[0]={...question,answerText:'Already submitted'};
 vi.mocked(api.snapshot).mockResolvedValue(state);mount();
 expect(await screen.findByRole('region',{name:'Saved answer'})).toHaveTextContent('Already submitted');
 expect(screen.getByText('Processing could not be confirmed')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Retry processing'})).not.toBeInTheDocument();
});
it('shows delayed text preparation honestly and refreshes without resubmitting a command',async()=>{
 const s=snapshot();s.status='PREPARING';s.workflowPhase='PREPARING';s.workflowVersion=1;s.currentPrimaryIndex=0;s.currentQuestionId=null;s.blueprint=null;s.requestedAnswerMode='TEXT';s.questions=[];s.pendingJobId='j';s.operation={id:'j',kind:'PREPARE',status:'PENDING',attempts:0,availableAt:new Date().toISOString(),errorCode:null,observation:'DELAYED_UNCLAIMED'};
 vi.mocked(api.snapshot).mockResolvedValue(s);const command=vi.spyOn(api,'command');mount();
 expect(await screen.findByRole('region',{name:'Interview processing status'})).toHaveTextContent('Waiting for processing to resume');expect(screen.getByText('Response budget')).toBeVisible();
 expect(screen.queryByRole('region',{name:'Voice interview controls'})).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Refresh status'})).not.toBeInTheDocument();expect(command).not.toHaveBeenCalled();
});
it('reviews legacy completed questions without requesting a nonexistent durable report',async()=>{
  const state=snapshot(); state.workflowManaged=false; state.status='COMPLETED'; state.questions=[{...question,answerText:'A saved legacy answer',feedback:'Saved legacy feedback',score:7}];
  vi.mocked(api.snapshot).mockResolvedValue(state); const report=vi.spyOn(api,'report'); mount();
  expect(await screen.findByText('A saved legacy answer')).toBeVisible(); expect(screen.getByText('Saved legacy feedback')).toBeVisible(); expect(report).not.toHaveBeenCalled(); expect(screen.queryByRole('button',{name:/Submit answer/})).not.toBeInTheDocument();
});
