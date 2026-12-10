const http = require('node:http');
const dialogueFixture = require('./dialogue.cjs');
const artifactFixture = require('./artifact.cjs');
const scenarios = require('./offline-scenarios.cjs');
const grounded = require('./preparation.cjs');
const fixture = require('./workflow.json');

function legacyScenario(body, intent) {
  const current = body.question ?? body.original_question;
  const section = current ? { name: current.section_name, topics: [current.topic], difficulty: current.difficulty }
    : body.blueprint.sections[body.section_index];
  return scenarios.turn({ section, round: scenarios.roundFor(section.name), intent,
    role: body.blueprint?.target_role ?? 'practice candidate', experience_level: body.blueprint?.experience_level ?? 'junior',
    current_question: current, context: { sources: [] },
    previous_questions: body.previous_questions ?? body.previous_rephrasings ?? [] }).question;
}

function offlineAI({ observe = () => {}, beforeEvaluation = () => {}, invalidEvaluation = () => false, scripted = false } = {}) {
  let serial = 0;
  return http.createServer(async (req,res) => {
    if (req.method === "GET" && req.url === "/health") { res.end("ok"); return; }
    try {
      const chunks = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const buffer=Buffer.concat(chunks);
      if(req.url==='/resume/extract'){const parsed=await grounded.extract(req,buffer);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(parsed));return;}
      const body = JSON.parse(buffer.toString()); observe(req.url, body); let output;
      if(req.url==='/interview/evaluate-artifact')output=scripted ? artifactFixture.evaluation(body) : scenarios.evaluate(body);
      else if(req.url==='/interview/dialogue-turn')output=scripted ? dialogueFixture.turn(body) : scenarios.turn(body);
      else if(req.url==='/interview/evaluate-conversation'){await beforeEvaluation();output=scripted ? dialogueFixture.evaluation(body) : scenarios.evaluate(body);if(invalidEvaluation())output.total_score=11;}
      else if (req.url === '/resume/analyze') output = body.text.includes('Atlas')?grounded.resumeProfile:fixture.profile;
      else if(req.url === '/interview/jd')output=grounded.jdProfile;
      else if(req.url === '/interview/evaluate-grounded')output=scripted ? grounded.evaluation(body.answer) : scenarios.evaluate(body);
      else if(req.url === '/interview/plan'&&body.grounding)output=grounded.python('plan',body);
      else if (req.url === '/interview/plan') output = { ...fixture.blueprint, target_role: body.target_role, experience_level: body.experience_level, total_questions: 2, sections: [ { ...fixture.blueprint.sections[0], question_count: 1 }, { ...fixture.blueprint.sections[0], name: 'API Design', question_count: 1 } ] };
      else if(req.url==='/interview/question'&&!scripted)output=legacyScenario(body,'PRIMARY');
      else if(req.url==='/interview/question'&&body.grounding){
        const section=body.blueprint.sections[body.section_index],project=body.resume_profile.projects[0]?.name;
        const question=section.name==='Project Deep Dive'&&project?`Your reviewed profile mentions ${project}. Explain one design trade-off for scenario ${++serial}.`:section.name==='Behavioral and Collaboration'?`Could you give a real example of collaboration and explain your reasoning for scenario ${++serial}?`:`For the ${body.blueprint.target_role} role, how would you approach ${section.topics[0]} trade-offs in scenario ${++serial}?`;
        output={question,topic:section.topics[0],section_name:section.name,difficulty:section.difficulty};
      }
      else if (req.url === '/interview/question') output = { ...fixture.question,difficulty:body.blueprint.sections[body.section_index].difficulty, question: `Explain the database and API trade-offs for scenario ${++serial}.`, section_name: body.blueprint.sections[body.section_index].name };
      else if (req.url === '/interview/rephrase') output = scripted ? { ...body.question, question: `How would you approach those same database and API trade-offs in scenario ${++serial}?` } : legacyScenario(body,'REPHRASE');
      else if (req.url === '/interview/evaluate') {
        const { evidence, ...evaluation } = scripted ? fixture.evaluation : scenarios.evaluate(body);
        output = invalidEvaluation() ? { ...evaluation, total_score: 11 } : evaluation;
      }
      else if (req.url === '/interview/next-action') {
        const focus = body.evaluation.improvements.find(Boolean);
        const action = body.followups_used >= body.max_followups || body.evaluation.total_score >= 8 || !focus
          ? 'advance' : body.evaluation.total_score <= 4 ? 'clarify' : 'follow_up';
        output = { action, reason: 'Deterministic decision based on evaluated evidence.', focus_area: action === 'advance' ? null : focus };
      }
      else if (req.url === '/interview/follow-up') output = scripted ? { ...body.original_question, question: `Explain a concrete example of the missing trade-off for follow-up ${++serial}.` } : legacyScenario(body,'FOLLOW_UP');
      else throw new Error('Unexpected AI request');
      res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(output));
    } catch { res.statusCode=500; res.end('{}'); }
  });
}

module.exports = { offlineAI };
