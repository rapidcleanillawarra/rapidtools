import { createClient, navigatorLock, processLock, type LockFunc } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
	throw new Error(
		'Missing Supabase environment variables. Make sure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your .env file'
	);
}

/**
 * Use Navigator LockManager for multi-tab token refresh safety, but skip
 * immediate (`acquireTimeout === 0`) auto-refresh ticks without throwing
 * `NavigatorLockAcquireTimeoutError` when another query/tab holds the lock.
 */
const authLock: LockFunc = async <R>(
	name: string,
	acquireTimeout: number,
	fn: () => Promise<R>
): Promise<R> => {
	if (typeof globalThis !== 'undefined' && globalThis.navigator?.locks) {
		if (acquireTimeout === 0) {
			return await globalThis.navigator.locks.request(
				name,
				{ mode: 'exclusive', ifAvailable: true },
				async (lock) => {
					if (!lock) {
						return undefined as unknown as R;
					}
					return await fn();
				}
			);
		}
		return await navigatorLock(name, acquireTimeout, fn);
	}

	return await processLock(name, acquireTimeout, fn);
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
	auth: {
		persistSession: true,
		autoRefreshToken: true,
		detectSessionInUrl: true,
		flowType: 'pkce',
		lock: authLock
	}
});
