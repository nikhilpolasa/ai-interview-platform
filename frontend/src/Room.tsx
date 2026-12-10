import { turnLabel } from '../../backend/src/interviews/turn-label';
import { SqlWorkspace } from './SqlWorkspace';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError, errorMessage, type InterviewEvent, type PendingCommand, type Snapshot } from './api';
import { useAuth } from './auth';
import { Alert, Confirmation, Mark, PageTitle, Status } from './components';
import { pendingKey, readPending, usePolling } from './state';
import { Shell, Summary } from './views';
import { VoicePanel } from './VoicePanel';
import type { VoiceFinal,VoiceStatus } from './voice-client';
import { VoiceReady,type VoiceSelection } from './VoiceReady';
import { browserSupportsVoice,voiceFromGesture,type VoiceActivation } from './voice-device';
import { emitVoiceMetric } from './voice-metrics';
import { InteractiveWorkspace } from './InteractiveWorkspace';
import { modeGuide } from './design-content';

const pollInterval = ({ state }: { state: Snapshot }) =>
  !state.pendingJobId || state.workflowPhase === 'JOB_FAILED' ? 2500 :
    state.processing === 'disabled' || state.processing === 'unavailable' ? 1400 : 420;

export function Room() { const { id } = useParams(); return <InterviewRoom key={id} id={id!}/>; }
export function InterviewRoom({ id }: { id: string }) {
  const auth = useAuth(); const storageKey = pendingKey(auth.user!.id, id);
  const cache = useRef<InterviewEvent[]>([]);
  const workflowVersion = useRef(0);
  const selectedSql=useRef<string|null>(null);
  const [sqlReady,setSqlReady]=useState<string|null>(null);
  const selectSql=useCallback((value:string|null)=>{selectedSql.current=value;setSqlReady(value);},[]);
  const selectedArtifact=useRef<string|null>(null);
  const [artifactReady,setArtifactReady]=useState<string|null>(null);
  const selectArtifact=useCallback((value:string|null)=>{selectedArtifact.current=value;setArtifactReady(value);},[]);
  const load = useCallback(async (signal: AbortSignal) => {
    const state = await api.snapshot(id, signal);
    const fetchedAt = performance.now();
    workflowVersion.current = Math.max(workflowVersion.current, state.workflowVersion);
    let after = cache.current.at(-1)?.sequence ?? 0;
    if (after === state.eventSequence) return { state, events: cache.current, fetchedAt };
    const collected = [...cache.current];
    for (let page = 0; after < state.eventSequence && page < 50; page++) {
      const batch = await api.events(id, after, signal);
      const next = batch.events.filter(e => e.sequence > after && e.sequence <= state.eventSequence);
      if (!next.length) throw new ApiError(503, 'Conversation is synchronizing. Please try again.', true);
      collected.push(...next); after = next.at(-1)!.sequence;
    }
    if (after < state.eventSequence) throw new ApiError(503, 'Conversation history is still loading.', true);
    cache.current = collected;
    return { state, events: collected.filter(e => e.sequence <= state.eventSequence), fetchedAt };
  }, [id]);
  const result = usePolling(load, pollInterval, true); const state = result.data?.state;
  const [fullscreenNotice, setFullscreenNotice] = useState(false);
  const [voiceSelection,setVoiceSelection]=useState<VoiceSelection>({consent:false,microphone:'',speaker:''});
  const voiceActivation=useRef<VoiceActivation|undefined>(undefined);
  const [voiceStartError,setVoiceStartError]=useState(false);
  const takeVoiceActivation=useCallback(()=>{const prepared=voiceActivation.current;voiceActivation.current=undefined;return prepared;},[]);
  useEffect(()=>()=>voiceActivation.current?.cancel(),[]);
  const fullscreenTarget = useRef<HTMLElement | null>(null);
  const readyTitle = useRef<HTMLHeadingElement>(null);
  const questionTitle = useRef<HTMLHeadingElement>(null);
  const focusFirstQuestion = useRef(false);
  useEffect(() => {
    if (state?.status === 'READY') readyTitle.current?.focus();
    if (state?.workflowPhase === 'AWAITING_ANSWER' && focusFirstQuestion.current) {
      focusFirstQuestion.current = false;
      if(document.scrollingElement)document.scrollingElement.scrollTop=0;
      questionTitle.current?.focus({ preventScroll: true });
    }
  }, [state?.status, state?.workflowPhase]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]') &&
          fullscreenTarget.current && document.fullscreenElement === fullscreenTarget.current)
        void document.exitFullscreen().catch(() => {});
    };
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('keydown', escape);
      if (fullscreenTarget.current && document.fullscreenElement === fullscreenTarget.current)
        void document.exitFullscreen().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (state && ['COMPLETED', 'ABORTED'].includes(state.status) && fullscreenTarget.current &&
        document.fullscreenElement === fullscreenTarget.current) void document.exitFullscreen().catch(() => {});
  }, [state?.status]);
  function enterFullscreen(button: HTMLButtonElement) {
    const surface = document.documentElement;
    if (!button.closest('.interview-shell') || !surface.requestFullscreen) { setFullscreenNotice(true); return; }
    fullscreenTarget.current = surface;
    setFullscreenNotice(false);
    try { void surface.requestFullscreen().catch(() => setFullscreenNotice(true)); }
    catch { setFullscreenNotice(true); }
  }
  const [pending, setPending] = useState<PendingCommand | null>(() => readPending(storageKey));
  const [busy, setBusy] = useState(false); const lock = useRef(false);
  const [error, setError] = useState(''); const [answer, setAnswer] = useState('');
  const [acknowledged, setAcknowledged] = useState<{ questionId: string; text: string; version: number }|null>(null);
  const [transcriptEventId,setTranscriptEventId]=useState<string|undefined>();
  const [voiceStatus,setVoiceStatus]=useState<VoiceStatus>('off');
  const draftEdited=useRef(false);
  const stableSpeech=useRef('');
  const speechDraft=useRef({utteranceId:'',prefix:''});
  const draftStorageKey=storageKey+':voice-draft';
  function rememberDraft(questionId:string,text:string,edited:boolean,eventId?:string){
    try{if(text)sessionStorage.setItem(draftStorageKey,JSON.stringify({questionId,text,edited,eventId}));else sessionStorage.removeItem(draftStorageKey);}catch{/* The editor remains usable when storage is unavailable. */}
  }
  const voiceSubmission=useRef<{at:number;questionId:unknown}|null>(null);
  useEffect(()=>{const submitted=voiceSubmission.current;if(submitted&&state&&(state.currentQuestionId!==submitted.questionId||['COMPLETED','ABORTED'].includes(state.status))){emitVoiceMetric('voiceSubmissionToOrchestrationReadyMs',performance.now()-submitted.at);voiceSubmission.current=null;}},[state?.currentQuestionId,state?.status]);
  const [confirm, setConfirm] = useState<'finish'|'cancel'|null>(null);
  const [now, setNow] = useState(() => performance.now());
  const active = useRef(true); const controller = useRef<AbortController | null>(null);
  const entry = useRef<HTMLTextAreaElement>(null);
  const draftQuestion = useRef<string | null>(null);
  const latestAnswer=useRef(answer);latestAnswer.current=answer;
  useEffect(()=>{
    if(!draftQuestion.current||!['review','reconnecting','unavailable'].includes(voiceStatus)||!latestAnswer.current)return;
    // Preserve visible provisional text on the tab when a stream is lost before a provider final.
    rememberDraft(draftQuestion.current,latestAnswer.current,draftEdited.current,transcriptEventId);
  },[voiceStatus,transcriptEventId]);
  useEffect(() => {
    if(!state)return;
    const questionId=state.currentQuestionId;
    if(questionId===draftQuestion.current&&state.workflowPhase==='AWAITING_ANSWER')return;
    if(draftQuestion.current!==questionId){
      if(draftQuestion.current&&latestAnswer.current)setError('The current question changed. Review it before writing a new answer.');
      setAnswer('');setTranscriptEventId(undefined);draftEdited.current=false;stableSpeech.current='';speechDraft.current={utteranceId:'',prefix:''};
    }
    draftQuestion.current=questionId;
    try{
      const stored=JSON.parse(sessionStorage.getItem(draftStorageKey)??'null');
      if(state.status==='IN_PROGRESS'&&state.workflowPhase==='AWAITING_ANSWER'&&stored?.questionId===questionId&&typeof stored.text==='string'&&stored.text.length<=5000){
        setAnswer(stored.text);setTranscriptEventId(typeof stored.eventId==='string'?stored.eventId:undefined);draftEdited.current=stored.edited===true;stableSpeech.current=stored.text;
      }else if(state.status!=='PAUSED'&&stored&&(stored.questionId!==questionId||['COMPLETED','ABORTED'].includes(state.status)))sessionStorage.removeItem(draftStorageKey);
    }catch{/* Ignore invalid local draft content. */}
  }, [state?.currentQuestionId,state?.status,state?.workflowPhase,draftStorageKey]);
  useEffect(() => {
    active.current = true;
    const refresh = () => { if (!document.hidden) { setNow(performance.now()); result.refresh(); } };
    const timer = setInterval(() => setNow(performance.now()), 250);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => { active.current = false; controller.current?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('online', refresh); };
  }, [result.refresh]);
  const rendered = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!state?.currentQuestionId || state.workflowPhase !== 'AWAITING_ANSWER' || rendered.current === state.currentQuestionId) return;
    const questionId = state.currentQuestionId;
    const loaded = result.data!;
    const frame = requestAnimationFrame(() => {
      rendered.current = questionId;
      const ready = loaded.events.find(e => e.type === 'question.ready' && e.payload.questionId === questionId);
      window.dispatchEvent(new CustomEvent('aperture:interview-render', { detail: {
        interviewId: id, questionId, msAfterSnapshot: performance.now() - loaded.fetchedAt,
        msAfterCommit: ready ? Math.max(0, Date.now() - Date.parse(ready.createdAt)) : null,
      } }));
    });
    return () => cancelAnimationFrame(frame);
  }, [id, result.data, state?.currentQuestionId, state?.workflowPhase]);
  async function send(type: string, payload: Record<string, unknown> = {}, retry?: PendingCommand) {
    if(type==='answer'&&state?.blueprint?.interactiveVersion&&['Coding','System Design'].includes(state.questions.find(q=>q.id===state.currentQuestionId)?.sectionName??'')&&!payload.artifactEventId&&!retry?.command.payload.artifactEventId&&!selectedArtifact.current){setError('Save and select the current artifact before submitting its explanation.');return;}
    if(type==='answer'&&state?.blueprint?.sqlWorkspace&&state.questions.find(q=>q.id===state.currentQuestionId)?.sectionName==='SQL'){if(!selectedSql.current&&!retry?.command.payload.sqlRevisionId){setError('Save the SQL query before submitting.');return;}payload={...payload,sqlRevisionId:retry?.command.payload.sqlRevisionId??selectedSql.current};}
    if (lock.current || !state) return; lock.current = true; setBusy(true); setError('');
    if(type==='answer'&&!payload.artifactEventId&&selectedArtifact.current)payload={...payload,artifactEventId:selectedArtifact.current};
    const started=performance.now();
    try {
      controller.current = new AbortController();
      const envelope = retry ?? { key: crypto.randomUUID(), version: workflowVersion.current, command: { type, payload } };
      if(envelope.command.type==='answer'&&envelope.command.payload.transcriptEventId)voiceSubmission.current??={at:started,questionId:envelope.command.payload.questionId};
      sessionStorage.setItem(storageKey, JSON.stringify(envelope)); setPending(envelope);
      const receipt=await api.command(id, envelope, controller.current.signal);
      workflowVersion.current=Math.max(workflowVersion.current,receipt.version);
      if(envelope.command.payload.transcriptEventId)emitVoiceMetric('voiceCommandToAckMs',performance.now()-started);
      sessionStorage.removeItem(storageKey);
      if (active.current) {
        setPending(null);
        if (envelope.command.type === 'answer') {
          const { questionId, answer: saved } = envelope.command.payload;
          if (typeof questionId === 'string' && typeof saved === 'string')
            setAcknowledged({ questionId, text: saved, version: receipt.version });
          setAnswer('');
          rememberDraft(typeof questionId==='string'?questionId:'','',false);
        }
        result.refresh();
      }
    } catch (failure) {
      if (active.current) {
        setError(errorMessage(failure));
        if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500) { sessionStorage.removeItem(storageKey); setPending(null);voiceSubmission.current=null; result.refresh(); }
        if(type==='start'){voiceActivation.current?.cancel();voiceActivation.current=undefined;}
      }
    } finally { lock.current = false; if (active.current) setBusy(false); }
  }
  if (!state) return <Shell><PageTitle title="Your interview"/>{result.error ? <Alert retry={result.refresh}>{errorMessage(result.error)}</Alert> : <Status>Restoring your conversation…</Status>}<Link to="/dashboard">Back to overview</Link></Shell>
  const terminal=state.workflowManaged && ['COMPLETED','ABORTED'].includes(state.status) && !pending;
  const supportsVoice=browserSupportsVoice();
  const voiceSelected=(state.blueprint?.practice?.answerMode??state.requestedAnswerMode)==='VOICE';
  const voiceReady=voiceSelected&&supportsVoice&&state.capabilities?.voice.available===true;
  const capturing=voiceSelected&&['connecting','listening','speaking','thinking','muted','reconnecting'].includes(voiceStatus);
  const joinDraft=(prefix:string,fragment:string)=>[prefix,fragment].filter(Boolean).join(' ').slice(0,5000);
  const voicePanel=!voiceSelected?null:<VoicePanel key={id} id={id} state={state} events={result.data!.events} disabled={busy||!!pending||!!result.error} browserAvailable={supportsVoice} takeActivation={takeVoiceActivation} onClock={result.refresh} onStatus={setVoiceStatus} onDraft={(text,stable,utteranceId)=>{
    if(!state.currentQuestionId||draftEdited.current)return;
    if(!utteranceId){setAnswer(stableSpeech.current);return;}
    if(speechDraft.current.utteranceId!==utteranceId)speechDraft.current={utteranceId,prefix:stableSpeech.current};
    const {prefix}=speechDraft.current;
    if(stable!==undefined){stableSpeech.current=joinDraft(prefix,stable);rememberDraft(state.currentQuestionId,stableSpeech.current,false);}
    setAnswer(joinDraft(prefix,text));
  }} onFinal={(value:VoiceFinal,restore:boolean)=>{
    if(value.questionId!==state.currentQuestionId)return;
    if(!value.eventId&&transcriptEventId===undefined)return;
    const text=!value.eventId||restore?value.text:draftEdited.current?answer:
      speechDraft.current.utteranceId===value.utteranceId?joinDraft(speechDraft.current.prefix,value.text):value.text;
    stableSpeech.current=text;
    setAnswer(text);setTranscriptEventId(value.eventId||undefined);rememberDraft(value.questionId,text,draftEdited.current,value.eventId);
  }}/>;
  const events = result.data!.events;
  const current = state.questions.find(q => q.id === state.currentQuestionId);
  const coaching=state.blueprint?.intelligence?.coaching===true&&
    (state.blueprint.practice?.goal??(state.blueprint.practice?.mode==='FULL_MOCK'?'MOCK_INTERVIEW':'PRACTICE'))==='PRACTICE';
  const review=state.status==='IN_PROGRESS'&&state.workflowPhase==='REVIEW'&&coaching;
  const root=current?.rootPrimaryId??current?.id;
  const hint=events.filter(e=>e.type==='interviewer.hint'&&e.payload.rootQuestionId===root).at(-1)?.payload.message;
  const hintUsed=typeof hint==='string';
  const children=state.questions.filter(q=>q.workflowPrimaryIndex===current?.workflowPrimaryIndex&&q.kind!=='PRIMARY').length;
  const sqlInteractive=!!state.blueprint?.sqlWorkspace&&current?.sectionName==='SQL';
  const interactive=!!state.blueprint?.interactiveVersion&&(current?.sectionName==='Coding'||current?.sectionName==='System Design');
  const latestWording=events.filter(e=>e.type==='interviewer.rephrase'&&e.payload.questionId===current?.id).at(-1)?.payload.message;
  const spokenQuestion=typeof latestWording==='string'?latestWording:current?.content;
  const running = state.status === 'IN_PROGRESS' && state.workflowPhase==='AWAITING_ANSWER' && !!state.responseStartedAt;
  const retryIds=new Set(events.flatMap(event=>event.type==='question.ready'&&
    (event.payload.dialogue as {intent?:string}|undefined)?.intent==='RETRY_ANSWER'?[event.payload.questionId]:[]));
  const deliveryWait=running?Math.max(0,Date.parse(state.responseStartedAt!)-Date.parse(state.serverTime)):0;
  const remaining = Math.max(0, state.durationSeconds * 1000 - state.elapsedMs - (running ? Math.max(0, now - result.data!.fetchedAt - deliveryWait) : 0));
  const disabled = busy || !!pending || !!result.error;
  const awaitingSnapshot = acknowledged?.questionId === current?.id && state.workflowVersion < (acknowledged?.version ?? 0);
  const canAnswer = !!current && running && state.workflowPhase==='AWAITING_ANSWER' && !state.pendingJobId && !awaitingSnapshot && remaining > 0;
  const failed = state.operation?.status === 'FAILED';
  const legacy = !state.workflowManaged && (state.status !== 'PENDING' || state.questions.length > 0);
  const requests = (type: string) => events.filter(e => e.type === `candidate.${type}` && e.payload.questionId === current?.id).length;
  function submit(event: FormEvent) { event.preventDefault(); if (canAnswer && !disabled && !capturing && answer.trim() && (!interactive || artifactReady) && (!sqlInteractive || sqlReady)) void send('answer', { questionId: current!.id, answer: answer.trim(),...(transcriptEventId?{transcriptEventId}:{}) }); }
  const savedAnswer = current?.answerText ?? (awaitingSnapshot ? acknowledged?.text : undefined);
  const noProcessing = state.processing === 'disabled' || state.processing === 'unavailable' ||
    (!state.processing && ['DELAYED_UNCLAIMED', 'LEASE_EXPIRED'].includes(state.operation?.observation ?? ''));
  const failureCode = state.operation?.errorCode ?? '';
  const failure = ({
    AI_UNAVAILABLE: ['Processing is temporarily unavailable', 'Your progress is saved. You can retry when the interview is available again.'],
    LEASE_EXHAUSTED: ['Processing was interrupted', 'Your progress is saved. Retry to continue from the last saved step.'],
    INVALID_AI_RESPONSE: ['Processing returned an unusable result', 'Your progress is saved. Retry if available, or finish with the work already saved.'],
    PROVIDER_BUDGET_EXHAUSTED: ['Processing limit reached', 'You can finish with the work already saved.'],
    PROVIDER_OUTCOME_UNCERTAIN: ['Processing could not be confirmed', 'You can finish with the work already saved.'],
  } as Record<string, [string, string]>)[failureCode] ?? ['Processing could not continue', 'Your progress is saved.'];
  const retryAllowed = failed && !noProcessing && ['AI_UNAVAILABLE','LEASE_EXHAUSTED','INVALID_AI_RESPONSE'].includes(failureCode);
  const working = !!state.pendingJobId || awaitingSnapshot;
  const phase = ({ PREPARING: 'Preparing interview', READY: 'Ready to begin', GENERATING: 'Preparing a question',
    AWAITING_ANSWER: 'Awaiting your answer', EVALUATING: 'Evaluating your answer', DECIDING: 'Preparing the next question',
    REPHRASING: 'Preparing a clarification', REVIEW: 'Reviewing feedback', JOB_FAILED: 'Processing interrupted' } as Record<string,string>)[state.workflowPhase];
  const stage = state.status === 'PAUSED' ? 'Paused' : busy && pending?.command.type === 'answer' ? 'Saving your answer'
    : awaitingSnapshot ? 'Answer saved' : noProcessing && working && !failed ? 'Waiting to continue' : phase ?? 'Interview setup';
  const seconds = Math.ceil(remaining / 1000);
  const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const totalQuestions = state.blueprint?.total_questions;
  const visibleQuestion = !!current && !legacy && !terminal;
  const history = events.map(event => {
    const question = state.questions.find(q => q.id === event.payload.questionId);
    if (event.type === 'question.ready' && question && !(visibleQuestion && question.id === current?.id))
      return <li key={event.id}><strong>{question.kind === 'PRIMARY' ? question.sectionName : turnLabel(question.kind,retryIds.has(question.id))}</strong><p>{question.content}</p></li>;
    if (event.type === 'answer.accepted' && question?.answerText && (!visibleQuestion || question.id !== current?.id))
      return <li className="history-answer" key={event.id}><strong>Your answer</strong><p className="preserve">{question.answerText}</p></li>;
    if (visibleQuestion && event.type === 'interviewer.hint' && event.payload.rootQuestionId === root) return null;
    if (typeof event.payload.message === 'string' && event.payload.message.trim() &&
        !(event.type === 'interviewer.acknowledgment' && event.payload.message === 'Answer saved.') &&
        (event.type.startsWith('interviewer.') || event.type.startsWith('candidate.')))
      return <li className={event.type.startsWith('candidate.') ? 'history-answer' : ''} key={event.id}><p>{event.payload.message}</p></li>;
    if (['command.pause', 'command.resume', 'question.skipped'].includes(event.type))
      return <li key={event.id}><p className="muted">{event.type === 'command.pause' ? 'Interview paused' : event.type === 'command.resume' ? 'Interview resumed' : 'Question skipped'}</p></li>;
    return null;
  }).filter(Boolean);
  const historyDisclosure = (legacy || history.length > 0) && <details open={legacy || undefined}>
    <summary>Conversation history</summary>
    <ol aria-label="Conversation history" className="interview-history">
      {legacy && state.questions.map(q => <li key={q.id}><p><strong>Saved question</strong></p><p>{q.content}</p>
        {q.answerText && <p className="preserve">{q.answerText}</p>}{q.feedback && <p>{q.feedback}</p>}{q.score !== null && <p>Saved score: {q.score}/10</p>}
      </li>)}
      {history}
    </ol>
  </details>;
  if (terminal) return <Shell interviewReport><Summary state={state}/></Shell>;
  if (state.status === 'READY') {
    const mode = state.blueprint?.practice?.mode;
    return <Shell><section className="interview-ready" aria-labelledby="ready-title">
      <div className="ready-brand"><Mark/>Aperture</div>
      <h1 id="ready-title" ref={readyTitle} tabIndex={-1} data-page-title>Ready to start</h1>
      <p className="ready-role">{state.jobTitle}</p>
      <dl className="ready-details">
        <div><dt>Format</dt><dd>{(mode && modeGuide[mode]?.title) || 'Interview practice'}</dd></div>
        <div><dt>Primary questions</dt><dd>{totalQuestions}</dd></div>
        <div><dt>Response time</dt><dd>{Math.round(state.durationSeconds / 60)} minutes</dd></div>
      </dl>
      <p className="ready-note">{state.firstQuestionPrepared ? (voiceReady&&voiceSelection.consent?'Your first question is ready. A short reading allowance protects your response time.':'Your first question is ready. The timer starts when you begin.') : 'Your plan is ready. The timer starts when your first question appears.'}</p>
      {voiceReady&&<VoiceReady selection={voiceSelection} onSelection={setVoiceSelection}/>}
      {voiceSelected&&!voiceReady&&<p>Voice is unavailable here. You can start in text.</p>}
      {!!result.error && <Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}
      {error && <Alert>{error}</Alert>}
      {pending && !busy && <Alert>Confirm your last action to check whether it was saved.
        <button type="button" onClick={() => void send(pending.command.type, pending.command.payload, pending)}>Confirm last request</button>
      </Alert>}
      <button type="button" className="button ready-start" disabled={disabled} onClick={event => {
        focusFirstQuestion.current = true;
        if(voiceReady&&voiceSelection.consent){
          voiceActivation.current?.cancel();
          try{voiceActivation.current=voiceFromGesture(voiceSelection.microphone||undefined,voiceSelection.speaker||undefined);}
          catch{setVoiceStartError(true);}
        }
        enterFullscreen(event.currentTarget);
        void send('start',voiceActivation.current?{voice:true}:{});
      }}>{busy ? 'Starting interview…' : 'Start Interview'}</button>
      <button type="button" className="text-button ready-cancel" disabled={disabled} onClick={() => setConfirm('cancel')}>Cancel interview</button>
      {state.blueprint?.assessmentSource==='SIMULATED'&&<p className="muted">Simulated questions and assessments</p>}
      {confirm === 'cancel' && <Confirmation title="Cancel this practice?" detail="This interview will close." label="Cancel practice"
        close={() => setConfirm(null)} confirm={() => { setConfirm(null); void send('cancel'); }}/>}
    </section></Shell>;
  }

  return <Shell><div className={'interview-room' + (interactive || sqlInteractive ? ' interview-room--workspace' : '')}>
    <header className="interview-session">
      <div className="session-identity"><p role="status" className="session-stage">{stage}</p><h1 data-page-title tabIndex={-1}>{state.jobTitle}</h1>
        {state.blueprint?.assessmentSource==='SIMULATED'&&<p className="session-stage">Simulated interview</p>}</div>
      <div className="session-clock"><time dateTime={'PT' + seconds + 'S'} aria-label="Response time remaining">{time}</time>
        <span>{running ? 'Response time left' : review ? 'Response timer paused during feedback' : !state.currentQuestionId && !state.startedAt ? 'Response budget' : 'Timer stopped'}</span></div>
      <div className="session-actions">
        {state.status === 'PAUSED' && <button type="button" disabled={disabled} onClick={() => void send('resume')}>Resume interview</button>}
        {(running||review) && remaining > 0 && <button type="button" disabled={disabled} onClick={() => void send('pause')}>Pause interview</button>}
        {state.workflowManaged && ['IN_PROGRESS','PAUSED'].includes(state.status) && !state.finishRequested &&
          <button type="button" disabled={disabled} onClick={() => setConfirm('finish')}>Finish interview</button>}
      </div>
    </header>
    {fullscreenNotice && state.startedAt && <p className="fullscreen-fallback" role="status">You can continue the interview in this window.</p>}

    {!!result.error && <Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}{error && <Alert>{error}</Alert>}
    {pending && !busy && <Alert>Confirm your last action to check whether it was saved.
      <button className="button secondary" onClick={() => void send(pending.command.type, pending.command.payload, pending)}>Confirm last request</button>
    </Alert>}

    <section className="interview-focus" aria-label="Interview conversation">
      {legacy ? <Alert>This earlier interview is available for review. <Link to="/practice/new">Start a new interview</Link></Alert> :
        <>
          {visibleQuestion && <div className="interview-question" aria-label="Current question">
            <div className="question-meta">
              <span>{current!.kind === 'PRIMARY' ? 'Question' : turnLabel(current!.kind,retryIds.has(current!.id)) + ' to question'} {current!.workflowPrimaryIndex ?? state.currentPrimaryIndex}{totalQuestions ? ' of ' + totalQuestions : ''}</span>
              {current?.sectionName && <span>{current.sectionName}</span>}
            </div>
            <h2 className="sr-only" ref={questionTitle} tabIndex={-1}>Current question</h2><p>{spokenQuestion}</p>{current?.sectionName==='SQL'&&!sqlInteractive&&<div className="small muted">SQL discussion — no query execution</div>}
            {events.at(-1)?.type === 'interviewer.repeat' && <span className="sr-only" role="status">Question repeated</span>}
          </div>}
          {coaching && hintUsed && <p className="interview-hint" role="status"><strong>Practice hint</strong> {hint}</p>}

          {state.status === 'PENDING' && <div className="interview-state"><h2>Prepare your interview</h2><button className="button" disabled={disabled} onClick={() => void send('prepare', { experienceLevel: 'junior', durationMinutes: 30, maxFollowups: 1, dialogueMode: 'professional', prepareFirstQuestion: true })}>Prepare saved draft</button></div>}
          {state.status === 'PAUSED' && <Status>Your response timer is stopped. Resume when you’re ready.</Status>}

          {savedAnswer && !canAnswer && <section className="interview-saved" aria-label="Saved answer"><div><h3>Your answer</h3><span>Saved</span></div><p className="preserve">{savedAnswer}</p></section>}
          {failed || (working && state.status !== 'PAUSED') ? <section
            className={'interview-state' + (!failed && !noProcessing && visibleQuestion ? ' interview-processing' : '')}
            aria-label="Interview processing status">
            <h2 className={!failed && !noProcessing && visibleQuestion ? 'sr-only' : undefined}>
              {failed ? failure[0] : noProcessing ? 'Waiting for processing to resume' : stage}
            </h2>
            <p role="status">{failed ? failure[1] : noProcessing ? 'Your progress is saved. This screen updates when processing resumes.'
              : state.status === 'PREPARING' ? 'We’re preparing your interview plan.'
              : state.workflowPhase === 'EVALUATING' ? 'Your response time resumes when the next question is ready.'
              : 'The response timer will start when the question is ready.'}</p>
            {retryAllowed && <button type="button" disabled={disabled} onClick={() => void send('retry', { jobId: state.operation!.id })}>Retry processing</button>}
          </section> : null}

          {review && current?.evaluation && <section aria-label="Practice feedback" className="interview-state">
            <h2>Practice feedback</h2><p role="status">{state.blueprint?.assessmentSource==='SIMULATED'
              ? 'Simulated test assessment'
              : 'Advisory interpretation: '+current.evaluation.interpretation?.classification.toLowerCase()+'. This is an AI-informed interpretation, not a verified fact.'}</p>
            <p>{current.evaluation.feedback}</p>
            {current.evaluation.strengths.length>0&&<p><strong>Demonstrated</strong> {current.evaluation.strengths[0]}</p>}
            <p>{current.score}/10 · {current.evaluation.interpretation?.assisted ? 'Assisted practice' : 'Unassisted response'}</p>
            <ul>{current.evaluation.improvements.filter(text=>text!==current.evaluation!.feedback).map((text,index) => <li key={index}>{text}</li>)}</ul>
            <div className="actions">
              <button className="button" disabled={disabled} onClick={() => void send('continue',{questionId:current.id})}>Continue interview</button>
              {children < state.maxFollowups && <button disabled={disabled || remaining <= 0} onClick={() => void send('retry_answer',{questionId:current.id})}>Retry this question</button>}
              {!hintUsed && <button disabled={disabled || remaining <= 0} onClick={() => void send('hint',{questionId:current.id})}>Request practice hint</button>}
            </div>
          </section>}

          {voiceStartError&&<Alert>Voice could not start. You can answer in text.</Alert>}
          {voicePanel}
          {sqlInteractive && <SqlWorkspace key={root} id={id} root={root!} disabled={disabled || !canAnswer} onSelect={selectSql} onWorkflowVersion={version => {workflowVersion.current=Math.max(workflowVersion.current,version);}} refresh={result.refresh}/>}
          {interactive && <InteractiveWorkspace key={root} id={id} root={root!} version={state.workflowVersion} disabled={disabled || !canAnswer} onUse={selectArtifact} onWorkflowVersion={version => {workflowVersion.current=Math.max(workflowVersion.current,version);}} refresh={result.refresh}/>}

          {canAnswer && <form className="interview-answer" data-question-id={current!.id} onSubmit={submit}>
            <label htmlFor="answer">Your answer</label>
            <textarea ref={entry} id="answer" rows={5} maxLength={interactive || sqlInteractive ? 800 : 5000} value={answer} disabled={disabled}
              onChange={event => {setAnswer(event.target.value);if(voiceSelected){draftEdited.current=true;rememberDraft(current!.id,event.target.value,true,transcriptEventId);}}} onKeyDown={event => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }} placeholder="Type your answer" aria-describedby="answer-help"/>
            <div className="answer-footer"><span id="answer-help">{answer.length}/{interactive || sqlInteractive ? 800 : 5000} · Ctrl/⌘ + Enter</span>
              <button className="button" disabled={disabled || capturing || !answer.trim() || (interactive && !artifactReady) || (sqlInteractive && !sqlReady)}>
                {busy && pending?.command.type === 'answer' ? 'Saving answer…' : sqlInteractive ? 'Submit Solution' : interactive ? (current!.sectionName === 'Coding' ? 'Submit solution' : 'Submit design') : 'Submit answer'}
              </button>
            </div>
            <div className="interview-tools">
              {coaching && !hintUsed && <button type="button" disabled={disabled} onClick={() => void send('hint',{questionId:current!.id})}>Request practice hint</button>}
              {requests('rephrase') + requests('clarify') < 2 && <>
                <button type="button" disabled={disabled} onClick={() => void send('rephrase',{questionId:current!.id})}>Rephrase question</button>
                {state.blueprint?.dialoguePolicy && <button type="button" disabled={disabled} onClick={() => void send('clarify',{questionId:current!.id})}>Clarify question</button>}
              </>}
              {requests('repeat') < 3 && (!voiceSelected||['off','unavailable'].includes(voiceStatus)) && <button type="button" disabled={disabled} onClick={() => void send('repeat',{questionId:current!.id})}>Repeat question</button>}
              <button type="button" disabled={disabled} onClick={() => void send('skip',{questionId:current!.id})}>Skip question</button>
            </div>
            {current?.sectionName==='SQL'&&state.blueprint?.dialoguePolicy&&requests('rephrase')+requests('clarify')<2&&
              <details key={current.id} className="scenario-clarification">
                <summary>Ask about the SQL scenario</summary>
                <label>What needs clarification?<textarea name="clarification" rows={2} maxLength={250}
                  placeholder="For example, do customers with no matching orders appear in the output?"/></label>
                <button type="button" disabled={disabled} onClick={event=>{
                  const request=String(new FormData(event.currentTarget.form!).get('clarification')??'').trim();
                  void send('clarify',{questionId:current.id,...(request?{request}:{})});
                }}>Request clarification</button>
              </details>}
          </form>}
          {running && !remaining && <Status>Your response time has ended. Your answers are saved.</Status>}
        </>}
      <p className="sr-only" role="status">{canAnswer ? 'Question ready' : ''}</p>
    </section>

    <div className="interview-records">
      {historyDisclosure}
      {state.blueprint && <details><summary>Interview plan</summary><ol className="interview-plan">
        {state.blueprint.sections.map((section,index) => <li key={index} aria-current={index === current?.sectionIndex ? 'step' : undefined}>
          <span>{section.name}</span><span>{section.question_count} {section.question_count === 1 ? 'question' : 'questions'}</span>
        </li>)}
      </ol></details>}
      {state.workflowManaged && <button type="button" className="text-button muted" disabled={disabled} onClick={() => setConfirm('cancel')}>Cancel interview</button>}
    </div>
    {confirm && <Confirmation title={confirm === 'finish' ? 'Finish this practice?' : 'Cancel this practice?'} detail="Submitted answers will be retained. You cannot continue this session after closing it." label={confirm === 'finish' ? 'Finish and view summary' : 'Cancel practice'} close={() => setConfirm(null)} confirm={() => { setConfirm(null); void send(confirm); }}/>}
  </div></Shell>;
}
