export const DESIGN_ONBOARDING_KEY='forma:onboarding:design:v1'
export type DesignOnboardingPreference={version:1;status:'completed'|'skipped'|'dismissed'}
let sessionPreference:DesignOnboardingPreference|null=null
export function readDesignOnboarding():DesignOnboardingPreference|null{
 try{
  const raw=localStorage.getItem(DESIGN_ONBOARDING_KEY)
  if(!raw)return sessionPreference
  const value:unknown=JSON.parse(raw)
  if(!value||typeof value!=='object'||!('version'in value)||value.version!==1||!('status'in value)||typeof value.status!=='string'||!['completed','skipped','dismissed'].includes(value.status))return null
  return {version:1,status:value.status as DesignOnboardingPreference['status']}
 }catch{return sessionPreference}
}
export function rememberDesignOnboarding(status:DesignOnboardingPreference['status']){
 sessionPreference={version:1,status}
 try{localStorage.setItem(DESIGN_ONBOARDING_KEY,JSON.stringify(sessionPreference))}catch{/* Optional preference: a denied write must never block editing. */}
}
