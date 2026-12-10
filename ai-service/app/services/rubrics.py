"""Versioned author-proposed anchors. Human calibration status is tracked separately."""
RUBRIC_VERSION='round-anchors-v2'
PROMPT_VERSION='round-evaluation-v2'
ANCHORS={
 'SQL':{
  'technical_accuracy':['No relevant SQL reasoning or incorrect semantics.','Major query/relational errors with one relevant detail.','Partially correct query reasoning with material errors.','Mostly correct SQL semantics with bounded omissions.','Correct reasoning about the stated schema, NULLs, duplicates and relevant SQL semantics; query not executed.'],
  'completeness':['Does not address the SQL question.','Addresses one query requirement.','Covers most stated query constraints.','Covers the query requirements and relevant edge cases.'],
  'reasoning':['No query rationale.','One relevant justification.','Justifies query alternatives or performance assumptions without inventing measurements.'],
  'clarity':['Query explanation cannot be followed.','SQL reasoning is understandable, including explicit uncertainty.']},
 'TECHNICAL':{
  'technical_accuracy':['No relevant technical evidence or fundamentally incorrect.','Major errors with one relevant fact.','Partially correct with material omissions/errors.','Mostly correct; small bounded issues.','Correct, specific and supported within the answer.'],
  'completeness':['Does not address the question.','Addresses one important part.','Covers most important requirements.','Covers the main requirements and relevant constraints.'],
  'reasoning':['No usable justification.','A relevant reason or trade-off, with limited support.','Clear alternatives/trade-offs and a justified choice.'],
  'clarity':['Meaning cannot be reliably followed.','The explanation is understandable, including an honest admission of uncertainty.']},
 'PROJECT':{
  'technical_accuracy':['No coherent engineering explanation.','Claims implementation without explaining it, or major inconsistencies.','Plausible but incomplete engineering account.','Coherent design and attribution with small technical gaps.','Specific internally consistent engineering explanation; personal claims remain unverified.'],
  'completeness':['Does not answer.','Mentions one component or personal action.','Explains role and main design choices.','Explains contribution, constraints, validation and limitations.'],
  'reasoning':['No rationale.','One reason for a design choice.','Defensible alternatives, trade-offs and learning.'],
  'clarity':['The account cannot be followed.','The candidate’s explanation and attribution are understandable.']},
 'BEHAVIORAL':{
  'technical_accuracy':['No relevant example or internally contradictory account.','Vague assertion without an identifiable action.','Plausible but nonspecific example.','Specific internally consistent account with own actions.','Specific consistent account that distinguishes actions, outcomes and limitations; not verified historical truth.'],
  'completeness':['No relevant evidence.','Provides only situation or action.','Gives situation and own action, with some result.','Gives relevant situation, action, outcome and reflection.'],
  'reasoning':['No explanation for decisions.','Gives a motive or lesson.','Explains choices, alternatives and learning.'],
  'clarity':['The example cannot be understood.','The example is understandable without rewarding polish, confidence or personality.']}}
