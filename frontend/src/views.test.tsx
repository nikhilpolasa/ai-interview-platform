import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { Dashboard } from './views';
import { api } from './api';

vi.mock('./auth',()=>({useAuth:()=>({user:{id:'owner',name:'Alex'}})}));
beforeEach(()=>vi.restoreAllMocks());
const history={items:[{id:'active',jobTitle:'API practice',status:'PAUSED',createdAt:'2026-11-15T00:00:00Z',completedAt:null,workflowManaged:true,workflowPhase:'AWAITING_ANSWER',currentPrimaryIndex:1,durationSeconds:1200}],nextCursor:null,counts:{total:1,completed:0,active:1}};
it('offers six real mode links and reopens the saved session without inventing progress',async()=>{
 vi.spyOn(api,'history').mockResolvedValue(history);
 vi.spyOn(api,'report');
 render(<MemoryRouter><Dashboard/></MemoryRouter>);
 expect(await screen.findByRole('link',{name:/Resume interview/})).toHaveAttribute('href','/interview/active');
 for(const [label,id] of [['Full Mock','FULL_MOCK'],['Technical Only','TECHNICAL_ONLY'],['Behavioral / HR Only','BEHAVIORAL_ONLY'],['Coding / DSA Only','CODING_ONLY'],['SQL Only','SQL_ONLY'],['Custom Practice','CUSTOM']]){
  expect(screen.getByRole('link',{name:new RegExp(label!.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))})).toHaveAttribute('href','/practice/new?mode='+id);
 }
 expect(screen.queryByText(/Complete an interview to see saved assessment/)).not.toBeInTheDocument();
 expect(api.report).not.toHaveBeenCalled();
});
it('uses saved report availability and offers accurate cancelled-row actions',async()=>{
 const base=history.items[0]!;
 vi.spyOn(api,'history').mockResolvedValue({...history,items:[
  {...base,status:'ABORTED',reportAccess:{action:'PARTIAL',pdf:true,partial:true}},
  {...base,id:'empty',status:'ABORTED',reportAccess:{action:'DETAILS',pdf:false,partial:true}},
 ]});
 render(<MemoryRouter><Dashboard view="interviews"/></MemoryRouter>);
 expect(await screen.findByRole('link',{name:'View partial summary'})).toHaveAttribute('href','/interview/active');
 expect(screen.getByRole('link',{name:'View session details'})).toHaveAttribute('href','/interview/empty');
 expect(screen.getAllByRole('button',{name:'Download partial PDF'})).toHaveLength(1);
});
