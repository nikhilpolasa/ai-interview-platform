'use strict';

const scenarios = {
  BEHAVIORAL: [
    ['a disputed release deadline', 'Describe a time two teams disagreed about a release deadline', 'How did you surface the other team’s concern and agree on a decision'],
    ['a handoff that failed', 'Describe a cross-team handoff that went wrong', 'Which part of the handoff did you own, and what changed afterward'],
    ['a teammate raising a concern', 'Tell me about a teammate who challenged your proposed direction', 'How did you decide whether to change the proposal after hearing the concern'],
    ['an unclear commitment', 'Describe an occasion when a team commitment had no clear owner', 'How did you make responsibility explicit and follow through'],
    ['a missed milestone', 'Recall a missed milestone that affected someone outside your team', 'What did you communicate first, and how did you know it helped'],
    ['feedback that changed a habit', 'Describe feedback that changed how you work with others', 'What behavior did you change, and what evidence told you it made a difference'],
    ['two competing priorities', 'Tell me about a time two colleagues needed incompatible things from you', 'What options did you offer each colleague before deciding'],
    ['a production incident handover', 'Describe a time you handed a problem to someone with less context', 'What information did you share so the next person could make an independent decision'],
  ],
  TECHNICAL: [
    ['an API that creates duplicate orders', 'A client times out after creating an order and retries the request', 'How would you preserve one order per intended request when the two requests overlap'],
    ['a slow customer-history query', 'A customer-history endpoint slows as the event table grows', 'How would you confirm whether the database plan or application work is the bottleneck'],
    ['a cache serving stale preferences', 'A preferences endpoint returns stale values after an update', 'What consistency guarantee would you offer, and how would you validate it'],
    ['a queue accumulating work', 'A background queue grows after one downstream dependency starts responding slowly', 'How would you protect other work and determine if the queue can drain'],
    ['a service returning intermittent errors', 'A service returns errors for a small fraction of requests after a rollout', 'Which measurements would separate a deployment issue from a dependency failure'],
    ['a breaking API change', 'Two older clients still use an API field scheduled for removal', 'How would you migrate the clients and establish a safe point to remove the field'],
    ['a slow write path', 'A write-heavy service becomes slower after a new database index is added', 'How would you measure the added write cost against the read benefit'],
    ['a worker that loses a lease', 'A worker loses its job lease just before writing a result', 'How would you prevent an outdated result from replacing a newer result'],
  ],
  PROJECT: [
    ['a project with unclear ownership', 'Describe a project decision you personally owned', 'What constraint guided that decision, and how did you validate the outcome'],
    ['a project that exceeded its budget', 'Describe a project that ran into an unexpected time or capacity limit', 'How did you decide which work to keep and what did you learn'],
    ['a difficult production diagnosis', 'Walk through a difficult issue you investigated on a project', 'Which observation changed your diagnosis, and what did you do next'],
    ['a design that needed revision', 'Describe a design you reconsidered after implementation started', 'What new evidence led to the change, and how did you limit its impact'],
    ['a milestone with a dependency at risk', 'Describe a project with a dependency that threatened delivery', 'What did you personally do to reduce the dependency risk, and how did progress change'],
    ['a rollout that needed a fallback', 'Describe a rollout where failure would have affected existing users', 'Which fallback did you design, and what evidence made you comfortable proceeding'],
  ],
  SQL: [
    ['customers with no orders', 'customers(id) contains 1 and 2; orders(id, customer_id) contains (10, 1). Return one row per customer with an order count, including (2, 0)', 'How would you count orders while preserving customers with no match'],
    ['a daily sales summary', 'Sales rows contain repeated product IDs and some null amounts', 'How would you group by day and explain the effect of nulls on each total'],
    ['the most recent payment', 'Several payments can have the same timestamp for an account', 'How would you return one latest payment per account deterministically'],
    ['two concurrent stock deductions', 'inventory(sku, quantity) contains (A, 1). Two transactions each attempt to reserve one unit of A. Only one reservation may succeed', 'What query and transaction behavior would prevent both from succeeding'],
    ['a two-column search index', 'A high-volume query filters by customer ID and event date', 'What would you inspect before choosing an index and column order'],
    ['customer and address records', 'A customer may have several addresses, and some address attributes change independently', 'How would you model the tables and prevent inconsistent updates'],
  ],
  CODING: [
    ['duplicate identifiers in a stream', 'Identifiers arrive in a sequence and some are repeated', 'How would you identify the first repeated identifier within a bounded window'],
    ['overlapping time intervals', 'Input intervals can touch, overlap, or arrive unsorted', 'How would you merge them and test the boundary behavior'],
    ['an incomplete dependency graph', 'A task can depend on a missing declaration or participate in a cycle', 'How would you detect those cases before returning a schedule'],
  ],
  SYSTEM_DESIGN: [
    ['a reliable notification service', 'A notification service serves many tenants with very different traffic levels', 'How would you isolate workloads while providing predictable delivery'],
    ['a frequently updated metadata cache', 'A metadata service receives many reads and occasional concurrent updates', 'How would you balance latency, freshness and recovery'],
    ['a platform for large document imports', 'Users upload documents for asynchronous processing and need consistent status', 'How would you handle backpressure, retries, and partial failures'],
  ],
};

