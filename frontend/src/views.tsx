import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage, type History, type HistoryFilter, type Snapshot } from './api';
import { useAuth } from './auth';
import { usePolling } from './state';
import { Alert, Badge, Empty, Icon, PageTitle, Status } from './components';
import { EvidenceReport, historicalFixtureMismatch } from './Reports';
import { modeGuide } from './design-content';
import { ResumeInvitation } from './InterviewContext';
import { ReportDownload } from './ReportDownload';

export { Shell } from './AppShell';
export { Setup } from './PracticeSetup';

type HistoryItem=History['items'][number];
const terminal=(status:string)=>['COMPLETED','ABORTED'].includes(status);
const actionLabels={RESUME:'Resume interview',DETAILS:'View session details',PARTIAL:'View partial summary',REPORT:'View report'};

function HistoryRow({item,exportable=false}:{item:HistoryItem;exportable?:boolean}){
  const access=item.reportAccess;
  return <article className="history-row">
    <div className="history-title"><h3>{item.jobTitle}</h3><p>{new Date(item.createdAt).toLocaleDateString(undefined,{dateStyle:'medium'})}
      {' · '+Math.round(item.durationSeconds/60)+' min response budget'}</p></div>
    <Badge status={item.status}/>
    <div className="history-actions"><Link to={'/interview/'+item.id}>{actionLabels[access?.action??(terminal(item.status)?'DETAILS':'RESUME')]} <Icon name="arrow"/></Link>
      {exportable&&access?.pdf&&<ReportDownload id={item.id} partial={access.partial}/>}</div>
  </article>;
}

export function Dashboard({ view = 'overview' }: { view?: 'overview' | 'interviews' | 'progress' }) {
  const auth=useAuth();
  const [filter,setFilter]=useState<HistoryFilter|undefined>();
  const [cursor,setCursor]=useState<string|undefined>();
  const [previous,setPrevious]=useState<Array<string|undefined>>([]);
  const overview=view==='overview';
  const progress=view==='progress';
  const load=useCallback(async(signal:AbortSignal)=>{
    if(overview){
      const [active,assessed]=await Promise.all([api.history(undefined,signal,'active'),api.history(undefined,signal,'assessed')]);
      return {history:active,active:active.items.find(item=>!terminal(item.status)&&item.reportAccess?.action!=='DETAILS'),latest:assessed.items.find(item=>item.reportAccess?.pdf),reports:[]};
    }
    const history=await api.history(cursor,signal,progress?'assessed':filter);
    const reports=progress?await Promise.all(history.items.map(async item=>{
      try{return {item,report:await api.report(item.id,signal)};}
      catch{signal.throwIfAborted();return {item,report:null};}
    })):[];
    return {history,active:undefined,latest:undefined,reports};
  },[cursor,filter,overview,progress]);
  const result=usePolling(load,10000);
  const history=result.data?.history;
  const active=result.data?.active;
  const latest=result.data?.latest;
  const name=auth.user?.name?.split(' ')[0];
  const reports=result.data?.reports.filter(({report})=>report&&report.evaluated>0&&!historicalFixtureMismatch(report.detail))??[];
  return <>
    <PageTitle title={overview?(name?`Welcome back, ${name}.`:'Overview'):progress?'Progress':'My Interviews'}>
      {overview?'Continue an interview or choose a focus for your next session.':progress?'Review evidence from your assessed answers.':'Find your saved interviews and pick up where you left off.'}
    </PageTitle>
    {overview&&<ResumeInvitation/>}
    {!!result.error&&<Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}
    {overview&&active&&<section className="continue-banner" aria-label="Continue your interview">
      <div><Badge status={active.status}/><h2>{active.jobTitle}</h2></div>
      <Link className="button" to={'/interview/'+active.id}>Resume interview <Icon name="arrow"/></Link>
    </section>}
    {overview&&<section className="mode-launcher" aria-labelledby="mode-heading"><div className="section-header"><h2 id="mode-heading">What would you like to practice?</h2></div>
      <div className="mode-links">{Object.entries(modeGuide).map(([id,mode])=><Link to={'/practice/new?mode='+id} key={id}><div><h3>{mode.title}</h3><p>{mode.description}</p></div><Icon name="arrow"/></Link>)}</div>
    </section>}
    {overview&&latest&&<section aria-label="Latest assessed interview"><h2>Latest result</h2><HistoryRow item={latest}/></section>}
    {view==='interviews'&&<>
      <label className="history-filter">Show interviews<select value={filter??''} onChange={event=>{
        setFilter((event.target.value||undefined) as HistoryFilter|undefined);setCursor(undefined);setPrevious([]);
      }}><option value="">All interviews</option><option value="active">Active and drafts</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
      {result.loading?<Status>Loading your interviews…</Status>:history?.items.length?<div className="history-list">
        {history.items.map(item=><HistoryRow key={item.id} item={item} exportable/>)}
      </div>:history&&<Empty title={filter?'No interviews in this view':'No saved interviews yet'}>{filter?'Choose another status to see more sessions.':<Link to="/practice/new">Configure an interview</Link>}</Empty>}
    </>}
    {progress&&<aside aria-label="Saved assessment progress">
      {result.loading?<Status>Loading assessments…</Status>:reports.length?<ul className="score-history">{reports.map(({item,report})=><li key={item.id}>
        <h2><Link to={'/interview/'+item.id}>{item.jobTitle}</Link></h2>
        <p>{report!.evaluated} assessed {report!.evaluated===1?'answer':'answers'}{report!.assessmentSource==='SIMULATED'?' · Simulated test assessment':''}</p>
        {report!.detail?.priorities[0]&&<p>{report!.detail.priorities[0].exercise}</p>}
      </li>)}</ul>:history&&<Empty title="No assessed answers yet"><p>Complete an interview to see saved assessment results here.</p><Link to="/practice/new">Configure an interview</Link></Empty>}
    </aside>}
    {!overview&&(previous.length>0||history?.nextCursor)&&<div className="pagination">
      <button disabled={!previous.length} onClick={()=>{const next=[...previous];setCursor(next.pop());setPrevious(next);}}>Previous</button>
      <button disabled={!history?.nextCursor} onClick={()=>{setPrevious(p=>[...p,cursor]);setCursor(history?.nextCursor??undefined);}}>Next page</button>
    </div>}
  </>;
}

