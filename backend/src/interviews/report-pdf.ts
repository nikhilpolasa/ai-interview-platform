import path from 'node:path';
import { WorkflowError, type ObjectValue } from './contracts';
import type { ReportView } from './report-view';

const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
})[char]!);
const print=(value:unknown)=>'<p>'+escape(value)+'</p>';
const code=(value:unknown)=>'<pre>'+escape(value)+'</pre>';
const heading=(title:string)=>'<h2>'+escape(title)+'</h2>';
const caps:Record<string,number>={technical_accuracy:4,completeness:3,reasoning:2,clarity:1};
type Browser=import('../../../frontend/node_modules/playwright').Browser;
let active=0;

export function pdfFilename(report:ReportView['presentation'],id:string) {
  const safe=(value:string)=>value.normalize('NFKD').replace(/[^a-zA-Z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50);
  return ['Aperture',safe(report.role)||'Interview',safe(report.mode),report.date.slice(0,10),safe(id).slice(0,8)].join('_')+'.pdf';
}

function withDocumentMetadata(pdf:Buffer,partial:boolean) {
  // Skia emits a classic cross-reference table. Append a metadata-only revision to preserve its tagged content and outline.
  const tail=pdf.subarray(-2048).toString('ascii');
  const trailer=tail.match(/trailer\s*<<\/Size\s+(\d+)\s+\/Root\s+(\d+ 0 R)\s+\/Info\s+\d+ 0 R\s*>>\s*startxref\s+(\d+)\s+%%EOF\s*$/);
  if(!trailer)throw new Error('Unsupported PDF metadata format');
  const [,size,root,previous]=trailer;
  const metadata=`\n${size} 0 obj\n<< /Title (Aperture | ${partial?'Partial report':'Interview feedback'}) /Author (Aperture) >>\nendobj\n`;
  const offset=pdf.length+1;
  const xref=pdf.length+Buffer.byteLength(metadata);
  const revision=`xref\n${size} 1\n${String(offset).padStart(10,'0')} 00000 n \ntrailer\n<< /Size ${Number(size)+1} /Root ${root} /Info ${size} 0 R /Prev ${previous} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.concat([pdf,Buffer.from(metadata+revision,'ascii')]);
}

function reportHtml({summary,presentation:p}:ReportView){
  const detail=summary.detail as ObjectValue|undefined;
  const ratings=new Map<string,ObjectValue>((detail?.answers??[]).map((answer:ObjectValue)=>[answer.questionId,answer]));
  const visibleClaims: ObjectValue[]=p.historicalMismatch?[]:detail?.claims??[];
  const priorities: ObjectValue[]=p.historicalMismatch?[]:detail?.priorities??[];
  const strengths=visibleClaims.filter(claim=>claim.kind==='strength');
  const numberById=new Map(p.rows.map((row,index)=>[row.id,index+1]));
  const title=p.partial?'Partial report':'Interview feedback';
  const time=new Date(p.date).toISOString().replace('T',' ').slice(0,16)+' UTC';
  const average=p.historicalMismatch||summary.meanScore10===null||summary.evaluated<3
    ?'Coverage is limited or uses separate rubrics. See the saved assessments below.'
    :summary.meanScore10.toFixed(1)+'/10 average across '+summary.evaluated+' assessed answers.';
  const sections=(detail?.sections??[]).map((section:ObjectValue)=>
    print(section.name+' · '+(section.primaryAsked??'Unknown')+' of '+section.plannedPrimary+' primary questions · '+section.evaluated+' assessed')).join('');
  const body=p.rows.map((row,index)=>{
    const assessment=ratings.get(row.id);
    const score=row.score===null?'Not evaluated':p.historicalMismatch?'Historical score '+row.score+'/10':row.score+'/10';
    const rubric=assessment?.scores?'<dl class="rubric">'+Object.entries(assessment.scores).map(([name,value])=>
      '<div><dt>'+escape(name.replaceAll('_',' '))+'</dt><dd>'+escape(value)+' / '+escape(caps[name])+'</dd></div>').join('')+'</dl>':'';
    const claims=visibleClaims.filter(claim=>claim.questionId===row.id);
    const excerpts=[...new Set(claims.map(claim=>claim.quote))];
    const notes=claims.filter((claim,i)=>claims.findIndex(other=>other.text===claim.text)===i).map(claim=>
      '<h4>'+({strength:'Demonstrated',feedback:'Feedback',improvement:'To improve'}[String(claim.kind)]??'Evidence')+'</h4>'+
      print(claim.text+' [Evidence '+(excerpts.indexOf(claim.quote)+1)+']')).join('');
    const sql=assessment?.sql, artifact=assessment?.artifact;
    const observations=assessment?.codeExecution??[];
    return '<section id="answer-'+(index+1)+'"><div class="question-lead"><h3>'+escape((index+1)+'. '+row.label+' · '+(row.topic??row.section??'Saved question'))+'</h3>'+
      print(score)+print(row.question)+'</div><h4>Saved answer</h4>'+print(row.answer??(row.skipped?'Skipped':'No answer submitted'))+
      rubric+notes+
      (excerpts.length?'<h4>Supporting excerpts</h4>'+excerpts.map((quote,i)=>'<blockquote>'+escape((i+1)+'. '+quote)+'</blockquote>').join(''):'')+
      (!notes&&row.feedback&&!p.historicalMismatch?print(row.feedback):'')+
      (assessment?.interpretation?.assisted?print('Practice assistance was used.'):'')+
      (assessment?.assessment?print('Assessment uncertainty: '+assessment.assessment.uncertainty.toLowerCase()+
        ' · '+assessment.assessment.uncertainty_code.toLowerCase().replaceAll('_',' ')):'')+
      (sql?'<h4>Saved SQL query</h4>'+code(sql.query)+print('Browser results are unverified and excluded from scoring.')+
        (sql.attempts??[]).map((a:ObjectValue)=>print(a.result.status+' · '+a.result.matched+'/'+a.result.total+' public cases')).join(''):'')+
      (artifact?'<h4>Saved artifact</h4>'+code(typeof artifact.data?.code==='string'?artifact.data.code:JSON.stringify(artifact.data,null,2)):'')+
      (observations.length?'<h4>Browser code execution observations</h4>'+print('Browser results are unverified and excluded from scoring.')+
        observations.map((a:ObjectValue)=>print(a.result.status+' · '+a.result.engine)+code(a.result.stdout)+code(JSON.stringify(a.result.cases,null,2))).join(''):'')+
      '</section>';
  }).join('');
  const audit=p.rows.map((row,index)=>{
    const rating=ratings.get(row.id);
    return print('Question '+(index+1)+' · Question ID '+row.id+' · Stored kind '+row.kind+
      (row.parentQuestionId?' · Parent '+row.parentQuestionId:'')+(row.rootQuestionId?' · Root '+row.rootQuestionId:'')+
      (row.questionTurnId?' · Question turn '+row.questionTurnId:'')+
      (rating?' · Answer turn '+rating.answerTurnId+' · Assessment turn '+(rating.evaluationTurnId??'None'):''));
  }).join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="author" content="Aperture">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>Aperture | '+title+'</title><style>'+
    '@page{size:A4 portrait}*{box-sizing:border-box}body{font:11pt/1.52 "Segoe UI",Arial,sans-serif;color:#263b31;margin:0}'+
    'h1,h2,h3,h4{font-weight:600;line-height:1.27;break-after:avoid}h1{font-size:26pt;margin:10pt 0}h2{font-size:16pt;color:#214b3b;border-top:1px solid #c6d3c5;padding-top:8pt;margin:18pt 0 7pt}h3{font-size:13pt;margin:14pt 0 5pt}h4{font-size:11pt;margin:10pt 0 3pt}'+
    'p,pre,blockquote{margin:4pt 0 7pt;white-space:pre-wrap;overflow-wrap:anywhere;orphans:3;widows:3}pre{font:9.5pt/1.45 Consolas,monospace;background:#f3f4ed;padding:7pt}blockquote{border-left:2px solid #718c76;padding-left:8pt;color:#415a4d}'+
    '.cover{border-left:3px solid #62836f;background:#edf0e4;padding:10pt 13pt;break-inside:avoid}.brand{color:#214b3b;font-weight:600}.rubric{display:flex;flex-wrap:wrap;gap:6pt}.rubric div{margin:0;background:#edf0e4;padding:6pt;break-inside:avoid}.rubric dd{margin:0}.question-lead{break-inside:avoid}a{color:#214b3b}'+
    '.audit{font-size:9.5pt;overflow-wrap:anywhere}</style></head><body><main>'+
    '<header class="cover"><p class="brand">Aperture</p><h1>'+title+'</h1>'+print(p.role+' · '+p.mode+' · '+p.goal)+
    print(p.outcome+' · '+time)+print(p.source+' · '+p.durationSeconds/60+' min response budget')+(p.sql?print(p.sql):'')+'</header>'+
    heading('Assessment at a glance')+
    print(summary.primaryAsked+' of '+summary.plannedPrimaryQuestions+' primary questions · '+p.followUps+' follow-ups · '+p.retries+' retry attempts')+
    print(p.clarifications+' clarification requests · '+p.rephrases+' rephrasing requests · '+summary.evaluated+' of '+summary.answered+' answers assessed')+
    print(summary.unscored+' questions without an assessment')+print(average)+sections+
    heading('What you demonstrated')+
    (strengths.length?[...new Map(strengths.map(c=>[c.text,c])).values()].map(c=>print(c.text+' · Answer '+numberById.get(c.questionId))).join(''):
      print('Not enough evidence to identify strengths.'))+
    heading('Next practice')+
    (priorities.length?priorities.map(item=>print(item.exercise)+'<p>'+item.questionIds.map((id:string)=>{
      const number=numberById.get(id);
      return number?`<a href="#answer-${number}">Review answer ${number}</a>`:'';
    }).join(' · ')+'</p>'+
      (item.target?print('Practice focus: '+item.target.topic):'')).join(''):print('No supported practice recommendation is available.'))+
    heading('Question-by-question feedback')+(body||print('No questions were published.'))+
    (p.interactions.length?heading('Clarification and rephrasing')+p.interactions.map(t=>
      print(t.label+' · Question '+numberById.get(t.questionId))+print(t.text)).join(''):'')+
    heading('Methodology & audit')+print(summary.scoringMethod)+print(detail?.uncertainty??'Assessment provenance is limited for this saved session.')+
    (p.historicalMismatch?print('This historical record contains unrelated assessment feedback. Saved scores and conclusions require review.'):'')+
    (p.historicalMismatch?(detail?.claims??[]).map((c:ObjectValue)=>print(c.text)+'<blockquote>'+escape(c.quote)+'</blockquote>').join(''):'')+
    '<div class="audit">'+(detail?print('Rubric '+detail.rubricVersion+' · Prompt '+detail.promptVersion)+
      print('Resume version '+(detail.inputs?.resumeVersionId??'None')+' · Job description version '+(detail.inputs?.jdVersionId??'None')):'')+audit+'</div>'+
    '</main></body></html>';
}

export async function renderReportPdf(report:ReportView,signal:AbortSignal) {
  if(active>=2)throw new WorkflowError(429,'PDF downloads are busy. Try again shortly.');
  const html=reportHtml(report);
  if(Buffer.byteLength(html)>2*1024*1024)throw new WorkflowError(422,'This report exceeds the PDF export limit.');
  signal.throwIfAborted();
  active++;
  let browser:Browser|undefined;
  let timeout=false;
  const close=()=>{void browser?.close().catch(()=>{});};
  const timer=setTimeout(()=>{timeout=true;close();},15000);
  signal.addEventListener('abort',close,{once:true});
  try{
    // Reuse the bundled Chromium tooling; operators may provision Playwright as a runtime package.
    const modulePath=process.env.APERTURE_PDF_PLAYWRIGHT || path.resolve(__dirname,'../../../frontend/node_modules/playwright');
    const {chromium}=require(modulePath) as typeof import('../../../frontend/node_modules/playwright');
    browser=await chromium.launch({headless:true,chromiumSandbox:true,timeout:7000});
    if(timeout||signal.aborted)throw new Error('Render cancelled');
    const context=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block',acceptDownloads:false});
    await context.route('**/*',route=>route.abort());
    const page=await context.newPage();
    await page.setContent(html,{waitUntil:'domcontentloaded',timeout:5000});
    const pdf=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true,tagged:true,outline:true,displayHeaderFooter:true,
      margin:{left:'17mm',right:'17mm',top:'18mm',bottom:'18mm'},
      headerTemplate:'<div style="width:100%;margin:0 17mm;color:#415a4d;font:9px Arial">Aperture &nbsp; | &nbsp; Interview report</div>',
      footerTemplate:'<div style="width:100%;margin:0 17mm;text-align:right;color:#415a4d;font:9px Arial">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
    });
    if(timeout||signal.aborted)throw new Error('Render cancelled');
    if(pdf.length>12*1024*1024 || (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length??0)>80)
      throw new WorkflowError(422,'This report exceeds the PDF export limit.');
    return withDocumentMetadata(pdf,report.presentation.partial);
  }catch(error){
    if(error instanceof WorkflowError)throw error;
    throw new WorkflowError(503,'The PDF could not be created. Try downloading it again.');
  }finally{
    clearTimeout(timer);
    signal.removeEventListener('abort',close);
    await browser?.close().catch(()=>{});
    active--;
  }
}