const topicCases = {
  TECHNICAL: { APIs: 0, databases: 1, debugging: 4, fundamentals: 7 },
  BEHAVIORAL: { collaboration: 0, 'conflict resolution': 2, ownership: 3, reflection: 5 },
  PROJECT: { contribution: 0, 'design choices': 3, 'project debugging': 2, learning: 1 },
  SQL: { joins: 0, aggregation: 1, 'window functions': 2, transactions: 3,
    indexing: 4, 'query optimization': 4, normalization: 5, alternatives: 0 },
};

function roundFor(sectionName) {
  if (/behavior|collaboration/i.test(sectionName)) return 'BEHAVIORAL';
  if (/project/i.test(sectionName)) return 'PROJECT';
  if (sectionName === 'SQL') return 'SQL';
  if (sectionName === 'Coding') return 'CODING';
  if (sectionName === 'System Design') return 'SYSTEM_DESIGN';
  return 'TECHNICAL';
}

const probeTask = {
  BEHAVIORAL: ['What outcome showed whether the action helped', 'How would you decide what to do differently next time'],
  TECHNICAL: ['Which failure would you exercise first', 'Which observation would make you reverse the decision'],
  PROJECT: ['What did you personally change', 'What observation showed whether the change worked'],
  SQL: ['Which row would expose an incorrect result', 'How would you check duplicates or missing values'],
  CODING: ['What invariant would you check on a small example', 'Which boundary case changes the result'],
  SYSTEM_DESIGN: ['Which component needs a failure test first', 'What happens when a dependency stops responding'],
};

const technicalCues = [
  /\b(order|request|retry|retries|idempotenc\w*|duplicate)\w*\b/i,
  /\b(query|query plan|database|index|latency|trace)\w*\b/i,
  /\b(cache|freshness|stale|consistency|invalidat\w*)\w*\b/i,
  /\b(queue|backpressure|retry|retries|overload|consumer)\w*\b/i,
  /\b(error|trace|rollout|deployment|dependency|monitor)\w*\b/i,
  /\b(api|contract|deprecat\w*|compatib\w*|version)\w*\b/i,
  /\b(index|write|cost|measure|read)\w*\b/i,
  /\b(lease|worker|stale|retry|retries|fenc\w*|version|lock)\w*\b/i,
];

const describes = (text, row) => {
  const prompt = text?.toLowerCase() ?? '';
  return prompt.includes(row[0]) || prompt.includes(row[1].toLowerCase());
};

