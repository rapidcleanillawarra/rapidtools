import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getFirestore, type Firestore } from 'firebase/firestore';

// Firebase config is retained for legacy Firestore collections; authentication uses Supabase ($lib/auth).
const firebaseConfig = {
	apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
	authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
	projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
	storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
	messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
	appId: import.meta.env.VITE_FIREBASE_APP_ID,
	measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID
};

for (const [key, value] of Object.entries(firebaseConfig)) {
	if (key !== 'measurementId' && !value) {
		throw new Error(`Missing Firebase config value for ${key}. Please check your .env file.`);
	}
}

let app: FirebaseApp;
try {
	app = initializeApp(firebaseConfig);
} catch (e) {
	console.error('Failed to initialize Firebase app:', e);
	throw new Error('Firebase initialization failed. Check your Firebase configuration and .env file.');
}

export const db: Firestore = getFirestore(app);
