// Presentation only. Server options remain the authority for supported modes.
export const modeGuide: Record<string, { title: string; description: string; format: string }> = {
  FULL_MOCK: { title: 'Full Mock', description: 'A balanced interview across your selected role’s core skills, projects and collaboration.', format: 'Assessment first. Feedback is available after you finish; coaching stays off.' },
  TECHNICAL_ONLY: { title: 'Technical Only', description: 'Explain fundamentals, reason through trade-offs and defend technical decisions.', format: 'Conversational questions with focused follow-ups. No code execution is required.' },
  BEHAVIORAL_ONLY: { title: 'Behavioral / HR Only', description: 'Practice concrete examples of collaboration, ownership and difficult decisions.', format: 'Discuss what happened, what you did and what you learned.' },
  CODING_ONLY: { title: 'Coding / DSA Only', description: 'Work through a versioned problem, save your solution and explain your approach.', format: 'JavaScript and TypeScript offer browser previews. Python, Java, C and C++ support source review only.' },
  SQL_ONLY: { title: 'SQL Only', description: 'Practice queries, joins and data-model trade-offs with targeted discussion.', format: 'Choose discussion or the SQLite workspace. Public-case browser results are not server-verified.' },
  CUSTOM: { title: 'Custom Practice', description: 'Combine the categories and topics you want to work on.', format: 'Your selections define the scope of questions and follow-ups.' },
};
