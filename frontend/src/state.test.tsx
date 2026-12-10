import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { usePolling } from './state';
import { ApiError } from './api';
afterEach(()=>vi.useRealTimers());
it('stops after five transient failures and only resumes on explicit retry',async()=>{
  vi.useFakeTimers(); const load=vi.fn().mockRejectedValue(new ApiError(0,'offline',true));
  const {result,unmount}=renderHook(()=>usePolling(load));
  await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});
  expect(load).toHaveBeenCalledTimes(5); expect(result.current.stopped).toBe(true);
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000);}); expect(load).toHaveBeenCalledTimes(5);
  await act(async()=>{result.current.refresh();}); expect(load).toHaveBeenCalledTimes(6); unmount();
});
