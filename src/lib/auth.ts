import { browser } from '$app/environment';
import { base } from '$app/paths';
import { supabase } from '$lib/supabase';
import type { AuthError, Session, User } from '@supabase/supabase-js';
import { get, writable, type Writable } from 'svelte/store';

/**
 * Supabase Auth user normalized with `uid` and `displayName` aliases so
 * existing consumers work cleanly alongside `id` and `user_metadata`.
 */
export type AuthUser = User & {
	uid: string;
	displayName: string | null;
};

export const currentUser: Writable<AuthUser | null> = writable(null);
export const currentSession: Writable<Session | null> = writable(null);
export const isLoadingAuth: Writable<boolean> = writable(true);
export const authError: Writable<AuthError | Error | unknown | null> = writable(null);
export const isPasswordRecovery: Writable<boolean> = writable(false);

function toAuthUser(user: User | null): AuthUser | null {
	if (!user) return null;
	const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
	const fullName =
		(typeof meta.full_name === 'string' && meta.full_name.trim()) ||
		(typeof meta.display_name === 'string' && meta.display_name.trim()) ||
		null;

	return {
		...user,
		uid: user.id,
		displayName: fullName
	};
}

let authInitPromise: Promise<void> | null = null;

function initSupabaseAuth(): Promise<void> {
	if (authInitPromise) return authInitPromise;

	if (!browser) {
		isLoadingAuth.set(false);
		authInitPromise = Promise.resolve();
		return authInitPromise;
	}

	supabase.auth.onAuthStateChange((event, session) => {
		currentSession.set(session);
		currentUser.set(toAuthUser(session?.user ?? null));

		if (event === 'PASSWORD_RECOVERY') {
			isPasswordRecovery.set(true);
		} else if (event === 'SIGNED_OUT') {
			isPasswordRecovery.set(false);
		}

		if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
			authError.set(null);
		}

		isLoadingAuth.set(false);
	});

	authInitPromise = (async () => {
		try {
			const {
				data: { session },
				error
			} = await supabase.auth.getSession();

			if (error) {
				console.error('Supabase getSession error:', error);
				authError.set(error);
				currentSession.set(null);
				currentUser.set(null);
				return;
			}

			if (session) {
				currentSession.set(session);
				currentUser.set(toAuthUser(session.user));

				// Pass the access token explicitly so GoTrueClient skips acquiring the Navigator lock during HTTP validation.
				const { data: userData, error: userError } = await supabase.auth.getUser(
					session.access_token
				);
				if (userError) {
					const status = (userError as { status?: number }).status;
					// Clear locally if the session was revoked or user no longer exists.
					if (status === 401 || status === 403 || status === 404) {
						await supabase.auth.signOut({ scope: 'local' });
						currentSession.set(null);
						currentUser.set(null);
						return;
					}
					console.warn('Supabase getUser check warning:', userError);
					return;
				}

				if (userData.user) {
					currentUser.set(toAuthUser(userData.user));
				}
			} else {
				currentSession.set(null);
				currentUser.set(null);
			}
		} catch (error) {
			console.error('Supabase auth initialization error:', error);
			authError.set(error);
			currentSession.set(null);
			currentUser.set(null);
		} finally {
			isLoadingAuth.set(false);
		}
	})();

	return authInitPromise;
}

void initSupabaseAuth();

/** Resolves with the current user once Supabase auth has finished initializing. */
export async function waitForAuth(): Promise<AuthUser | null> {
	await initSupabaseAuth();
	if (!get(isLoadingAuth)) {
		return get(currentUser);
	}

	return new Promise((resolve) => {
		const unsubscribe = isLoadingAuth.subscribe((loading) => {
			if (!loading) {
				unsubscribe();
				resolve(get(currentUser));
			}
		});
	});
}

export async function loginWithEmailPassword(email: string, password: string): Promise<void> {
	isLoadingAuth.set(true);
	authError.set(null);
	try {
		const { data, error } = await supabase.auth.signInWithPassword({
			email: email.trim(),
			password
		});

		if (error) {
			throw error;
		}

		currentSession.set(data.session);
		currentUser.set(toAuthUser(data.user));
		isPasswordRecovery.set(false);
		isLoadingAuth.set(false);
	} catch (error) {
		console.error('Supabase login error:', error);
		authError.set(error);
		isLoadingAuth.set(false);
		throw error;
	}
}

export async function logoutUser(): Promise<void> {
	isLoadingAuth.set(true);
	authError.set(null);
	try {
		const { error } = await supabase.auth.signOut();
		if (error) {
			throw error;
		}
		currentSession.set(null);
		currentUser.set(null);
		isPasswordRecovery.set(false);
		isLoadingAuth.set(false);
	} catch (error) {
		console.error('Supabase logout error:', error);
		authError.set(error);
		isLoadingAuth.set(false);
		throw error;
	}
}

export async function sendPasswordReset(email: string): Promise<void> {
	const redirectTo = browser ? `${window.location.origin}${base}/auth/reset-password` : undefined;
	const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
		redirectTo
	});
	if (error) {
		console.error('Supabase sendPasswordReset error:', error);
		throw error;
	}
}

export async function updateUserPassword(newPassword: string): Promise<void> {
	const { data, error } = await supabase.auth.updateUser({ password: newPassword });
	if (error) {
		console.error('Supabase updateUserPassword error:', error);
		throw error;
	}
	if (data.user) {
		currentUser.set(toAuthUser(data.user));
	}
	isPasswordRecovery.set(false);
}

/**
 * Exchanges a PKCE recovery/auth code from the URL query string for a session.
 * Safe to call if `detectSessionInUrl` has not already consumed the code.
 */
export async function exchangeAuthCode(code: string): Promise<Session | null> {
	const { data, error } = await supabase.auth.exchangeCodeForSession(code);
	if (error) {
		console.error('Supabase exchangeCodeForSession error:', error);
		throw error;
	}
	currentSession.set(data.session);
	currentUser.set(toAuthUser(data.user));
	return data.session;
}

export interface SetUserPasswordResult {
	ok: boolean;
	created: boolean;
	authUserId: string;
	email: string;
}

/**
 * Sets a user's password directly (or creates & confirms their Supabase Auth login
 * if they only exist in `public.users`) via the `admin-set-user-password` Edge Function.
 */
export async function setUserPasswordAdmin(params: {
	authUserId?: string | null;
	email?: string;
	password: string;
}): Promise<SetUserPasswordResult> {
	const { data, error } = await supabase.functions.invoke('admin-set-user-password', {
		body: {
			authUserId: params.authUserId ?? null,
			email: params.email?.trim() || undefined,
			password: params.password
		}
	});

	if (error) {
		let errorMessage = error.message || 'Failed to set user password.';
		let errorCode: string | undefined;

		const context = (error as { context?: Response }).context;
		if (context && typeof context.json === 'function') {
			try {
				const parsed = (await context.json()) as { error?: string; code?: string };
				if (parsed?.error) {
					errorMessage = parsed.error;
				}
				if (parsed?.code) {
					errorCode = parsed.code;
				}
			} catch {
				// Ignore JSON parse failure and fall back to invoke error message
			}
		}

		const enrichedError = new Error(errorMessage) as Error & { code?: string };
		if (errorCode) {
			enrichedError.code = errorCode;
		}
		console.error('Supabase setUserPasswordAdmin error:', enrichedError);
		throw enrichedError;
	}

	const result = data as SetUserPasswordResult | null;
	if (!result?.ok) {
		throw new Error('Unexpected response while setting user password.');
	}

	return result;
}
