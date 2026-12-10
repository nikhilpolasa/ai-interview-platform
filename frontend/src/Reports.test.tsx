import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { EvidenceReport, EvidenceReportSchema } from './Reports';
function report(){return{version:1 as const,rubricVersion:'v1',promptVersion:'v1',configuredModel:'test',aggregation:'Mean of persisted evaluations, excluding unscored questions.',uncertainty:'AI feedback is advisory; no hiring verdict.',sourceHash:'a'.repeat(64),inputs:{resumeVersionId:'r',jdVersionId:'j',comparison:[]},sections:[{name:'Role Fundamentals',index:0,plannedPrimary:1,asked:1,evaluated:1,unscored:0,meanScore10:7,criteria:{technical_accuracy:3,completeness:2,reasoning:1,clarity:1}}],answers:[{questionId:'q',questionTurnId:'qt',answerTurnId:'at',evaluationTurnId:'et',question:'Explain an indexing trade-off.',answer:'Indexes improve reads but add writes.',sectionIndex:0,scores:{technical_accuracy:3,completeness:2,reasoning:1,clarity:1},totalScore:7,evaluation:{}}],claims:[{id:'q:strength:0',kind:'strength' as const,text:'Explains the read benefit.',dimension:'technical_accuracy' as const,quote:'Indexes improve reads',quoteStart:0,questionId:'q',questionTurnId:'qt',answerTurnId:'at',evaluationTurnId:'et',uncertainty:'Interpretation, not objective proof.'}],priorities:[]};}
it('opens supporting quotes and audit identifiers on demand without losing the answer link',async()=>{
 const user=userEvent.setup();render(<EvidenceReport report={EvidenceReportSchema.parse(report())}/>);
 const finding=within(document.getElementById('report-strengths')!);
 expect(finding.getByText('Indexes improve reads')).not.toBeVisible();
 await user.click(finding.getByText('View evidence · Answer 1'));
 expect(finding.getByText('Indexes improve reads')).toBeVisible();
 expect(finding.getByRole('link',{name:'Read the full answer'})).toHaveAttribute('href','#report-answer-q');
 expect(finding.getByText('qt')).not.toBeVisible();
 await user.click(finding.getByText('Evidence audit'));
 expect(finding.getByText('qt')).toBeVisible();
});
it('accepts genuine turn links and rejects fabricated quotes, cross-answer references and orphan practice suggestions',()=>{
  expect(EvidenceReportSchema.safeParse(report()).success).toBe(true);
  for(const change of [{questionId:'foreign'},{answerTurnId:'foreign'},{quote:'invented statement'},{quoteStart:5},{dimension:'confidence'}]){const data=report();Object.assign(data.claims[0],change);expect(EvidenceReportSchema.safeParse(data).success).toBe(false);}
  expect(EvidenceReportSchema.safeParse({...report(),priorities:[{dimension:'clarity',priority:1,claimIds:['missing'],questionIds:['q'],exercise:'Practice'}]}).success).toBe(false);
});
it('presents actual scores and evidence, and leaves an unevaluated section unscored',()=>{
  const data=report();data.sections.push({name:'Behavioral',index:1,plannedPrimary:1,asked:0,evaluated:0,unscored:0,meanScore10:null as any,criteria:{technical_accuracy:null as any,completeness:null as any,reasoning:null as any,clarity:null as any}});render(<EvidenceReport report={EvidenceReportSchema.parse(data)}/>);expect(screen.getByText('7.00/10')).toBeVisible();expect(screen.getByText('Unscored')).toBeVisible();expect(within(document.getElementById('report-strengths')!).getByText('Explains the read benefit.')).toBeVisible();expect(screen.getByText('AI feedback is advisory; no hiring verdict.')).toBeVisible();
});
it('renders pinned round-specific assessment uncertainty without implying verified historical truth',()=>{
  const data=report();Object.assign(data.sections[0],{round:'BEHAVIORAL'});Object.assign(data.answers[0],{assessment:{round:'BEHAVIORAL',rubric_version:'round-anchors-v2',prompt_version:'round-evaluation-v2',uncertainty:'HIGH',uncertainty_code:'CLAIM_NOT_VERIFIED'}});
  render(<EvidenceReport report={EvidenceReportSchema.parse(data)}/>);
  expect(screen.getAllByText('Example consistency')).toHaveLength(2);
  expect(screen.getByText(/Assessment uncertainty: high \(claim not verified\)/)).toHaveTextContent('round-anchors-v2');
});
it('discloses historical cross-domain fixture feedback without using it as a recommendation',()=>{
 const data=report();
 Object.assign(data.answers[0],{
   question:'How did you help two teams reach an agreement?',
   answer:'I met with both teams and documented the agreement.',
   assessment:{round:'BEHAVIORAL',rubric_version:'round-anchors-v2',prompt_version:'round-evaluation-v2',uncertainty:'MEDIUM',uncertainty_code:'LIMITED_DETAIL'},
 });
 Object.assign(data.claims[0],{text:'Explains indexed lookup.',quote:'I met with both teams'});
 render(<EvidenceReport report={EvidenceReportSchema.parse(data)}/>);
 expect(screen.getByText(/contains unrelated fixture feedback/)).toBeVisible();
 expect(screen.getByText('Explains indexed lookup.')).not.toBeVisible();
 expect(screen.queryByText('7.00/10')).not.toBeInTheDocument();
});
