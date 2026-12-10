import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api';
import { api } from './api';
import { preparation } from './preparation-api';
const user = { id:'owner', email:'owner@example.invalid', name:null, emailVerifiedAt:null, emailVerificationRequired:false };
afterEach(() => vi.unstubAllGlobals());
describe('browser API boundary', () => {
  it('uploads raw PDF bytes with authenticated cookies and session CSRF rather than JSON/base64',async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({user,csrfToken:'c'.repeat(32)}))).mockResolvedValueOnce(new Response(JSON.stringify({documentId:'d',version:{id:'v',revision:1,status:'PENDING',confirmed:false,errorCode:null,createdAt:new Date().toISOString()}})));
    vi.stubGlobal('fetch',fetcher);await api.me();const file=new File(['%PDF-1.7 synthetic %%EOF'],'resume.pdf',{type:'application/pdf'});await preparation.upload(file,'stable-upload-key');const request=fetcher.mock.calls[1];expect(request[0]).toBe('/api/preparation/resumes');expect(request[1].body).toBe(file);expect(request[1].credentials).toBe('include');expect(request[1].headers).toMatchObject({'Content-Type':'application/pdf','X-CSRF-Token':'c'.repeat(32),'Idempotency-Key':'stable-upload-key'});api.clear();
  });
  it('uses same-origin authenticated cookies, verified CSRF and stable command preconditions',async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({user,csrfToken:'c'.repeat(32)}))).mockImplementation(()=>Promise.resolve(new Response(JSON.stringify({interviewId:'i',version:2,operationId:'j',eventCursor:3}))));
    vi.stubGlobal('fetch',fetcher); const client=new ApiClient(); await client.me();
    const pending={key:'stable-request-key',version:1,command:{type:'answer',payload:{questionId:'q',answer:'Evidence'}}};
    await client.command('i',pending); await client.command('i',pending);
    const first=fetcher.mock.calls[1]; expect(first[0]).toBe('/api/interviews/i/commands'); expect(first[1].credentials).toBe('include');
    expect(first[1].headers).toMatchObject({'X-CSRF-Token':'c'.repeat(32),'Idempotency-Key':pending.key,'If-Match':'"1"'});
    expect(fetcher.mock.calls[2][1].body).toBe(first[1].body);
  });
  it('rejects malformed successful responses rather than inventing state',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify({status:'COMPLETED'}))));
    await expect(new ApiClient().snapshot('i')).rejects.toMatchObject({status:502});
  });
  it('classifies non-JSON proxy failures as retryable API outages without exposing gateway content',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('private gateway diagnostic',{status:503,headers:{'Content-Type':'text/html'}})));
    await expect(new ApiClient().snapshot('i')).rejects.toMatchObject({status:503,retryable:true,message:expect.stringContaining('temporarily unavailable')});
  });
  it('public login failure does not expire an existing session; protected failures do',async()=>{
    const expired=vi.fn(); window.addEventListener('aperture:expired',expired);
    vi.stubGlobal('fetch',vi.fn().mockImplementation(()=>Promise.resolve(new Response(JSON.stringify({message:'Invalid credentials'}),{status:401}))));
    const client=new ApiClient(); await expect(client.authenticate('login','a@example.invalid','incorrect password')).rejects.toBeInstanceOf(ApiError); expect(expired).not.toHaveBeenCalled();
    await expect(client.history()).rejects.toMatchObject({status:401}); expect(expired).toHaveBeenCalledTimes(1); window.removeEventListener('aperture:expired',expired);
  });
  it('propagates navigation cancellation and distinguishes ambiguous network failures',async()=>{
    const controller=new AbortController(); controller.abort();
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new DOMException('Aborted','AbortError')));
    await expect(new ApiClient().snapshot('i',controller.signal)).rejects.toMatchObject({name:'AbortError'});
    await expect(new ApiClient().snapshot('i')).rejects.toMatchObject({status:0,retryable:true});
  });
});
