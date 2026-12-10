import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { Setup } from './PracticeSetup';
import { practiceOptions, type PracticeOptions } from './practice-api';
import { preparation } from './preparation-api';
import { api, ApiError } from './api';
vi.mock('./auth',()=>({useAuth:()=>({user:{id:'owner'}})}));
vi.mock('./practice-api',()=>({practiceOptions:vi.fn()}));

const categories=[{id:'TECHNICAL',label:'Technical',topics:['fundamentals','APIs']},{id:'SQL',label:'SQL',topics:['joins','aggregation']},{id:'BEHAVIORAL',label:'Behavioral / HR',topics:['collaboration']},{id:'CODING',label:'Coding / DSA',topics:['algorithms'],primaryLimit:1}];
const options:PracticeOptions={version:'practice-modes-v1',categories,difficulties:['easy','medium','hard'],answerModes:['TEXT','VOICE'],modes:[{id:'FULL_MOCK',label:'Full Mock',categories:['TECHNICAL','SQL','BEHAVIORAL']},{id:'TECHNICAL_ONLY',label:'Technical Only',categories:['TECHNICAL']},{id:'BEHAVIORAL_ONLY',label:'Behavioral / HR Only',categories:['BEHAVIORAL']},{id:'CODING_ONLY',label:'Coding / DSA Only',categories:['CODING']},{id:'SQL_ONLY',label:'SQL Only',categories:['SQL']},{id:'CUSTOM',label:'Custom Practice',categories:[]}]};
beforeEach(()=>{vi.restoreAllMocks();sessionStorage.clear();vi.spyOn(preparation,'list').mockResolvedValue({documents:[]});vi.mocked(practiceOptions).mockResolvedValue(options);vi.spyOn(preparation,'interview').mockResolvedValue({interview:{id:'practice'}});vi.spyOn(api,'command').mockResolvedValue({interviewId:'practice',version:1,operationId:'job',eventCursor:0});});
const mount=()=>render(<MemoryRouter><Setup/></MemoryRouter>);
it('Practice sends the enabled coaching and adaptive policy',async()=>{
 const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());await user.click(screen.getByRole('radio',{name:/SQL Only/}));await user.click(screen.getByText('Customize Interview',{exact:true}));await user.type(screen.getByLabelText('Target role'),'Data Engineer');
 await user.click(screen.getByRole('radio',{name:"Practice"}));expect(screen.getByLabelText('Practice hints, retries and immediate feedback')).toBeChecked();await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 await waitFor(()=>expect(api.command).toHaveBeenCalled());expect(vi.mocked(api.command).mock.calls[0]![1].command.payload).toMatchObject({intelligenceMode:'adaptive-v2',coachingEnabled:true,adaptiveDifficulty:true});
});
it('loads all six modes, creates no-source SQL practice and submits the selected backend scope',async()=>{
 const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());
 expect(within(screen.getByRole('group',{name:'Interview focus'})).getAllByRole('radio')).toHaveLength(6);
 await user.click(screen.getByRole('radio',{name:/SQL Only/}));await user.click(screen.getByText('Customize Interview',{exact:true}));await user.type(screen.getByLabelText('Target role'),'Data Engineer');await user.selectOptions(screen.getByLabelText('Difficulty'),'hard');await user.selectOptions(screen.getByLabelText('Primary questions'),'1');expect(screen.getByLabelText('aggregation')).not.toBeChecked();
 await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 await waitFor(()=>expect(api.command).toHaveBeenCalled());
 expect(preparation.interview).toHaveBeenCalledWith({jobTitle:'Data Engineer',generalPractice:true},expect.any(String),expect.any(AbortSignal));
 const command=vi.mocked(api.command).mock.calls[0]![1].command;
 expect(command.payload).toMatchObject({mode:'SQL_ONLY',difficulty:'hard',answerMode:'TEXT',topics:{SQL:['joins']},primaryQuestions:1});expect(command.payload).not.toHaveProperty('rounds');
});
it('custom practice requires a category and at least one topic per category',async()=>{
 const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());await user.click(screen.getByRole('radio',{name:/Custom Practice/}));await user.click(screen.getByText('Customize Interview',{exact:true}));
 await user.click(screen.getByLabelText('Technical',{selector:'input'}));expect(screen.getByRole('button',{name:'Prepare Interview'})).toBeDisabled();
 await user.click(screen.getByLabelText('SQL',{selector:'input'}));await user.type(screen.getByLabelText('Target role'),'SQL Developer');await user.click(screen.getByLabelText('joins'));await user.click(screen.getByLabelText('aggregation'));await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Choose at least one topic');expect(preparation.interview).not.toHaveBeenCalled();
});
it('custom practice offers one primary question per selected category, including a two-category plan',async()=>{
 const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());await user.click(screen.getByRole('radio',{name:/Custom Practice/}));await user.click(screen.getByText('Customize Interview',{exact:true}));await user.click(screen.getByLabelText('SQL',{selector:'input'}));
 expect(within(screen.getByLabelText('Primary questions')).getByRole('option',{name:/^2$/})).toBeInTheDocument();await user.selectOptions(screen.getByLabelText('Primary questions'),'2');expect(screen.getByLabelText('Primary questions')).toHaveValue('2');
});
it('coding-only practice reflects the current catalog limit instead of repeating the same problem',async()=>{
 const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());await user.click(screen.getByRole('radio',{name:/Coding .* Only/}));await user.click(screen.getByText('Customize Interview',{exact:true}));
 await waitFor(()=>expect(screen.getByLabelText('Primary questions')).toHaveValue('1'));expect(within(screen.getByLabelText('Primary questions')).getAllByRole('option')).toHaveLength(1);
});
it('ambiguous creation retries the same saved body and key rather than duplicating an interview',async()=>{
 vi.mocked(preparation.interview).mockRejectedValueOnce(new ApiError(0,'Interrupted',true));const user=userEvent.setup();mount();await waitFor(()=>expect(screen.getByRole('radio',{name:/Technical Only/})).toBeEnabled());await user.type(screen.getByLabelText('Target role'),'Practice Engineer');await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 await user.click(await screen.findByRole('button',{name:'Retry saved configuration'}));await waitFor(()=>expect(api.command).toHaveBeenCalled());
 const calls=vi.mocked(preparation.interview).mock.calls;expect(calls[1]!.slice(0,2)).toEqual(calls[0]!.slice(0,2));expect(sessionStorage.getItem('aperture.setup:owner')).toBeNull();
});
it('unavailable mode metadata disables setup rather than inventing a configuration',async()=>{
 vi.mocked(practiceOptions).mockRejectedValue(new ApiError(503,'Configuration unavailable'));mount();expect(await screen.findByRole('alert')).toHaveTextContent('Configuration unavailable');expect(screen.getByRole('button',{name:'Prepare Interview'})).toBeDisabled();
});

