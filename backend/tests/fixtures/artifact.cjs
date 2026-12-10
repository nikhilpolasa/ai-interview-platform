const preparation=require('./preparation.cjs');
function evaluation(body){const v=preparation.evaluation(body.answer);return{...v,feedback:v.feedback+' Code execution was unavailable; this is an advisory reasoning review.',assessment:{round:body.round,rubric_version:body.rubric_version,prompt_version:body.prompt_version,uncertainty:'HIGH',uncertainty_code:body.round==='CODING'?'CLAIM_NOT_VERIFIED':'LIMITED_DETAIL',execution_status:body.round==='CODING'?'UNAVAILABLE':'NOT_APPLICABLE'}};}
module.exports={evaluation};
