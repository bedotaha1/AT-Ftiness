import { supabase } from './supabaseClient'

export function getAuthLastSignInAt(authUser, fallback = new Date().toISOString()) {
  return authUser?.last_sign_in_at || fallback
}

export async function syncLastSignInAt(authUser, signedInAt = getAuthLastSignInAt(authUser)) {
  if (!authUser?.id) return null

  const { error } = await supabase
    .from('users')
    .update({ last_sign_in_at: signedInAt })
    .eq('id', authUser.id)

  if (error) {
    console.warn('Could not sync last sign-in time:', error)
  }

  return signedInAt
}
