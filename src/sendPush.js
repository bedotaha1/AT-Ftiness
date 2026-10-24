// ═══════════════════════════════════════════════════════════════
// SEND-PUSH HELPER
// Invokes the send-push Edge Function and, unlike a bare
// supabase.functions.invoke, surfaces the REAL error message from the
// response body instead of the generic "Edge Function returned a
// non-2xx status code" wrapper.
// ═══════════════════════════════════════════════════════════════
import { supabase } from './supabaseClient'

export async function invokeSendPush(body) {
  const { data, error } = await supabase.functions.invoke('send-push', { body })

  if (!error && !data?.error) return data

  // Priority: structured error from the function body → parsed failure
  // response → supabase-js wrapper message.
  let message = null
  if (data && typeof data === 'object' && data.error) {
    message = String(data.error)
  }
  if (!message && error?.context && typeof error.context.json === 'function') {
    try {
      const parsed = await error.context.json()
      if (parsed?.error) message = String(parsed.error)
    } catch {
      /* body was not JSON — fall through */
    }
  }
  throw new Error(message || error?.message || 'The notification service did not respond.')
}
