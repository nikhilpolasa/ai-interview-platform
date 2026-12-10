import { z } from 'zod';
import { api } from './api';
export const PracticeSchema=z.object({version:z.literal('practice-modes-v1'),mode:z.string(),categories:z.array(z.string()),topics:z.record(z.string(),z.array(z.string())),difficulty:z.enum(['easy','medium','hard']),answerMode:z.enum(['TEXT','VOICE']),primaryQuestions:z.number().int(),sqlWorkspace:z.boolean().optional()});
const OptionsSchema=z.object({version:z.literal('practice-modes-v1'),modes:z.array(z.object({id:z.string(),label:z.string(),categories:z.array(z.string())})),categories:z.array(z.object({id:z.string(),label:z.string(),topics:z.array(z.string()),primaryLimit:z.number().int().positive().optional()})),difficulties:z.array(z.string()),answerModes:z.array(z.string()),voiceAvailable:z.boolean().optional()});
export type PracticeOptions=z.infer<typeof OptionsSchema>;
export const practiceOptions=(signal?:AbortSignal)=>api.request('/interviews/options',OptionsSchema,{signal});