function turn(body) {
  const { section, round, intent, current_question: current } = body;
  const bank = scenarios[round];
  const offset = topicCases[round]?.[section.topics[0]] ?? 0;
  const previous = body.previous_questions;
  const role = body.role.replace(/[?\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  const level = ['mid', 'senior'].includes(body.experience_level) ? 'Include the trade-off you would defend. ' : '';
  const projectSource = body.context.sources.find(s => /\/projects\/\d+\/name$/.test(s.ref));
  const source = round === 'PROJECT' ? projectSource ?? body.context.sources[0] : body.context.sources[0];
  const project = round === 'PROJECT' && projectSource ? 'Using ' + projectSource.text.replace(/\?/g, '') + ', ' : '';
  const previousContext = [...previous].reverse().map(text => bank.find(entry => describes(text,entry))).find(Boolean);
  const scenario = bank.find(entry => describes(current?.question,entry)) || previousContext || bank[offset];
  let question;
  const topic = current?.topic ?? section.topics[0];
  if (intent === 'PRIMARY') {
    const variants = [
      row => round === 'BEHAVIORAL' || round === 'PROJECT'
        ? `${project}In your work as a ${role}, recall ${row[0]}. ${row[2]}?`
        : `For a ${role} interview, use this case. ${row[1]}. ${level}${row[2]}?`,
      row => `${project}For ${row[0]}, ${probeTask[round][0].toLowerCase()}, and what makes it the best test for a ${role}?`,
      row => `${project}For ${row[0]}, ${probeTask[round][1].toLowerCase()} before committing to a decision as a ${role}?`,
    ];
    const candidates = variants.flatMap(build => bank.map((_, index) => build(bank[(offset + index) % bank.length])));
    question = candidates.find(text => !previous.includes(text)) ?? candidates.at(-1);
  } else if (intent === 'FOLLOW_UP' || intent === 'CLARIFY_ANSWER') {
    const dimension = body.focus?.dimension;
    const task = intent === 'CLARIFY_ANSWER' && round === 'BEHAVIORAL'
      ? 'What did you personally say or do when the issue came up'
      : dimension === 'reasoning' && round === 'BEHAVIORAL'
        ? 'Why did you choose that response, and what alternative did you consider'
      : dimension === 'reasoning' || dimension === 'technical_accuracy' ? probeTask[round][1] : probeTask[round][0];
    const probes = [task, ...probeTask[round]].map(item => `Thinking about ${scenario[0]}, ${item.toLowerCase()}?`);
    question = probes.find(text=>!previous.includes(text)) ?? probes.at(-1);
  } else {
    const isProbe = current?.question.startsWith('Thinking about ');
    const probe = isProbe ? current.question.split(', ').slice(1).join(', ').replace(/\?$/, '') : '';
    const task = probe || current?.question.split('. ').at(-1)?.replace(/\?$/, '') || scenario[2];
    const lowerTask = task[0].toUpperCase() + task.slice(1);
    const context = isProbe || describes(current?.question,scenario) ? scenario[0] : 'the stated ' + topic + ' problem';
    const variants = intent === 'EXPLAIN_QUESTION'&&round==='SQL'&&describes(current?.question,scenario)
      ? [`${scenario[1]}. Work through a small example using those constraints. ${lowerTask}?`]
      : intent === 'EXPLAIN_QUESTION'
      ? [`Use ${context} as the situation. Start with a concrete example. ${lowerTask}?`,
         `Break down ${context} into the facts you need and the decision you need to make. ${lowerTask}?`]
      : [`Using ${context} as the example, explain the steps in your own words. ${lowerTask}?`,
         `Keep the constraints of ${context} in view as you walk through your reasoning. ${lowerTask}?`];
    question = variants.find(text=>!previous.includes(text)) ?? variants.at(-1);
  }
  return { contract_version: 'dialogue-language-v1', intent,
    question: { question, topic, section_name: section.name, difficulty: section.difficulty },
    source_refs: source ? [source.ref] : [], focus_dimension: body.focus?.dimension ?? null, focus_quote: body.focus?.quote ?? null };
}

const anchors = {
  BEHAVIORAL: {
    context: /\b(team|colleague|handoff|deadline|conflict|disagree|priority|milestone|feedback)\w*/i,
    action: /\bI\s+(?:asked|met|listened|scheduled|documented|agreed|proposed|explained|wrote|checked|changed|spoke|shared|summarized|clarified|negotiated)\b/i,
    result: /\b(afterward|outcome|result|agreed|shipped|resolved|learned|reduced|improved|finished)\b/i,
    advice: 'Describe your own action in the collaboration and one observable outcome.',
    actionText: 'Describes a personal action taken during the collaboration.',
  },
  TECHNICAL: {
    context: /\b(api|cache|query|database|index|retry|request|queue|worker|lease|rollout|latency|timeout|write|service|errors?)\b/i,
    action: /\b(measure|compare|test|trace|verify|limit|monitor|idempotenc\w*|key|check|index)\b/i,
    result: /\b(latency|error rate|duplicates?|cost|capacity|overload|throughput|stale|invariant)\b/i,
    advice: 'Name a failure case and explain what measurement would confirm your approach.',
    actionText: 'Names a concrete check or mechanism for the technical problem.',
  },
  PROJECT: {
    context: /\b(project|design|service|component|team|release|decision|customer|built)\b/i,
    action: /\bI\s+(?:built|implemented|chose|measured|changed|checked|traced|tested|designed|led|documented|compared)\b/i,
    result: /\b(outcome|result|verified|learned|reduced|improved|shipped|measured)\b/i,
    advice: 'Separate your contribution from the team’s work and explain how you checked the outcome.',
    actionText: 'Identifies a personal contribution to the project.',
  },
  SQL: {
    context: /\b(sql|query|join|group|window|row|rows|null|index|transaction|count|select|table)\b/i,
    action: /\b(left join|join|count|group by|order by|partition|select|transaction|index)\b/i,
    result: /\b(null|duplicates?|missing|unmatched|locks?|ties|plan|same timestamp)\b/i,
    advice: 'Use a small example row to check how the query handles an edge case.',
    actionText: 'Names a specific SQL operation to use in the explanation.',
  },
  CODING: {
    context: /\b(array|map|set|loop|input|function|return|algorithm|index|case|complexity)\b/i,
    action: /\b(iterate|iterate[sd]?|return|test|compare|store|map|set|sort)\b/i,
    result: /\b(edge case|complexity|duplicate|empty|bound|invariant)\b/i,
    advice: 'Trace a small input and state the invariant that makes the result correct.',
    actionText: 'Describes an operation the proposed code performs.',
  },
  SYSTEM_DESIGN: {
    context: /\b(service|queue|cache|client|worker|database|system|component|request|api)\b/i,
    action: /\b(add|separate|partition|isolate|replicate|use|route|cache|retry|monitor)\b/i,
    result: /\b(failure|latency|capacity|consistency|duplicate|timeout|throughput|availability)\b/i,
    advice: 'State a requirement and walk through one failure from request to recovery.',
    actionText: 'Identifies a component or operation in the proposed design.',
  },
};

function evaluateSqlScenario(body,scenario){
  const {answer}=body;
  const submitted=answer.includes('\nCandidate SQL (browser execution untrusted, not server verified):\n')
    ?answer.split('\nCandidate SQL (browser execution untrusted, not server verified):\n').at(-1):answer;
  const inventory=scenario===3;
  const criteria=inventory?[
    [/atomic|conditional update|update\s+inventory|row lock|for update/iu,'Identifies a write or locking mechanism that can protect the inventory row.'],
    [/quantity\s*(?:>=|>)|affected rows|positive quantity|stock remains|quantity (?:is |stays )?(?:positive|above zero)/iu,'Checks whether enough stock remains or whether the reservation changed a row.'],
    [/race|contention|concurrent|two (?:transactions|sessions|requests)|isolation/iu,'Addresses competing reservations.'],
  ]:[
    [/left\s+(?:outer\s+)?join|correlated subquery/iu,'Preserves customers without matching orders.'],
    [/count\s*\(\s*(?!\*)[\w."\[\]]+\s*\)|non[- ]?null (?:order|id)|count order (?:identifiers?|ids?)/iu,'Counts an order identifier instead of the outer-join placeholder.'],
    [/zero|no (?:orders?|match)|unmatched|customer\s*2|\(2,\s*0\)/iu,'Checks the customer with no matching orders.'],
  ];
  const lines=submitted.split(/(?<=[.!?])\s+|\r?\n/u).map(text=>text.trim()).filter(Boolean);
  const found=criteria.map(([pattern])=>lines.find(line=>pattern.test(line)));
  const relevant=found.some(Boolean);
  const complete=found.every(Boolean);
  const specific=inventory
    ? !found[0]?'Compare an atomic conditional UPDATE with a row lock held until commit.':
      !found[1]?'Explain the quantity predicate and how an affected-row count tells you which reservation succeeded.':
      'Test two competing transactions at quantity 1 and explain what the losing transaction observes.'
    : !found[0]?'Start with the customers table and explain how a LEFT JOIN preserves the customer with no orders.':
      !found[1]?'Compare COUNT(order_id) with COUNT(*) for the outer-join row whose order identifier is NULL.':
      'Trace customer 2 with no order rows and verify that the count is zero.';
  const feedback=!relevant?'Insufficient relevant evidence':complete?'The answer addresses the scenario and its boundary case.':
    inventory?'One or more conditions for safe concurrent stock updates remain unexplained.':'The answer leaves part of the zero-order customer case unexplained.';
  const quote=(found.find(Boolean)??lines[0]??answer).slice(0,300).trim();
  const strengths=criteria.flatMap(([,text],index)=>found[index]?[text]:[]);
  const scores={technical_accuracy:complete?4:found[0]?2:relevant?1:0,completeness:complete?3:found[1]?2:relevant?1:0,
    reasoning:complete?2:0,clarity:Number(relevant&&submitted.trim().split(/\s+/u).length>=6)};
  return {scores,total_score:Object.values(scores).reduce((sum,score)=>sum+score,0),feedback,strengths,improvements:complete?[]:[specific],
    evidence:[{kind:'feedback',index:0,dimension:'technical_accuracy',quote},
      ...found.filter(Boolean).map((line,index)=>({kind:'strength',index,dimension:'technical_accuracy',quote:line.slice(0,300).trim()})),
      ...(!complete?[{kind:'improvement',index:0,dimension:'completeness',quote}]:[])],
    ...(body.rubric_version?{assessment:{round:'SQL',rubric_version:body.rubric_version,prompt_version:body.prompt_version,
      uncertainty:complete?'LOW':relevant?'MEDIUM':'HIGH',uncertainty_code:complete?'SUFFICIENT_DETAIL':'LIMITED_DETAIL'}}:{})};
}

function evaluate(body) {
  const round = body.round ?? roundFor(body.question.section_name);
  const { answer } = body;
  const criteria = anchors[round];
  const scenarioIndex = scenarios[round].findIndex(row => describes(body.question.question,row));
  if(round==='SQL'&&(scenarioIndex===0||scenarioIndex===3))return evaluateSqlScenario(body,scenarioIndex);
  const relevance = round === 'TECHNICAL' && scenarioIndex >= 0 ? technicalCues[scenarioIndex] : criteria.context;
  const sentences = (answer.match(/[^.!?\r\n]+[.!?]*/gu) ?? []).map(s => s.trim()).filter(Boolean);
  const connects = sentence => relevance.test(sentence) || (round === 'BEHAVIORAL' &&
    /\b(concerns?|scope|agreed|disagreement|commitment|both sides)\b/i.test(sentence));
  const example = sentences.find(s => relevance.test(s));
  const action = example && sentences.find(s => criteria.action.test(s) && connects(s));
  const outcome = action && sentences.find(s => criteria.result.test(s) && connects(s));
  const reasoning = action && sentences.find(s => /\b(because|so that|trade-off|rather than|instead|in order to)\b/i.test(s) && connects(s));
  const strong = !!(action && outcome && reasoning);
  const scores = { technical_accuracy: strong ? 4 : action ? 2 : example ? 1 : 0,
    completeness: strong ? 3 : outcome ? 2 : example ? 1 : 0, reasoning: reasoning ? 2 : 0,
    clarity: Number(!!example && example.split(/\s+/u).length >= 6) };
  const boundedQuote = text => text.slice(0, 300).trim();
  const quote = boundedQuote(action || example || sentences[0] || answer);
  const rationale = round === 'BEHAVIORAL' ? 'Explain why you chose that response and one alternative you considered.'
    : 'Explain why you chose that approach and what alternative you considered.';
  const advice = !action ? criteria.advice : !outcome
    ? round === 'BEHAVIORAL' ? 'Describe what changed after your action and how you could tell.' : 'Identify one observable outcome or failure case that would show whether the approach works.'
    : rationale;
  const dimension = action && outcome ? 'reasoning' : 'completeness';
  const feedback = !example ? 'Insufficient relevant evidence' :
    strong ? 'The response describes an action, a reason and an outcome.' : 'The response leaves part of the rubric unsupported.';
  const total_score = Object.values(scores).reduce((sum, score) => sum + score, 0);
  const result = { scores, total_score, feedback, strengths: action ? [criteria.actionText] : [],
    improvements: strong ? [] : [advice],
    evidence: [
      { kind: 'feedback', index: 0, dimension, quote },
      ...(action ? [{ kind: 'strength', index: 0, dimension: 'technical_accuracy', quote: boundedQuote(action) }] : []),
      ...(strong ? [] : [{ kind: 'improvement', index: 0, dimension, quote }]),
    ] };
  if (body.rubric_version) result.assessment = { round, rubric_version: body.rubric_version, prompt_version: body.prompt_version,
    uncertainty: round === 'CODING' || !example ? 'HIGH' : strong ? 'LOW' : 'MEDIUM',
    uncertainty_code: round === 'CODING' ? 'CLAIM_NOT_VERIFIED' : strong ? 'SUFFICIENT_DETAIL' : 'LIMITED_DETAIL',
    ...(round === 'CODING' || round === 'SYSTEM_DESIGN' ? { execution_status: round === 'CODING' ? 'UNAVAILABLE' : 'NOT_APPLICABLE' } : {}) };
  return result;
}

module.exports = { turn, evaluate, roundFor };
