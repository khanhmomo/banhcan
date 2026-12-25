'use server';

import { signIn, signOut } from '@/auth';

export async function signInWithGoogle() {
  await signIn('google', { redirectTo: '/orders' });
}

export async function signInWithTestCredentials(formData: FormData) {
  const email = formData.get('email');
  const password = formData.get('password');
  await signIn('credentials', {
    email: typeof email === 'string' ? email : '',
    password: typeof password === 'string' ? password : '',
    redirectTo: '/orders',
  });
}

export async function signOutAction() {
  await signOut({ redirectTo: '/sign-in' });
}
