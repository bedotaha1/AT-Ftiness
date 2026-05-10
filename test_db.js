import { supabase } from './src/supabaseClient.js';
async function test() {
  const { data, error } = await supabase.from('plans').update({ splitName: 'test' }).eq('id', '12345678-1234-1234-1234-123456789012');
  console.log(error ? error.message : "SUCCESS!");
}
test();
