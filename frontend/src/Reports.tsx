import { turnLabel } from '../../backend/src/interviews/turn-label';
import type { ReportPresentation } from './api';
import { historicalFixtureMismatch } from '../../backend/src/interviews/historical-fixture';
export { historicalFixtureMismatch };
import { z } from 'zod';
const PracticeTarget=z.object({version:z.literal('competency-map-v1'),category:z.enum(['TECHNICAL','PROJECT','BEHAVIORAL','CODING','SYSTEM_DESIGN','SQL']),topic:z.string().min(1).max(128),questionId:z.string(),claimId:z.string(),sectionIndex:z.number().int().nonnegative()});
const Criteria=z.object({technical_accuracy:z.number(),completeness:z.number(),reasoning:z.number(),clarity:z.number()});
const Assessment=z.object({round:z.enum(['TECHNICAL','PROJECT','BEHAVIORAL','CODING','SYSTEM_DESIGN','SQL']),rubric_version:z.string(),prompt_version:z.string(),uncertainty:z.enum(['LOW','MEDIUM','HIGH']),uncertainty_code:z.string(),execution_status:z.string().optional()});
export const assessmentSources = ['SIMULATED','PROVIDER','MIXED','UNKNOWN'] as const;
const criterionLabel=(name:string,round?:string)=>name==='technical_accuracy'?(round==='CODING'?'Correctness reasoning (server unverified)':round==='SYSTEM_DESIGN'?'Requirements and design reasoning':round==='BEHAVIORAL'?'Example consistency':round==='PROJECT'?'Engineering consistency':round==='SQL'?'SQL reasoning (not executed)':'Technical accuracy'):(name.charAt(0).toUpperCase()+name.slice(1)).replaceAll('_',' ');
const Dimensions=z.enum(['technical_accuracy','completeness','reasoning','clarity']);
export const EvidenceReportSchema=z.object({version:z.literal(1),interactiveVersion:z.string().optional(),rubricVersion:z.string(),promptVersion:z.string(),configuredModel:z.string().optional(),assessmentSource:z.enum(assessmentSources).optional(),aggregation:z.string(),uncertainty:z.string(),sourceHash:z.string(),inputs:z.object({resumeVersionId:z.string().nullable(),jdVersionId:z.string().nullable(),comparison:z.array(z.object({requirement:z.string(),status:z.string(),quote:z.string(),uncertainty:z.string()}))}),sections:z.array(z.object({name:z.string(),round:z.string().optional(),index:z.number(),plannedPrimary:z.number(),primaryAsked:z.number().int().nonnegative().optional(),asked:z.number(),evaluated:z.number(),unscored:z.number(),meanScore10:z.number().nullable(),criteria:Criteria.partial().nullable().or(z.record(z.string(),z.number().nullable()))})),answers:z.array(z.object({codeExecution:z.array(z.object({eventId:z.string(),result:z.object({status:z.string(),durationMs:z.number(),stdout:z.string(),engine:z.string(),provenance:z.literal('BROWSER_REPORTED_UNTRUSTED'),authoritative:z.literal(false),cases:z.array(z.object({id:z.string(),status:z.string(),output:z.unknown().optional(),stdout:z.string().optional(),error:z.string().optional()}))})})).optional(),sql:z.object({revisionId:z.string(),query:z.string(),provenance:z.literal('BROWSER_REPORTED_UNTRUSTED'),problem:z.object({id:z.string(),version:z.string(),fingerprint:z.string()}),attempts:z.array(z.object({eventId:z.string(),result:z.object({status:z.string(),durationMs:z.number(),matched:z.number(),total:z.number(),authoritative:z.literal(false)})}))}).optional(),interpretation:z.object({classification:z.string(),advisory:z.literal(true),assisted:z.boolean()}).optional(),artifact:z.object({eventId:z.string(),kind:z.enum(['CODING','SYSTEM_DESIGN','SQL']),revision:z.number(),sourceHash:z.string(),problem:z.object({id:z.string(),version:z.number()}),data:z.unknown()}).optional(),assessment:Assessment.optional(),questionId:z.string(),questionTurnId:z.string(),answerTurnId:z.string(),evaluationTurnId:z.string().nullable(),kind:z.string().optional(),assessmentSource:z.enum(assessmentSources).optional(),question:z.string(),answer:z.string(),sectionIndex:z.number(),scores:Criteria.nullable(),totalScore:z.number().nullable(),evaluation:z.unknown()})),claims:z.array(z.object({id:z.string(),kind:z.enum(['feedback','strength','improvement']),text:z.string(),dimension:Dimensions,quote:z.string(),quoteStart:z.number(),questionId:z.string(),questionTurnId:z.string(),answerTurnId:z.string(),evaluationTurnId:z.string(),uncertainty:z.string()})),priorities:z.array(z.object({dimension:Dimensions,sectionName:z.string().optional(),priority:z.number(),claimIds:z.array(z.string()),questionIds:z.array(z.string()),exercise:z.string(),target:PracticeTarget.optional()}))}).superRefine((r,ctx)=>{
  const seen=new Set<string>();
  for(const c of r.claims){const answer=r.answers.find(a=>a.questionId===c.questionId);if(seen.has(c.id)||!answer||answer.answerTurnId!==c.answerTurnId||answer.questionTurnId!==c.questionTurnId||answer.evaluationTurnId!==c.evaluationTurnId||answer.answer.slice(c.quoteStart,c.quoteStart+c.quote.length)!==c.quote)ctx.addIssue({code:'custom',message:'Invalid report evidence'});seen.add(c.id);}
  if (new Set(r.answers.map(a=>a.questionId)).size!==r.answers.length ||
      new Set(r.answers.map(a=>a.answerTurnId)).size!==r.answers.length ||
      r.answers.some(a=>a.totalScore!==null&&(!a.scores||!a.evaluationTurnId||
        Object.values(a.scores).reduce((total,value)=>total+value,0)!==a.totalScore)))
    ctx.addIssue({code:'custom',message:'Invalid answer assessment'});
  for (const p of r.priorities) {
    const target=p.target;
    if (p.claimIds.some(id=>!seen.has(id))||p.questionIds.some(id=>!r.answers.some(a=>a.questionId===id)) ||
        (target && (!p.claimIds.includes(target.claimId)||!p.questionIds.includes(target.questionId)||
          !r.claims.some(c=>c.id===target.claimId&&c.questionId===target.questionId&&c.dimension===p.dimension&&c.kind==='improvement')||
          !r.answers.some(a=>a.questionId===target.questionId&&a.sectionIndex===target.sectionIndex))))
      ctx.addIssue({code:'custom',message:'Invalid practice evidence'});
  }
});
export type DetailedReport=z.infer<typeof EvidenceReportSchema>;
const CodeExecutionSchema=z.array(z.object({eventId:z.string(),result:z.object({status:z.string(),durationMs:z.number(),stdout:z.string(),engine:z.string(),provenance:z.literal('BROWSER_REPORTED_UNTRUSTED'),authoritative:z.literal(false),cases:z.array(z.object({id:z.string(),status:z.string(),output:z.unknown().optional(),stdout:z.string().optional(),error:z.string().optional()}))})}));
function CodeExecutionEvidence({value}:{value:unknown}){const parsed=CodeExecutionSchema.safeParse(value);if(!parsed.success||!parsed.data.length)return null;return <details><summary>Browser code execution observations</summary><p>Candidate-controlled browser results; not server-verified and not used as scoring evidence.</p>{parsed.data.map(attempt=><article key={attempt.eventId}><p>{attempt.result.status} · {Math.round(attempt.result.durationMs)} ms · {attempt.result.engine}</p>{attempt.result.stdout&&<pre>{attempt.result.stdout}</pre>}<ul>{attempt.result.cases.map((c,i)=><li key={`${c.id}-${i}`}>{c.id}: {c.status}{c.output!==undefined?` · ${JSON.stringify(c.output)}`:''}{c.error?` · ${c.error}`:''}</li>)}</ul><p className="small evidence-ref">Evidence event: {attempt.eventId}</p></article>)}</details>;}
function openAnswer(id:string){
  const element=document.getElementById('report-answer-'+id);
  if(element instanceof HTMLDetailsElement)element.open=true;
}
function ClaimEvidence({claim,report}:{claim:DetailedReport['claims'][number];report:DetailedReport}) {
  const index=report.answers.findIndex(a=>a.questionId===claim.questionId);
  return <details className="claim-evidence"><summary>View evidence · Answer {index+1}</summary><blockquote>{claim.quote}</blockquote><p className="muted">{claim.uncertainty}</p><a href={`#report-answer-${claim.questionId}`} onClick={()=>openAnswer(claim.questionId)}>Read the full answer</a><details><summary>Evidence audit</summary><dl className="evidence-ref"><dt>Question turn</dt><dd>{claim.questionTurnId}</dd><dt>Answer turn</dt><dd>{claim.answerTurnId}</dd><dt>Evaluation turn</dt><dd>{claim.evaluationTurnId}</dd><dt>Answer characters</dt><dd>{claim.quoteStart}–{claim.quoteStart+claim.quote.length}</dd></dl></details></details>;
}
export function EvidenceReport({report,presentation}:{report:DetailedReport;presentation?:ReportPresentation}){
 const historicalMismatch=presentation?.historicalMismatch??historicalFixtureMismatch(report);
 const visibleClaims=historicalMismatch?[]:report.claims;
 const seen=new Set<string>();
 const strengths=visibleClaims.filter(c=>{
   if(c.kind!=='strength')return false;
   const wording=c.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
   if(seen.has(wording))return false;
   seen.add(wording);
   return true;
 });
 const priorities=historicalMismatch?[]:report.priorities;
 const answerIndex=new Map(report.answers.map((answer,index)=>[answer.questionId,{answer,index}]));
 const turns=presentation?.rows.map(row=>({row,saved:answerIndex.get(row.id)}))
   ?? report.answers.map((answer,index)=>({row:undefined,saved:{answer,index}}));
 const targets=[...new Map(priorities.flatMap(p=>p.target?[[p.target.category+'|'+p.target.topic,p.target] as const]:[])).values()];
 return <section aria-label="Evidence-linked report" className="evidence-report">
  <p className="privacy-note">{historicalMismatch
    ? 'This saved report contains unrelated fixture feedback. The original assessment is available in Methodology. Its scores and recommendations cannot be used to assess your performance.'
    : report.assessmentSource==='SIMULATED'?'Simulated scores are for testing only.':report.uncertainty}</p>
  <div className="report-opening">
    <section id="report-next"><h2>Next practice</h2>
      {priorities.length?<><p>{priorities[0].exercise}</p>{targets[0]&&<a className="button" href={'/practice/new?'+new URLSearchParams({goal:'PRACTICE',mode:'CUSTOM',category:targets[0].category,topic:targets[0].topic})}>Practice {targets[0].topic}</a>}</>:<p>No supported practice recommendation is available.</p>}
    </section>
    <section id="report-strengths"><h2>What you demonstrated</h2>
      {strengths.length?<><p>{strengths[0].text}</p><ClaimEvidence claim={strengths[0]} report={report}/></>:<p>Not enough evidence to identify strengths.</p>}
    </section>
  </div>
  <nav className="report-navigation" aria-label="Report sections"><a href="#report-priorities">Improvements</a><a href="#report-answers">Your answers</a><a href="#report-method">Methodology</a></nav>
  <section className="report-rounds" aria-labelledby="report-rounds-title"><h2 id="report-rounds-title">Section results</h2>
    {report.sections.map(s=><div key={s.index}><strong>{s.name}</strong>
      <p>{s.primaryAsked===undefined? s.plannedPrimary+' planned primaries' : s.primaryAsked+' of '+s.plannedPrimary+' primaries asked'} · {s.evaluated} evaluated</p>
      {!historicalMismatch&&<span>{s.meanScore10===null?'Unscored':s.meanScore10.toFixed(2)+'/10'}</span>}
    </div>)}
  </section>
  <div className="report-insights">
    <section id="report-priorities"><h2>What to improve</h2>{priorities.length?priorities.map((p,index)=><article className="practice-priority" key={p.dimension+index}>
      <h3>{criterionLabel(p.dimension,p.target?.category)}</h3>{report.sections.length>1&&p.sectionName&&<p className="muted">{p.sectionName}</p>}<p>{p.exercise}</p>
      <div className="actions">{p.questionIds.map(id=><a href={'#report-answer-'+id} key={id} onClick={()=>openAnswer(id)}>Review answer {report.answers.findIndex(a=>a.questionId===id)+1}</a>)}</div>
    </article>):<p>{report.interactiveVersion&&!historicalMismatch?'Find the improvement suggestions in each evaluated answer below.':'There is insufficient evidence to recommend a specific improvement.'}</p>}</section>
  </div>
  <h2 id="report-answers">Question-by-question feedback</h2>{turns.map(({row,saved},turnIndex)=>{
    if(!saved){
      if(!row)return null;
      return <details className="review-card" key={row.id}>
        <summary>Question {turnIndex+1} · {row.label} · {row.topic??row.section??'Saved question'} · {row.skipped?'Skipped':'Not answered'}</summary>
        <p>{row.question}</p>{row.answer&&<p className="preserve">{row.answer}</p>}
      </details>;
    }
    const {answer:a,index}=saved;
    const label=row?.label??turnLabel(a.kind??'PRIMARY');
    return <details className="review-card" key={a.questionId} id={'report-answer-'+a.questionId} tabIndex={-1}>
    <summary><span className="answer-index">Answer {index+1} · {label}</span><span>{row?.topic??row?.section??'Saved answer'}</span>
      {!historicalMismatch&&<span className="score-chip">{a.totalScore===null?'Not evaluated':a.totalScore+'/10'}</span>}</summary>
    <div className="answer-breakdown">
      <h3>{a.question}</h3>
      <p className="preserve">{a.answer}</p>
      {a.scores&&!historicalMismatch&&<div className="rubric">{Object.entries(a.scores).map(([name,score])=><div key={name}><span>{criterionLabel(name,a.assessment?.round)}</span><strong>{score}/{({ technical_accuracy:4,completeness:3,reasoning:2,clarity:1 } as Record<string,number>)[name]}</strong></div>)}</div>}
      {visibleClaims.filter(c=>c.questionId===a.questionId).filter((c,i,claims)=>claims.findIndex(other=>other.text===c.text)===i).map(c=><div className="assessment" key={c.id}><h4>{c.kind==='feedback'?'Feedback':c.kind==='strength'?'Demonstrated':'To improve'}</h4><p>{c.text}</p><ClaimEvidence claim={c} report={report}/></div>)}
      {a.totalScore===null&&<p className="muted">This saved answer has no assessment.</p>}
      {a.interpretation?.assisted&&<p className="muted">This answer used practice assistance.</p>}
      {!historicalMismatch&&a.assessment?.uncertainty==='HIGH'&&<p className="muted">The available evidence limits this assessment.</p>}
      {a.sql&&<details><summary>SQL query and browser execution evidence</summary><pre>{a.sql.query}</pre><p>Browser results are unverified and excluded from scoring.</p>{a.sql.attempts.map((attempt,i)=><p key={attempt.eventId}>Run {i+1} · {attempt.result.status} · {attempt.result.matched}/{attempt.result.total} public cases</p>)}</details>}
      {a.artifact&&<details><summary>Submitted artifact revision {a.artifact.revision}</summary><p>{a.artifact.kind==='CODING'?'Browser execution is unverified.':'Saved candidate artifact and assumptions.'}</p><pre className="artifact-snapshot">{JSON.stringify(a.artifact.data,null,2)}</pre></details>}
      <CodeExecutionEvidence value={a.codeExecution}/>
    </div></details>;
  })}{!report.answers.length&&<p>No answers were submitted.</p>}
  {!!presentation?.interactions.length&&<details><summary>Clarification and rephrasing</summary>
    {presentation.interactions.map(turn=><div key={turn.id}><strong>{turn.label}</strong><p>{turn.text}</p></div>)}
  </details>}
  {targets.slice(1).map(target=><a className="button" key={target.category+'|'+target.topic} href={'/practice/new?'+new URLSearchParams({goal:'PRACTICE',mode:'CUSTOM',category:target.category,topic:target.topic})}>Practice {target.topic}</a>)}
  <details id="report-method" className="panel report-audit"><summary>Methodology & audit</summary>
    {report.assessmentSource==='SIMULATED'&&<p>{report.uncertainty}</p>}
    <p>{report.aggregation}</p>
    <p>Rubric {report.rubricVersion} · Prompt {report.promptVersion}</p>
    {report.configuredModel&&<p>Historical configured model {report.configuredModel} · execution unverified</p>}
    <p className="evidence-ref">Source digest {report.sourceHash}</p>
    <p className="evidence-ref">Resume version {report.inputs.resumeVersionId??'None'} · Job description version {report.inputs.jdVersionId??'None'}</p>
    {report.inputs.comparison.map((c,index)=><div key={index}><strong>{c.requirement} · {c.status==='RESUME_CLAIM_PRESENT'?'Resume claim present':'No matching resume evidence'}</strong><blockquote>{c.quote}</blockquote><p>{c.uncertainty}</p></div>)}
    {historicalMismatch&&report.claims.map(c=><article key={c.id}><p>{c.text}</p><ClaimEvidence claim={c} report={report}/></article>)}
    {report.answers.filter(a=>a.assessment).map(a=><p key={a.questionId}>Answer {report.answers.indexOf(a)+1} · {a.totalScore??'Unscored'} · Assessment uncertainty: {a.assessment!.uncertainty.toLowerCase()} ({a.assessment!.uncertainty_code.toLowerCase().replaceAll('_',' ')}). Rubric {a.assessment!.rubric_version}.</p>)}
    <h2>Round criteria</h2><div className="report-sections">{report.sections.map(s=><article key={s.index}><h3>{s.name}</h3><dl>{Object.entries(s.criteria??{}).map(([label,value])=><div key={label}><dt>{criterionLabel(label,s.round)}</dt><dd>{value??'Unavailable'}</dd></div>)}</dl></article>)}</div>
  </details>
 </section>;
}
