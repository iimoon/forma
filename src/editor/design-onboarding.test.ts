import {beforeEach,afterEach,expect,test,vi} from 'vitest'
beforeEach(()=>{vi.resetModules();vi.stubGlobal('localStorage',{getItem:vi.fn(()=>null),setItem:vi.fn()})})
afterEach(()=>vi.unstubAllGlobals())
test('a fresh or malformed preference leaves first-use available',async()=>{
 const prefs=await import('./design-onboarding');expect(prefs.readDesignOnboarding()).toBeNull()
 vi.mocked(localStorage.getItem).mockReturnValue('{invalid');expect(prefs.readDesignOnboarding()).toBeNull()
 vi.mocked(localStorage.getItem).mockReturnValue('{"version":2,"status":"completed"}');expect(prefs.readDesignOnboarding()).toBeNull()
 vi.mocked(localStorage.getItem).mockReturnValue('{"version":1,"status":["completed"]}');expect(prefs.readDesignOnboarding()).toBeNull()
})
test.each(['completed','skipped','dismissed']as const)('remembers %s only in the versioned preference key',async status=>{
 const prefs=await import('./design-onboarding');prefs.rememberDesignOnboarding(status)
 expect(localStorage.setItem).toHaveBeenCalledExactlyOnceWith('forma:onboarding:design:v1',JSON.stringify({version:1,status}))
 vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({version:1,status}));expect(prefs.readDesignOnboarding()).toEqual({version:1,status})
})
test('denied preference storage remains optional and does not repeatedly prompt this session',async()=>{
 const prefs=await import('./design-onboarding');vi.mocked(localStorage.getItem).mockImplementation(()=>{throw new DOMException('denied','SecurityError')});vi.mocked(localStorage.setItem).mockImplementation(()=>{throw new DOMException('denied','SecurityError')})
 expect(()=>prefs.rememberDesignOnboarding('skipped')).not.toThrow();expect(prefs.readDesignOnboarding()?.status).toBe('skipped')
})