it('dashboard deep links select a mode and presets submit supported fields without enabling execution',async()=>{
 const user=userEvent.setup();render(<MemoryRouter initialEntries={['/practice/new?mode=SQL_ONLY']}><Setup/></MemoryRouter>);
 await waitFor(()=>expect(screen.getByRole('radio',{name:/SQL Only/})).toBeChecked());
 await user.click(screen.getByRole('radio',{name:/Quick/}));
 await user.click(screen.getByText('Customize Interview',{exact:true}));
 expect(screen.getByLabelText('Response time budget')).toHaveValue('15');
 await user.type(screen.getByLabelText('Target role'),'Data Engineer');
 await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 await waitFor(()=>expect(api.command).toHaveBeenCalled());
 expect(vi.mocked(api.command).mock.calls[0]![1].command.payload).toMatchObject({mode:'SQL_ONLY',durationMinutes:15,difficulty:'medium',primaryQuestions:2});
 expect(vi.mocked(api.command).mock.calls[0]![1].command.payload).not.toHaveProperty('sqlWorkspace');
});

it('turning adaptive follow-ups off saves zero despite the previous cap and preserves the chosen goal',async()=>{
 const user=userEvent.setup();
 render(<MemoryRouter initialEntries={['/practice/new?mode=SQL_ONLY']}><Setup/></MemoryRouter>);
 await user.click(await screen.findByRole('radio',{name:'Mock Interview'}));
 await user.type(screen.getByRole('combobox',{name:'Target role'}),'Data Engineer');
 await user.click(screen.getByText('Customize Interview',{exact:true}));
 expect(screen.getByLabelText('Follow-ups per question')).toHaveValue('1');
 await user.click(screen.getByLabelText('Adaptive follow-ups'));
 expect(screen.getByLabelText('Follow-ups per question')).toHaveValue('0');
 await user.click(screen.getByRole('button',{name:'Prepare Interview'}));
 await waitFor(()=>expect(api.command).toHaveBeenCalled());
 expect(vi.mocked(api.command).mock.calls[0]![1].command.payload).toMatchObject({
  goal:'MOCK_INTERVIEW',mode:'SQL_ONLY',maxFollowups:0,adaptiveDifficulty:false,coachingEnabled:false,
 });
});
