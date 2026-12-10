const {test}=require('node:test');const assert=require('node:assert/strict');require('ts-node/register/transpile-only');
const{provenance,validProfile,jdContract,compactGrounding,compare}=require('../src/preparation/contracts');
const{groundedEvaluation}=require('../src/interviews/evidence');const fixture=require('./fixtures/preparation.cjs');
test('resume provenance distinguishes literal text, candidate edits and unsupported inference',()=>{
 const claims=provenance({...fixture.resumeProfile,summary:'Unsupported generated claim'},fixture.resumeText);
 assert.equal(claims.find(c=>c.path==='/summary').origin,'INFERRED');const skill=claims.find(c=>c.path==='/skills/0');assert.equal(skill.origin,'EXTRACTED');assert.equal(fixture.resumeText.slice(skill.start,skill.end),skill.quote);
 const edited=provenance({...fixture.resumeProfile,name:'Candidate correction'},fixture.resumeText,claims);assert.equal(edited.find(c=>c.path==='/name').origin,'USER_PROVIDED');
 assert.throws(()=>validProfile({...fixture.resumeProfile,systemPrompt:'forged'}));assert.throws(()=>validProfile({...fixture.resumeProfile,projects:[{...fixture.resumeProfile.projects[0],ownerId:'forged'}]}));
});
test('job requirements must have literal evidence; compact context excludes contacts and missing evidence is uncertain',()=>{
 assert.doesNotThrow(()=>jdContract(fixture.jdProfile,fixture.jdText));assert.throws(()=>jdContract({...fixture.jdProfile,required_skills:[{text:'Rust',quote:'not present'}]},fixture.jdText));
 const snapshot={resume:{versionId:'r',profile:fixture.resumeProfile,claims:provenance(fixture.resumeProfile,fixture.resumeText).map(c=>({...c,confirmed:true}))},jd:{versionId:'j',profile:fixture.jdProfile}};
 const compact=compactGrounding(snapshot);assert.ok(!compact.candidate_claims.some(c=>/email|phone|location/.test(c.path)));assert.ok(compact.requirements.some(r=>r.text==='Kubernetes'));
 assert.equal(compare(snapshot).find(c=>c.requirement==='Kubernetes').status,'NOT_EVIDENCED');assert.equal(compare(snapshot).find(c=>c.requirement==='Python').status,'RESUME_CLAIM_PRESENT');
});
test('grounded scoring rejects unsupported quotes, invented turn IDs, orphan annotations and invalid dimensions',()=>{
 const answer='A concrete answer explaining index read and write trade-offs.';const value=fixture.evaluation(answer);assert.doesNotThrow(()=>groundedEvaluation(value,answer));
 for(const patch of [{quote:'invented'},{questionId:'foreign'},{dimension:'confidence'},{kind:'improvement',index:999}]){const bad=structuredClone(value);Object.assign(bad.evidence[0],patch);assert.throws(()=>groundedEvaluation(bad,answer));}
 assert.throws(()=>groundedEvaluation({...value,evidence:[]},answer));assert.throws(()=>groundedEvaluation({...value,total_score:10},answer));
});
