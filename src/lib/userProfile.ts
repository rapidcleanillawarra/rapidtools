import { browser } from '$app/environment';
import { currentUser } from './auth';
import { supabase } from './supabase';
import { get, writable, type Writable } from 'svelte/store';

export interface UserProfile {
	id?: string;
	uid: string;
	authUserId?: string | null;
	firstName: string;
	lastName: string;
	email: string;
	fullName?: string;
	legacyFirebaseUid?: string | null;
}

interface PublicUserRow {
	id: string;
	auth_user_id: string | null;
	email: string;
	full_name: string;
	first_name: string | null;
	last_name: string | null;
	legacy_firebase_uid: string | null;
}

export const userProfile: Writable<UserProfile | null> = writable(null);

if (browser) {
	currentUser.subscribe((user) => {
		if (!user) {
			userProfile.set(null);
		}
	});
}

function splitFullName(fullName: string | null | undefined): { firstName: string; lastName: string } {
	const trimmed = (fullName ?? '').trim();
	if (!trimmed) return { firstName: '', lastName: '' };
	const spaceIdx = trimmed.indexOf(' ');
	if (spaceIdx === -1) return { firstName: trimmed, lastName: '' };
	return {
		firstName: trimmed.slice(0, spaceIdx).trim(),
		lastName: trimmed.slice(spaceIdx + 1).trim()
	};
}

function mapRowToProfile(row: PublicUserRow): UserProfile {
	const fallback = splitFullName(row.full_name);
	const firstName = (row.first_name ?? '').trim() || fallback.firstName;
	const lastName = (row.last_name ?? '').trim() || fallback.lastName;
	const fullName =
		(row.full_name ?? '').trim() || [firstName, lastName].filter(Boolean).join(' ').trim();

	return {
		id: row.id,
		uid: row.auth_user_id || row.id,
		authUserId: row.auth_user_id ?? null,
		firstName,
		lastName,
		email: row.email || '',
		fullName,
		legacyFirebaseUid: row.legacy_firebase_uid
	};
}

const USER_SELECT_COLUMNS =
	'id, auth_user_id, email, full_name, first_name, last_name, legacy_firebase_uid';

export async function fetchUserProfile(
	authUserId: string,
	emailHint?: string | null
): Promise<UserProfile | null> {
	try {
		const { data, error } = await supabase
			.from('users')
			.select(USER_SELECT_COLUMNS)
			.eq('auth_user_id', authUserId)
			.maybeSingle();

		if (error) {
			throw error;
		}

		let row = data as PublicUserRow | null;

		if (!row) {
			const fallbackEmail = emailHint?.trim() || get(currentUser)?.email?.trim() || null;
			if (fallbackEmail) {
				const { data: byEmail, error: emailError } = await supabase
					.from('users')
					.select(USER_SELECT_COLUMNS)
					.ilike('email', fallbackEmail)
					.maybeSingle();

				if (emailError) {
					throw emailError;
				}
				row = byEmail as PublicUserRow | null;
			}
		}

		if (row) {
			const profile = mapRowToProfile(row);
			userProfile.set(profile);
			return profile;
		}

		userProfile.set(null);
		return null;
	} catch (error) {
		console.error('Error fetching user profile:', error);
		userProfile.set(null);
		return null;
	}
}

export async function createUserProfile(profile: UserProfile): Promise<void> {
	try {
		const firstName = profile.firstName.trim();
		const lastName = profile.lastName.trim();
		const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
		const email = profile.email.trim();

		const { data: existingByAuth, error: authLookupError } = await supabase
			.from('users')
			.select(USER_SELECT_COLUMNS)
			.eq('auth_user_id', profile.uid)
			.maybeSingle();

		if (authLookupError) throw authLookupError;

		let existing = existingByAuth as PublicUserRow | null;
		if (!existing && email) {
			const { data: existingByEmail, error: emailLookupError } = await supabase
				.from('users')
				.select(USER_SELECT_COLUMNS)
				.ilike('email', email)
				.maybeSingle();
			if (emailLookupError) throw emailLookupError;
			existing = existingByEmail as PublicUserRow | null;
		}

		let saved: PublicUserRow;
		if (existing) {
			const { data, error } = await supabase
				.from('users')
				.update({
					auth_user_id: profile.uid,
					first_name: firstName,
					last_name: lastName,
					full_name: fullName
				})
				.eq('id', existing.id)
				.select(USER_SELECT_COLUMNS)
				.single();

			if (error) throw error;
			saved = data as PublicUserRow;
		} else {
			const { data, error } = await supabase
				.from('users')
				.insert({
					auth_user_id: profile.uid,
					email,
					first_name: firstName,
					last_name: lastName,
					full_name: fullName
				})
				.select(USER_SELECT_COLUMNS)
				.single();

			if (error) throw error;
			saved = data as PublicUserRow;
		}

		userProfile.set(mapRowToProfile(saved));
	} catch (error) {
		console.error('Error creating user profile:', error);
		throw error;
	}
}

export async function updateUserProfile(
	authUserId: string,
	updates: Partial<UserProfile>
): Promise<void> {
	try {
		const firstName = updates.firstName?.trim();
		const lastName = updates.lastName?.trim();
		const payload: Record<string, string> = {};

		if (firstName !== undefined) payload.first_name = firstName;
		if (lastName !== undefined) payload.last_name = lastName;
		if (firstName !== undefined || lastName !== undefined) {
			const current = get(userProfile);
			const nextFirst = firstName ?? current?.firstName ?? '';
			const nextLast = lastName ?? current?.lastName ?? '';
			payload.full_name = [nextFirst, nextLast].filter(Boolean).join(' ').trim();
		}
		if (updates.email !== undefined) payload.email = updates.email.trim();

		const { data, error } = await supabase
			.from('users')
			.update(payload)
			.eq('auth_user_id', authUserId)
			.select(USER_SELECT_COLUMNS)
			.maybeSingle();

		if (error) throw error;

		if (data) {
			userProfile.set(mapRowToProfile(data as PublicUserRow));
		} else if (updates.email) {
			await createUserProfile({
				uid: authUserId,
				firstName: firstName ?? '',
				lastName: lastName ?? '',
				email: updates.email
			});
		} else {
			await fetchUserProfile(authUserId);
		}
	} catch (error) {
		console.error('Error updating user profile:', error);
		throw error;
	}
}

export async function fetchAllUserProfiles(): Promise<UserProfile[]> {
	try {
		const { data, error } = await supabase
			.from('users')
			.select(USER_SELECT_COLUMNS);

		if (error) throw error;

		const profiles = ((data ?? []) as PublicUserRow[]).map(mapRowToProfile);
		return profiles.sort((a, b) => {
			const nameA = `${a.firstName} ${a.lastName}`.trim().toLowerCase() || a.email.toLowerCase();
			const nameB = `${b.firstName} ${b.lastName}`.trim().toLowerCase() || b.email.toLowerCase();
			return nameA.localeCompare(nameB);
		});
	} catch (error) {
		console.error('Error fetching all user profiles:', error);
		throw error;
	}
}