export function Summary({state}:{state:Snapshot}){
  const load=useCallback((signal:AbortSignal)=>api.reportView(state.id,signal),[state.id]);
  const result=usePolling(load,30000);
  const data=result.data;
  const view=data?.presentation;
  const report=data?.summary;
  const noSnapshot=result.error instanceof Error&&'status' in result.error&&result.error.status===409;
  const heading=state.status==='ABORTED'?'Your practice has been saved.':noSnapshot?'Interview details':'Interview feedback';
  const showAverage=report&&view&&!view.historicalMismatch&&report.evaluated>=3&&report.meanScore10!==null;
  return <>
    <div className="report-heading"><PageTitle title={heading}>{state.jobTitle}{view?' · '+view.mode+' · '+view.goal:''}</PageTitle>
      {view?.pdf&&<ReportDownload id={state.id} partial={view.partial}/>}</div>
    {!!result.error&&!noSnapshot&&<Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}
    {noSnapshot&&<section><p>This earlier session has no saved report.</p>{state.questions.map(question=>
      <details key={question.id}><summary>{question.topic??question.sectionName??'Saved question'}</summary><p>{question.content}</p>
        {question.answerText&&<p className="preserve">{question.answerText}</p>}</details>)}</section>}
    {result.loading&&<Status>Loading your report…</Status>}
    {report&&view&&<>
      <section className="report-outcome" aria-label="Interview outcome">
        <div><h2>{view.outcome}</h2>{view.partial&&<p>Partial report</p>}<p>{view.source}</p>{view.sql&&<p>{view.sql}</p>}
          <p className="small muted"><time dateTime={view.date}>{new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(view.date))} UTC</time>
            {' · '+view.durationSeconds/60+' min response budget'}</p>
          {showAverage&&<p>{report.meanScore10!.toFixed(1)}/10 average across {report.evaluated} evaluated answers</p>}
          {report.evaluated===0&&<p>No saved assessments are available.</p>}
        </div>
        <dl className="report-coverage">
          <div><dt>Primary questions asked</dt><dd>{report.primaryAsked} of {report.plannedPrimaryQuestions}</dd></div>
          <div><dt>Follow-up turns</dt><dd>{view.followUps}</dd></div>
          <div><dt>Clarification requests</dt><dd>{view.clarifications}</dd></div>
          <div><dt>Retry attempts</dt><dd>{view.retries}</dd></div>
          <div><dt>Answers assessed</dt><dd>{report.evaluated} of {report.answered}</dd></div>
        </dl>
      </section>
      {report.detail?<EvidenceReport report={report.detail} presentation={view}/>:view.rows.length>0&&<section>
        <h2>Question-by-question feedback</h2>{view.rows.map(row=><details key={row.id}><summary>{row.label} · {row.topic??row.section??'Saved question'}</summary>
          <p>{row.question}</p>{row.answer&&<p className="preserve">{row.answer}</p>}<p>{row.feedback??'No saved assessment is available.'}</p></details>)}
      </section>}
    </>}
    <div className="actions report-return"><Link to="/dashboard">Back to overview</Link></div>
  </>;
}
