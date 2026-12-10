export function turnLabel(kind:string,retry=false) {
  if(retry)return 'Retry attempt';
  if(kind==='PRIMARY')return 'Primary question';
  if(kind==='FOLLOW_UP')return 'Follow-up';
  if(kind==='CLARIFICATION')return 'Clarification probe';
  return kind || 'Saved question';
}

