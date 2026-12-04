import { useLiveQuery } from 'dexie-react-hooks';
import { useAccount } from './auth';
import { accountDatabase } from './account-reading';
import { db } from './db';
import { staticHost } from './hosting';
export function useReadingOwner() {
 const account = useAccount();
 const owner = !staticHost ? account.session?.user.id ?? account.localAccount?.id : undefined;
 return { store: owner ? accountDatabase(owner) : db, checking: !staticHost && account.checking, unavailable: !staticHost && !!account.error && !owner };
}
export function useReadingProfile() {
 const owner = useReadingOwner();
 const data = useLiveQuery(async()=> {
  try { return { scope: owner.store.scope, profile: await owner.store.readingProfiles.get('reading'), draft: await owner.store.readingDrafts.get('active'), error:false }; }
  catch { return { scope: owner.store.scope, profile:undefined, draft:undefined, error:true }; }
 },[owner.store]);
 const current = !owner.checking && !owner.unavailable && data?.scope === owner.store.scope;
 return { ...owner, profile: current ? data.profile : undefined, draft: current ? data.draft : undefined, loaded: current, error: current && data.error };
}
