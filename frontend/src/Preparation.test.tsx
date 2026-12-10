import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { preparation, type DocumentData } from './preparation-api';
import { DocumentReview, GroundingComparison, PreparationLibrary } from './Preparation';
import { InterviewContext } from './InterviewContext';

const profile={name:'Alex',email:null,phone:null,location:null,summary:'Unverified summary',skills:['Python'],education:[],experience:[],projects:[],achievements:[],certifications:[],links:[],volunteer_experience:[],participation:[]};
function document():DocumentData{return{id:'d',kind:'RESUME',createdAt:new Date().toISOString(),expiresAt:null,versions:[{id:'v1',revision:1,status:'READY',confirmed:false,errorCode:null,createdAt:new Date().toISOString(),sourceText:'Alex develops Python services and explains database trade-offs.',profile,claims:[{path:'/summary',value:'Unverified summary',origin:'INFERRED',quote:null,start:null,end:null,confirmed:false}]}]};}
beforeEach(()=>{vi.restoreAllMocks();vi.spyOn(preparation,'document').mockResolvedValue({document:document()});vi.spyOn(preparation,'list').mockResolvedValue({documents:[]});});
function review(){return render(<MemoryRouter initialEntries={['/preparation/d']}><Routes><Route path="/preparation/:id" element={<DocumentReview/>}/></Routes></MemoryRouter>);}
it('review corrections send an immutable base-version reference and explicit provenance attestation',async()=>{
  const save=vi.spyOn(preparation,'save').mockResolvedValue({versionId:'v2'});const user=userEvent.setup();review();
  await screen.findByRole('textbox',{name:'Profile /name'});
  await user.clear(screen.getByRole('textbox',{name:'Profile /name'}));await user.type(screen.getByRole('textbox',{name:'Profile /name'}),'Alex Morgan');
  await user.click(screen.getByRole('checkbox',{name:/I attest \/summary/}));await user.click(screen.getByRole('checkbox',{name:/I reviewed this profile/}));
  await user.click(screen.getByRole('button',{name:'Save reviewed version'}));await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));
  expect(save.mock.calls[0][0]).toBe('d');expect(save.mock.calls[0][1]).toMatchObject({baseVersionId:'v1',profile:{name:'Alex Morgan'},confirmed:true,acceptedInferences:['/summary']});
  expect(save.mock.calls[0][2]).toMatch(/^[a-f0-9-]+$/);expect(save.mock.calls[0][1]).not.toHaveProperty('userId');
});
it('pending extraction is observable without fabricating a profile or starting another analysis',async()=>{
  const d=document();d.versions[0]={...d.versions[0],status:'RUNNING',profile:null,claims:null,sourceText:null};vi.mocked(preparation.document).mockResolvedValue({document:d});const retry=vi.spyOn(preparation,'retry');review();
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('Extracting and analyzing safely'));expect(screen.queryByRole('button',{name:'Save reviewed version'})).not.toBeInTheDocument();expect(retry).not.toHaveBeenCalled();
});
it('JD source edits request a new analysis version rather than changing extracted facts in place',async()=>{
  const d=document();d.kind='JD';d.versions[0].profile={title:{text:'Engineer',quote:'Engineer'},seniority:null,responsibilities:[],required_skills:[],preferred_skills:[],technologies:[],expectations:[]};d.versions[0].claims=[];vi.mocked(preparation.document).mockResolvedValue({document:d});const save=vi.spyOn(preparation,'save').mockResolvedValue({versionId:'v2'});const user=userEvent.setup();review();
  await screen.findByLabelText('JD source text');await user.clear(screen.getByLabelText('JD source text'));const source='Engineer role requiring Python and PostgreSQL services, reliable API delivery and collaboration.';await user.type(screen.getByLabelText('JD source text'),source);await user.click(screen.getByRole('button',{name:'Analyze revised JD'}));await waitFor(()=>expect(save).toHaveBeenCalledTimes(1));expect(save.mock.calls[0][1]).toMatchObject({baseVersionId:'v1',text:source,confirmed:false});expect(save.mock.calls[0][1]).not.toHaveProperty('profile');
});
it('invalid upload is rejected before any service request',async()=>{
  const upload=vi.spyOn(preparation,'upload');const user=userEvent.setup({applyAccept:false});render(<MemoryRouter><PreparationLibrary/></MemoryRouter>);
  await user.upload(screen.getByLabelText('Resume PDF'),new File(['not PDF content but long enough'],'resume.pdf',{type:'text/plain'}));fireEvent.submit(screen.getByRole('button',{name:'Upload and extract'}).closest('form')!);expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PDF up to 5 MiB');expect(upload).not.toHaveBeenCalled();
});
it('compares source claims through the API without labeling missing evidence as lack of ability',async()=>{
  vi.spyOn(preparation,'compare').mockResolvedValue({comparison:[{requirement:'Kubernetes',requirementRef:'jd/0',quote:'Kubernetes',status:'NOT_EVIDENCED',claimRefs:[],uncertainty:'Absence of evidence does not establish lack of skill.'}]});render(<MemoryRouter><GroundingComparison resumeVersionId="r" jdVersionId="j"/></MemoryRouter>);
  await userEvent.click(await screen.findByText('Compare resume claims with job requirements'));
  const finding=screen.getByText(/Kubernetes.*Not evidenced in resume/);
  expect(finding).toBeVisible();await userEvent.click(finding);
  expect(screen.getByText('Absence of evidence does not establish lack of skill.')).toBeVisible();
});
it('offers earlier reviewed versions even while the latest JD revision is pending',async()=>{
  const now=new Date().toISOString();
  render(<MemoryRouter><InterviewContext library={{documents:[{id:'j',kind:'JD',createdAt:now,expiresAt:null,versions:[
    {id:'pending',revision:3,status:'PENDING',confirmed:false,errorCode:null,createdAt:now},
    {id:'reviewed',revision:2,status:'READY',confirmed:true,errorCode:null,createdAt:now},
  ]}]}} resumeChoice="none" jdChoice="none" chooseResume={()=>{}} chooseJd={()=>{}} pending={null}
    setPending={()=>{}} refresh={()=>{}} background="" setBackground={()=>{}}/></MemoryRouter>);
  expect(screen.getByRole('option',{name:/Job description.*v2/})).toHaveValue('reviewed');
  expect(screen.queryByRole('option',{name:/v3/})).not.toBeInTheDocument();
});
it('historical profiles are read-only and retain their original source',async()=>{
  const d=document();vi.mocked(preparation.document).mockResolvedValue({document:d,history:[{...d.versions[0],id:'newer',revision:2},d.versions[0]]});vi.spyOn(preparation,'version').mockResolvedValue({version:d.versions[0]});
  render(<MemoryRouter initialEntries={['/preparation/d?version=v1']}><Routes><Route path="/preparation/:id" element={<DocumentReview/>}/></Routes></MemoryRouter>);expect(await screen.findByText(/This historical version is read-only/)).toBeVisible();expect(await screen.findByRole('textbox',{name:'Profile /name'})).toBeDisabled();expect(screen.getByRole('button',{name:'Save reviewed version'})).toBeDisabled();
});
