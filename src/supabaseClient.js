import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://ykuukkxgfmkcabasxmob.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlrdXVra3hnZm1rY2FiYXN4bW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMwMzQ5MTMsImV4cCI6MjA4ODYxMDkxM30.UFJemHxNpyi1atIl-Xf4yCVOk8l38HBmY4_7C6TPSQw'

export const supabase = createClient(supabaseUrl, supabaseKey)
