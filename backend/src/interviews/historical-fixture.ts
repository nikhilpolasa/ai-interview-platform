export function historicalFixtureMismatch(report?: { assessmentSource?: string; answers: {questionId:string;question:string;answer:string;assessment?:{round:string}}[]; claims:{questionId:string;text:string}[] }) {
  return !!report && !report.assessmentSource && report.answers.some(answer => {
    if (answer.assessment?.round !== 'BEHAVIORAL') return false;
    const claims = report.claims.filter(claim => claim.questionId === answer.questionId);
    const knownFixture = claims.some(claim => claim.text === 'Explains indexed lookup.') &&
      claims.some(claim => claim.text === 'Explain the write overhead and storage cost of maintaining an index.');
    return knownFixture || claims.some(claim =>
      /indexed lookup|write overhead|maintaining an index/i.test(claim.text) &&
      !/index|write overhead/i.test(answer.question + ' ' + answer.answer));
  });
}
