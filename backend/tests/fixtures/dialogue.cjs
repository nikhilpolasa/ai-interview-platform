const grounded = require('./preparation.cjs');
let serial = 0;
const probes = {
  TECHNICAL: ['Which failure would you reproduce to check the technical reasoning?', 'What measurement would cause you to reconsider the implementation?'],
  PROJECT: ['What did you personally change and how did you measure the result?', 'Which project constraint made the rejected design impractical?'],
  BEHAVIORAL: ['What observable outcome followed from your own action?', 'How would you find out whether your teammate experienced the situation differently?'],
  CODING: ['Which edge case would expose an incorrect result from this algorithm?', 'What input makes the solution use the most memory?'],
  SYSTEM_DESIGN: ['Which dependency failure would you simulate before launch?', 'How would your architecture respond to demand beyond the expected capacity?'],
  SQL: ['Which row would expose an incorrect result in your query?', 'How would you validate that duplicate keys do not change the reported total?'],
};

function turn(body) {
  const number = ++serial;
  const { section, intent, round, previous_questions:previous } = body;
  const source = body.context.sources.find(s => /\/projects\/\d+\/name$/.test(s.ref)) ?? body.context.sources[0];
  const topic = body.current_question?.topic ?? section.topics[0];
  let question;
  if (intent === 'EXPLAIN_QUESTION') question = `In other words, what approach would you choose for this ${topic} scenario, and why (${number})?`;
  else if (intent === 'REPHRASE') question = `How would you reason through the same ${topic} trade-off using another explanation (${number})?`;
  else if (intent !== 'PRIMARY') {
    question = probes[round]?.find(prompt => !previous.includes(prompt))
      ?? `Which specific ${topic} assumption would you check with a small example?`;
  } else if (round === 'PROJECT' && body.project_names.length) {
    question = `Your reviewed profile mentions ${body.project_names[0]}. What design trade-off did you consider in that project (${number})?`;
  } else if (round === 'BEHAVIORAL') {
    const examples = ['collaboration', 'disagreement', 'ownership', 'a difficult handoff', 'a changing deadline', 'an unexpected outcome'];
    question = examples.map(example => `Could you describe a specific example of ${example} and explain what you learned?`)
      .find(prompt => !previous.includes(prompt)) ?? 'What was something your team changed based on your feedback?';
  } else question = `For the ${body.role} role, how would you approach ${topic} trade-offs in scenario ${number}?`;
  return {contract_version:'dialogue-language-v1',intent,question:{question,topic,section_name:section.name,difficulty:section.difficulty},
    source_refs:source?[source.ref]:[],focus_dimension:body.focus?.dimension??null,focus_quote:body.focus?.quote??null};
}

function evaluation(body) {
  const base = grounded.evaluation(body.answer);
  if (body.round === 'BEHAVIORAL') {
    base.feedback = 'Separate your own action from the team response and describe what happened afterward.';
    base.strengths = [];
    base.improvements = ['Describe one observable outcome of the collaboration.'];
    base.evidence = base.evidence.filter(e => e.kind !== 'strength');
  }
  return {...base,assessment:{rubric_version:body.rubric_version,prompt_version:body.prompt_version,round:body.round,
    uncertainty:'MEDIUM',uncertainty_code:'LIMITED_DETAIL'}};
}
module.exports = {turn,evaluation};
